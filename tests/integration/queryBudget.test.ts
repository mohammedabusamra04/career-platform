import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import ms from 'ms';
import { InMemoryCache } from '../../src/cache/inMemory.cache.js';
import { JobExplorerService } from '../../src/modules/jobs/jobExplorer.service.js';
import { PrismaJobRepository } from '../../src/modules/jobs/repositories/prismaJob.repository.js';
import { PrismaUserPreferenceRepository } from '../../src/modules/preferences/repositories/prismaUserPreference.repository.js';
import { PrismaSentJobRepository } from '../../src/modules/notifications/repositories/prismaSentJob.repository.js';
import { FirstDigestService } from '../../src/modules/delivery/firstDigest.service.js';
import { computePreferenceHash } from '../../src/modules/preferences/preference.hasher.js';
import {
  Specialization,
  RegionPreference,
} from '../../src/modules/preferences/preference.taxonomy.js';

interface QueryLogEntry {
  model: string;
  operation: string;
}

function createInstrumentedPrismaMock(options: {
  preferencesByUserId: Map<string, Record<string, unknown>>;
  jobs: Array<Record<string, unknown>>;
  sentJobIdsByUserId: Map<string, string[]>;
}): {
  prisma: PrismaClient;
  queryLog: QueryLogEntry[];
  resetQueryLog: () => void;
} {
  const queryLog: QueryLogEntry[] = [];

  const track = <T extends (...args: any[]) => Promise<any>>(
    model: string,
    operation: string,
    impl: T,
  ): T => {
    return (async (...args: Parameters<T>) => {
      queryLog.push({ model, operation });
      return impl(...args);
    }) as T;
  };

  const prisma = {
    userPreference: {
      findUnique: track('userPreference', 'findUnique', async ({ where }: any) => {
        return options.preferencesByUserId.get(where.userId) ?? null;
      }),
    },
    job: {
      findMany: track('job', 'findMany', async () => options.jobs),
    },
    sentJob: {
      findMany: track('sentJob', 'findMany', async ({ where }: any) => {
        const ids = options.sentJobIdsByUserId.get(where.userId) ?? [];
        return ids.map((jobId) => ({ jobId }));
      }),
      createMany: track('sentJob', 'createMany', async ({ data }: any) => {
        const rows = Array.isArray(data) ? data : [data];
        for (const row of rows) {
          const existing = options.sentJobIdsByUserId.get(row.userId) ?? [];
          if (!existing.includes(row.jobId)) {
            existing.push(row.jobId);
          }
          options.sentJobIdsByUserId.set(row.userId, existing);
        }
        return { count: rows.length };
      }),
    },
  } as unknown as PrismaClient;

  return {
    prisma,
    queryLog,
    resetQueryLog: () => {
      queryLog.length = 0;
    },
  };
}

describe('TASK-54 Prisma Query-Budget Integration Tests (Zero N+1)', () => {
  const sharedHash = computePreferenceHash({
    specializations: [Specialization.BACKEND],
    regionPreference: RegionPreference.BOTH,
    experienceLevel: 'SENIOR',
    workType: 'FULL_TIME',
  });

  const sampleDbJobs = Array.from({ length: 25 }, (_, index) => ({
    id: `job-budget-${index + 1}`,
    title: `Senior Backend Engineer ${index + 1}`,
    company: `TechCorp ${index + 1}`,
    source: 'greenhouse',
    url: `https://example.com/jobs/${index + 1}`,
    applicationUrl: `https://apply.example.com/${index + 1}`,
    location: 'Remote',
    country: null,
    remoteScope: 'WORLDWIDE',
    primarySpecialization: Specialization.BACKEND,
    secondarySpecialization: null,
    experienceLevel: 'SENIOR',
    workType: 'FULL_TIME',
    publishedAt: new Date(Date.now() - index * ms('1h')),
    scrapedAt: new Date(),
    lastSeenAt: new Date(),
    status: 'ACTIVE',
  }));

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces /jobs query budget <= 3 on cold cache and <= 2 on warm shared cache with zero N+1 loops', async () => {
    const preferencesByUserId = new Map<string, Record<string, unknown>>([
      [
        'user-budget-1',
        {
          id: 'pref-1',
          userId: 'user-budget-1',
          specializations: [Specialization.BACKEND],
          regionPreference: RegionPreference.BOTH,
          experienceLevel: 'SENIOR',
          workType: 'FULL_TIME',
          preferenceHash: sharedHash,
          updatedAt: new Date(),
        },
      ],
      [
        'user-budget-2',
        {
          id: 'pref-2',
          userId: 'user-budget-2',
          specializations: [Specialization.BACKEND],
          regionPreference: RegionPreference.BOTH,
          experienceLevel: 'SENIOR',
          workType: 'FULL_TIME',
          preferenceHash: sharedHash,
          updatedAt: new Date(),
        },
      ],
    ]);

    const sentJobIdsByUserId = new Map<string, string[]>([
      ['user-budget-1', ['job-budget-1', 'job-budget-2']],
      ['user-budget-2', ['job-budget-3']],
    ]);

    const { prisma, queryLog, resetQueryLog } = createInstrumentedPrismaMock({
      preferencesByUserId,
      jobs: sampleDbJobs,
      sentJobIdsByUserId,
    });

    const explorer = new JobExplorerService({
      jobRepository: new PrismaJobRepository(prisma),
      preferenceRepository: new PrismaUserPreferenceRepository(prisma),
      sentJobRepository: new PrismaSentJobRepository(prisma),
      cache: new InMemoryCache(),
    });

    // Cold cache /jobs call across 25 active jobs: strictly <= 3 queries (1 pref + 1 job + 1 sentJob)
    const firstResult = await explorer.getJobsForUser('user-budget-1', { page: 1, pageSize: 5 });
    expect(firstResult.hasMatches).toBe(true);
    expect(firstResult.jobs).toHaveLength(5);
    expect(queryLog.length).toBeLessThanOrEqual(3);
    expect(queryLog.filter((q) => q.model === 'job')).toHaveLength(1);
    expect(queryLog.filter((q) => q.model === 'userPreference')).toHaveLength(1);
    expect(queryLog.filter((q) => q.model === 'sentJob')).toHaveLength(1);

    // Warm shared cache for second user: <= 2 queries (0 job queries)
    resetQueryLog();
    const secondResult = await explorer.getJobsForUser('user-budget-2', { page: 1, pageSize: 5 });
    expect(secondResult.hasMatches).toBe(true);
    expect(queryLog.length).toBeLessThanOrEqual(2);
    expect(queryLog.filter((q) => q.model === 'job')).toHaveLength(0);
  });

  it('enforces FirstDigest query budget <= 3 including sent-job persistence with zero N+1 loops', async () => {
    const sentJobIdsByUserId = new Map<string, string[]>([['user-first-1', ['job-budget-1']]]);

    const { prisma, queryLog } = createInstrumentedPrismaMock({
      preferencesByUserId: new Map(),
      jobs: sampleDbJobs,
      sentJobIdsByUserId,
    });

    const sentJobRepo = new PrismaSentJobRepository(prisma);
    const explorer = new JobExplorerService({
      jobRepository: new PrismaJobRepository(prisma),
      preferenceRepository: new PrismaUserPreferenceRepository(prisma),
      sentJobRepository: sentJobRepo,
      cache: new InMemoryCache(),
    });

    const firstDigest = new FirstDigestService({
      sentJobRepository: sentJobRepo,
      jobExplorer: explorer,
      linkVerifier: {
        verifyJobLinkLiveness: vi.fn().mockResolvedValue({ isAlive: true }),
        filterLiveJobs: vi.fn().mockImplementation(async (jobs: unknown[]) => jobs),
      } as any,
    });

    const digest = await firstDigest.generateAndDeliverFirstDigest(
      'user-first-1',
      {
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        experienceLevel: 'SENIOR',
        workType: 'FULL_TIME',
      },
      5,
    );

    await firstDigest.recordDeliveredJobs('user-first-1', digest.deliveredJobIds);

    expect(digest.hasMatches).toBe(true);
    expect(digest.deliveredJobIds).toHaveLength(5);
    // Total queries across generateAndDeliverFirstDigest + recordDeliveredJobs must be <= 3:
    // 1 job.findMany + 1 sentJob.findMany + 1 sentJob.createMany (zero duplicate sentJob queries or N+1 loops)
    expect(queryLog.length).toBeLessThanOrEqual(3);
    expect(queryLog.filter((q) => q.model === 'job')).toHaveLength(1);
    expect(
      queryLog.filter((q) => q.model === 'sentJob' && q.operation === 'findMany'),
    ).toHaveLength(1);
    expect(
      queryLog.filter((q) => q.model === 'sentJob' && q.operation === 'createMany'),
    ).toHaveLength(1);
  });
});

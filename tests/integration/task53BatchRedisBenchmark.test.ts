import { describe, it, expect, vi } from 'vitest';
import { RedisAdapter } from '../../src/cache/redis.adapter.js';
import { cacheKeys } from '../../src/cache/cache.keys.js';
import {
  JobPipelineService,
  balanceMatchesBySource,
} from '../../src/modules/jobs/job.pipeline.service.js';
import { MAX_DIGEST_TOTAL_JOBS } from '../../src/modules/notifications/telegram/digestCard.formatter.js';
import { JobSourceType, type Job } from '../../src/modules/jobs/job.types.js';
import type { MatchedJob } from '../../src/modules/matching/matching.service.js';
import type { UserPreferences } from '../../src/modules/preferences/preference.types.js';
import { ExperienceLevel, WorkType } from '../../src/shared/types/job.js';

function createInstrumentedRedisClient(initialStore: Map<string, string>) {
  let roundTrips = 0;

  const client = {
    isReady: true,
    get: vi.fn(async (key: string) => {
      roundTrips += 1;
      return initialStore.get(key) ?? null;
    }),
    set: vi.fn(async (key: string, value: string) => {
      roundTrips += 1;
      initialStore.set(key, value);
      return 'OK';
    }),
    del: vi.fn(async (key: string) => {
      roundTrips += 1;
      initialStore.delete(key);
      return 1;
    }),
    mGet: vi.fn(async (keys: string[]) => {
      roundTrips += 1;
      return keys.map((k) => initialStore.get(k) ?? null);
    }),
    multi: vi.fn(() => {
      const ops: Array<{ key: string; value: string }> = [];
      const pipeline = {
        set: vi.fn((key: string, value: string) => {
          ops.push({ key, value });
          return pipeline;
        }),
        execAsPipeline: vi.fn(async () => {
          roundTrips += 1;
          for (const op of ops) {
            initialStore.set(op.key, op.value);
          }
          return ops.map(() => 'OK');
        }),
        exec: vi.fn(async () => {
          roundTrips += 1;
          for (const op of ops) {
            initialStore.set(op.key, op.value);
          }
          return ops.map(() => 'OK');
        }),
      };
      return pipeline;
    }),
    getRoundTrips: () => roundTrips,
    resetRoundTrips: () => {
      roundTrips = 0;
    },
  };

  return client;
}

describe('TASK-53 Benchmark: 1,000 Users x 50 Jobs Batched Redis Pipeline', () => {
  it('reduces Redis round-trips by >= 90% with identical delivery output across 1,000 users and 50 jobs', async () => {
    const USER_COUNT = 1_000;
    const JOB_COUNT = 50;

    const subscribers = Array.from({ length: USER_COUNT }, (_, idx) => idx + 1);
    const jobs: Job[] = Array.from({ length: JOB_COUNT }, (_, idx) => ({
      title: `Backend Engineer ${idx + 1}`,
      company: `Company ${idx % 10}`,
      source: idx % 2 === 0 ? JobSourceType.REMOTIVE : JobSourceType.ARBEITNOW,
      applicationUrl: `https://jobs.example.test/apply/${idx + 1}`,
      url: `https://jobs.example.test/${idx + 1}`,
      workType: WorkType.REMOTE,
      experienceLevel: ExperienceLevel.SENIOR,
      skills: ['TypeScript', 'PostgreSQL'],
      publicationDate: new Date('2026-12-01T10:00:00Z'),
      scrapedAt: new Date('2026-12-01T10:00:00Z'),
    }));

    const preferences: UserPreferences = {
      jobTitle: 'Backend Engineer',
      workType: WorkType.REMOTE,
      experienceLevel: ExperienceLevel.SENIOR,
      location: 'Remote',
      skills: ['TypeScript'],
      timezone: 'Asia/Gaza',
      notificationTimes: ['21:00'],
    };

    const fingerprintFor = (job: Job): string =>
      `fp-${job.url.replace('https://jobs.example.test/', '')}`;

    // Seed identical initial Redis state: first 10 jobs already sent to even users
    const baselineSeed = new Map<string, string>();
    const batchedSeed = new Map<string, string>();
    for (const userId of subscribers) {
      if (userId % 2 === 0) {
        for (let j = 0; j < 10; j++) {
          const key = cacheKeys.userSentJob(userId, fingerprintFor(jobs[j]));
          const payload = JSON.stringify({ sentAt: '2026-12-01T09:00:00Z' });
          baselineSeed.set(key, payload);
          batchedSeed.set(key, payload);
        }
      }
    }

    // 1. Simulate legacy unbatched per-job cache.get / cache.set loop for comparison
    const legacyClient = createInstrumentedRedisClient(baselineSeed);
    const legacyCache = new RedisAdapter(legacyClient as never);
    const legacyDeliveries = new Map<number, string[]>();

    for (const job of jobs) {
      await legacyCache.set(cacheKeys.job(fingerprintFor(job)), job, 86400);
    }
    for (const userId of subscribers) {
      const unsent: MatchedJob[] = [];
      for (const job of jobs) {
        const sent = await legacyCache.get(cacheKeys.userSentJob(userId, fingerprintFor(job)));
        if (!sent) {
          unsent.push({ job, score: 85, reason: 'match' });
        }
      }
      const selected = balanceMatchesBySource(unsent, MAX_DIGEST_TOTAL_JOBS, 4);
      legacyDeliveries.set(
        userId,
        selected.map((m) => fingerprintFor(m.job)),
      );
      for (const item of selected) {
        await legacyCache.set(
          cacheKeys.userSentJob(userId, fingerprintFor(item.job)),
          { sentAt: '2026-12-05T21:00:00Z' },
          86400,
        );
      }
    }
    const legacyRoundTrips = legacyClient.getRoundTrips();

    // 2. Run refactored JobPipelineService with RedisAdapter
    const batchedClient = createInstrumentedRedisClient(batchedSeed);
    const batchedCache = new RedisAdapter(batchedClient as never);
    const batchedDeliveries = new Map<number, string[]>();

    const service = new JobPipelineService(
      { collectJobs: vi.fn().mockResolvedValue(jobs) },
      { deduplicate: vi.fn().mockResolvedValue({ uniqueJobs: jobs, duplicateJobs: [] }) },
      { generate: fingerprintFor },
      batchedCache,
      {
        getSubscribedUsers: vi.fn().mockResolvedValue(subscribers),
        isSubscribed: vi.fn().mockResolvedValue(true),
      },
      { getPreferences: vi.fn().mockResolvedValue(preferences) },
      {
        analyzeJobs: vi.fn().mockResolvedValue(new Map()),
        matchJobs: vi
          .fn()
          .mockImplementation(async (candidateJobs: Job[]) =>
            candidateJobs.map((job) => ({ job, score: 85, reason: 'match' })),
          ),
      },
      {
        sendJobs: vi.fn().mockImplementation(async (userId: number, matched: MatchedJob[]) => {
          batchedDeliveries.set(
            userId,
            matched.map((m) => fingerprintFor(m.job)),
          );
        }),
      },
      undefined,
      {
        filterLiveJobs: vi.fn().mockImplementation(async (candidateJobs: Job[]) => candidateJobs),
        verifyJobLinkLiveness: vi.fn().mockResolvedValue({ isAlive: true }),
      },
    );

    const runResult = await service.run();
    const batchedRoundTrips = batchedClient.getRoundTrips();

    const reductionRatio = (legacyRoundTrips - batchedRoundTrips) / legacyRoundTrips;
    console.info(
      `[TASK-53 Benchmark] legacyRoundTrips=${legacyRoundTrips}, batchedRoundTrips=${batchedRoundTrips}, reduction=${(reductionRatio * 100).toFixed(2)}%`,
    );

    expect(runResult.executed).toBe(true);
    expect(runResult.notifiedWithJobs).toBe(USER_COUNT);
    expect(batchedClient.get).not.toHaveBeenCalled();
    expect(batchedClient.set).not.toHaveBeenCalled();
    expect(reductionRatio).toBeGreaterThanOrEqual(0.9);

    // Verify 100% identical delivery output per user
    for (const userId of subscribers) {
      const delivered = batchedDeliveries.get(userId) ?? [];
      expect(delivered).toHaveLength(MAX_DIGEST_TOTAL_JOBS);
      expect(delivered).toEqual(legacyDeliveries.get(userId));
      expect(batchedSeed.has(cacheKeys.userSentJob(userId, delivered[0]))).toBe(true);
    }
  });
});

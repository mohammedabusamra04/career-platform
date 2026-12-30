import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { InMemoryCache } from '../../src/cache/inMemory.cache.js';
import { responseFormatter } from '../../src/shared/middleware/response.middleware.js';
import { errorHandler } from '../../src/shared/middleware/error.middleware.js';
import {
  ExperienceLevel,
  JobAnalysisStatus,
  JobStatus,
  RemoteScope,
  Specialization,
  WorkType,
} from '../../src/shared/types/domain.types.js';
import type { JobEntity } from '../../src/modules/jobs/repositories/job.repository.interface.js';
import { PublicJobsService } from '../../src/modules/publicWeb/publicJobs.service.js';
import { PublicStatsService } from '../../src/modules/publicWeb/publicStats.service.js';
import { PublicJobReportService } from '../../src/modules/publicWeb/publicJobReport.service.js';
import { createPublicWebRouter } from '../../src/modules/publicWeb/publicWeb.route.js';
import env from '../../src/config/env.js';
import app from '../../src/app.js';

function makeJob(overrides: Partial<JobEntity> = {}): JobEntity {
  const now = new Date();
  return {
    id: overrides.id ?? 'job-rl-1',
    deduplicationKey: overrides.deduplicationKey ?? 'dedup-rl-1',
    semanticKey: overrides.semanticKey ?? 'sem-rl-1',
    title: 'Fullstack Engineer',
    company: 'RateLimitCo',
    source: 'remotive',
    url: 'https://example.com/jobs/rl-1',
    applicationUrl: 'https://example.com/apply/rl-1',
    location: 'Remote',
    country: null,
    remoteScope: RemoteScope.WORLDWIDE,
    primarySpecialization: Specialization.FULLSTACK,
    secondarySpecialization: null,
    experienceLevel: ExperienceLevel.MID,
    workType: WorkType.FULL_TIME,
    description: 'TypeScript and React.',
    skills: ['TypeScript', 'React'],
    salaryMin: null,
    salaryMax: null,
    currency: null,
    publishedAt: now,
    scrapedAt: now,
    lastSeenAt: now,
    status: JobStatus.ACTIVE,
    analysisStatus: JobAnalysisStatus.READY,
    ...overrides,
  };
}

describe('TASK-76: Public API Rate Limiting & Proxy Trust Integration', () => {
  let cache: InMemoryCache;
  let mockRepo: any;
  let server: http.Server;
  let baseUrl: string;

  const originalEnvSnapshot = { ...env } as Record<string, unknown>;

  beforeEach(async () => {
    const sampleJob = makeJob();
    cache = new InMemoryCache();
    mockRepo = {
      findPublicJobsCandidates: vi.fn().mockResolvedValue([sampleJob]),
      findPublicStatsCandidates: vi.fn().mockResolvedValue([sampleJob]),
      findById: vi.fn().mockResolvedValue(sampleJob),
      updateStatus: vi.fn().mockResolvedValue(sampleJob),
    };

    (env as any).publicRateLimitWindowMs = 60_000;
    (env as any).publicJobsRateLimit = 3;
    (env as any).publicStatsRateLimit = 2;
    (env as any).publicReportRateLimit = 2;

    const publicJobsService = new PublicJobsService({ jobRepository: mockRepo, cache });
    const publicStatsService = new PublicStatsService({ jobRepository: mockRepo, cache });
    const publicJobReportService = new PublicJobReportService({
      jobRepository: mockRepo,
      cache,
      linkVerifier: {
        verifyJobLinkLiveness: vi.fn().mockResolvedValue({ isAlive: true, status: 'ALIVE' }),
        filterLiveJobs: vi.fn(),
      },
      autoVerifyThreshold: 5,
    });

    const testApp = express();
    testApp.set('trust proxy', 1);
    testApp.use(express.json());
    testApp.use(responseFormatter);
    testApp.use(
      '/api/public',
      createPublicWebRouter({
        publicJobsService,
        publicStatsService,
        publicJobReportService,
      }),
    );
    testApp.use(errorHandler);

    await new Promise<void>((resolve) => {
      server = testApp.listen(0, () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    Object.assign(env, originalEnvSnapshot);
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it('configures trust proxy on the main Express app from TRUST_PROXY_HOPS instead of true', () => {
    expect(app.get('trust proxy')).toBe((env as any).trustProxyHops);
    expect(app.get('trust proxy')).toBe(1);
  });

  it('allows GET /api/public/jobs under the limit and returns 429 once bucket is empty', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await fetch(`${baseUrl}/api/public/jobs?window=7d`, {
        headers: { 'X-Forwarded-For': '203.0.113.10' },
      });
      expect(res.status).toBe(200);
    }

    const limitedRes = await fetch(`${baseUrl}/api/public/jobs?window=7d`, {
      headers: { 'X-Forwarded-For': '203.0.113.10' },
    });
    const limitedBody = (await limitedRes.json()) as any;
    expect(limitedRes.status).toBe(429);
    expect(limitedBody.status).toBe(false);
    expect(limitedBody.code).toBe(429);
    expect(limitedBody.message).toMatch(/too many requests/i);
    expect(limitedRes.headers.get('retry-after')).toBeTruthy();

    // Another client IP retains its own capacity
    const otherClientRes = await fetch(`${baseUrl}/api/public/jobs?window=7d`, {
      headers: { 'X-Forwarded-For': '203.0.113.11' },
    });
    expect(otherClientRes.status).toBe(200);
  });

  it('rate-limits GET /api/public/stats and POST /api/public/jobs/:jobId/report and cannot be bypassed with forged XFF prefix', async () => {
    // Stats limit = 2
    expect(
      (
        await fetch(`${baseUrl}/api/public/stats`, {
          headers: { 'X-Forwarded-For': '198.51.100.5' },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${baseUrl}/api/public/stats`, {
          headers: { 'X-Forwarded-For': '198.51.100.5' },
        })
      ).status,
    ).toBe(200);
    const statsLimited = await fetch(`${baseUrl}/api/public/stats`, {
      headers: { 'X-Forwarded-For': '198.51.100.5' },
    });
    expect(statsLimited.status).toBe(429);

    // Report limit = 2; forged left XFF entries resolve to the same rightmost client IP
    const rep1 = await fetch(`${baseUrl}/api/public/jobs/job-rl-1/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '1.1.1.1, 198.51.100.9',
      },
      body: JSON.stringify({ reason: 'broken' }),
    });
    expect(rep1.status).toBe(200);

    const rep2 = await fetch(`${baseUrl}/api/public/jobs/job-rl-1/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '2.2.2.2, 198.51.100.9',
      },
      body: JSON.stringify({ reason: 'broken' }),
    });
    expect(rep2.status).toBe(200);

    const rep3 = await fetch(`${baseUrl}/api/public/jobs/job-rl-1/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '3.3.3.3, 198.51.100.9',
      },
      body: JSON.stringify({ reason: 'broken' }),
    });
    const rep3Body = (await rep3.json()) as any;
    expect(rep3.status).toBe(429);
    expect(rep3Body.status).toBe(false);
    expect(rep3Body.code).toBe(429);
  });
});

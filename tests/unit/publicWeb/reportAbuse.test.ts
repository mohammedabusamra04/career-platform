import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { InMemoryCache } from '../../../src/cache/inMemory.cache.js';
import { responseFormatter } from '../../../src/shared/middleware/response.middleware.js';
import { errorHandler } from '../../../src/shared/middleware/error.middleware.js';
import {
  ExperienceLevel,
  JobAnalysisStatus,
  JobStatus,
  RemoteScope,
  Specialization,
  WorkType,
} from '../../../src/shared/types/domain.types.js';
import type { JobEntity } from '../../../src/modules/jobs/repositories/job.repository.interface.js';
import { PublicJobsService } from '../../../src/modules/publicWeb/publicJobs.service.js';
import { PublicStatsService } from '../../../src/modules/publicWeb/publicStats.service.js';
import { PublicJobReportService } from '../../../src/modules/publicWeb/publicJobReport.service.js';
import { createPublicWebRouter } from '../../../src/modules/publicWeb/publicWeb.route.js';
import { JobLinkVerifier } from '../../../src/modules/jobs/job.linkVerifier.js';
import dns from 'node:dns/promises';

function makeJob(overrides: Partial<JobEntity> = {}): JobEntity {
  const now = new Date();
  return {
    id: overrides.id ?? 'job-abuse-1',
    deduplicationKey: overrides.deduplicationKey ?? 'dedup-abuse-1',
    semanticKey: overrides.semanticKey ?? 'sem-abuse-1',
    title: 'Senior Backend Engineer',
    company: 'Acme Corp',
    source: 'greenhouse',
    url: 'https://boards.example.com/jobs/1',
    applicationUrl: 'https://boards.example.com/apply/1',
    location: 'Remote',
    country: null,
    remoteScope: RemoteScope.WORLDWIDE,
    primarySpecialization: Specialization.BACKEND,
    secondarySpecialization: null,
    experienceLevel: ExperienceLevel.SENIOR,
    workType: WorkType.FULL_TIME,
    description: 'Build reliable backend systems.',
    skills: ['Node.js', 'TypeScript'],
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

describe('TASK-76: Public Job Report Abuse & Forged IP Prevention', () => {
  let cache: InMemoryCache;
  let mockRepo: any;
  let mockLinkVerifier: any;
  let mockNotifyAdmin: ReturnType<typeof vi.fn>;
  let server: http.Server;
  let baseUrl: string;
  let sampleJob: JobEntity;

  async function startApp(options?: {
    autoVerifyThreshold?: number;
    maxReportsPerJob?: number;
    linkVerifier?: any;
  }): Promise<void> {
    const publicJobsService = new PublicJobsService({ jobRepository: mockRepo, cache });
    const publicStatsService = new PublicStatsService({ jobRepository: mockRepo, cache });
    const publicJobReportService = new PublicJobReportService({
      jobRepository: mockRepo,
      cache,
      linkVerifier: options?.linkVerifier ?? mockLinkVerifier,
      notifyAdmin: mockNotifyAdmin,
      adminChatId: '999888777',
      autoVerifyThreshold: options?.autoVerifyThreshold ?? 3,
      maxReportsPerJob: options?.maxReportsPerJob ?? 10,
    } as any);

    const app = express();
    app.set('trust proxy', 1);
    app.use(express.json());
    app.use(responseFormatter);
    app.use(
      '/api/public',
      createPublicWebRouter({
        publicJobsService,
        publicStatsService,
        publicJobReportService,
      }),
    );
    app.use(errorHandler);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  }

  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    vi.spyOn(dns, 'lookup').mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as any);
    sampleJob = makeJob();
    cache = new InMemoryCache();
    mockRepo = {
      findPublicJobsCandidates: vi.fn().mockResolvedValue([sampleJob]),
      findPublicStatsCandidates: vi.fn().mockResolvedValue([sampleJob]),
      findById: vi.fn().mockResolvedValue(sampleJob),
      updateStatus: vi.fn().mockResolvedValue(sampleJob),
    };
    mockLinkVerifier = {
      verifyJobLinkLiveness: vi
        .fn()
        .mockResolvedValue({ isAlive: false, status: 'DEAD', statusCode: 404, reason: 'HTTP 404' }),
      filterLiveJobs: vi.fn(),
    };
    mockNotifyAdmin = vi.fn().mockResolvedValue(undefined);
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it('forged X-Forwarded-For prefix does not create a second reporter identity behind 1 proxy hop', async () => {
    await startApp({ autoVerifyThreshold: 2 });

    const res1 = await fetch(`${baseUrl}/api/public/jobs/job-abuse-1/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.1, 203.0.113.50',
      },
      body: JSON.stringify({ reason: 'broken' }),
    });
    const body1 = (await res1.json()) as any;
    expect(res1.status).toBe(200);
    expect(body1.data.duplicate).toBe(false);
    expect(body1.data.reportCount).toBe(1);

    const res2 = await fetch(`${baseUrl}/api/public/jobs/job-abuse-1/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.2, 203.0.113.50',
      },
      body: JSON.stringify({ reason: 'broken' }),
    });
    const body2 = (await res2.json()) as any;
    expect(res2.status).toBe(200);
    expect(body2.data.duplicate).toBe(true);
    expect(body2.data.reportCount).toBe(1);
    expect(body2.data.verifiedExpired).toBe(false);
    expect(mockNotifyAdmin).toHaveBeenCalledTimes(1);
  });

  it('one client sending three forged X-Forwarded-For headers cannot expire a job', async () => {
    await startApp({ autoVerifyThreshold: 3 });

    const forgedHeaders = [
      '10.20.30.1, 203.0.113.77',
      '10.20.30.2, 203.0.113.77',
      '10.20.30.3, 203.0.113.77',
    ];

    for (const xff of forgedHeaders) {
      const res = await fetch(`${baseUrl}/api/public/jobs/job-abuse-1/report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': xff,
        },
        body: JSON.stringify({ reason: 'spam' }),
      });
      const body = (await res.json()) as any;
      expect(res.status).toBe(200);
      expect(body.data.reportCount).toBe(1);
      expect(body.data.verifiedExpired).toBe(false);
    }

    expect(mockLinkVerifier.verifyJobLinkLiveness).not.toHaveBeenCalled();
    expect(mockRepo.updateStatus).not.toHaveBeenCalled();
  });

  it('three genuinely distinct clients can still expire a dead 404 listing, but 403 WAF never expires it', async () => {
    await startApp({ autoVerifyThreshold: 3 });

    for (const [idx, ip] of ['203.0.113.11', '203.0.113.12', '203.0.113.13'].entries()) {
      const res = await fetch(`${baseUrl}/api/public/jobs/job-abuse-1/report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': ip,
        },
        body: JSON.stringify({ reason: 'expired' }),
      });
      const body = (await res.json()) as any;
      expect(res.status).toBe(200);
      expect(body.data.reportCount).toBe(idx + 1);
      if (idx < 2) {
        expect(body.data.verifiedExpired).toBe(false);
      } else {
        expect(body.data.verifiedExpired).toBe(true);
      }
    }

    expect(mockRepo.updateStatus).toHaveBeenCalledWith('job-abuse-1', JobStatus.EXPIRED);

    // Reset and verify 403 WAF page with real JobLinkVerifier does NOT expire the job
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });

    cache = new InMemoryCache();
    mockRepo.updateStatus.mockClear();
    globalThis.fetch = vi
      .fn()
      .mockImplementation((input: string | URL | Request, init?: RequestInit) => {
        const targetUrl =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (targetUrl.startsWith('http://127.0.0.1:')) {
          return originalFetch(input, init);
        }
        return Promise.resolve({
          status: 403,
          ok: false,
          headers: new Headers(),
          text: async () =>
            '<html><head><title>Attention Required! | Cloudflare</title></head><body>403 Forbidden</body></html>',
        } as Response);
      });

    await startApp({ autoVerifyThreshold: 3, linkVerifier: new JobLinkVerifier() });

    for (const ip of ['203.0.113.21', '203.0.113.22', '203.0.113.23']) {
      const res = await fetch(`${baseUrl}/api/public/jobs/job-abuse-1/report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': ip,
        },
        body: JSON.stringify({ reason: 'blocked' }),
      });
      const body = (await res.json()) as any;
      expect(res.status).toBe(200);
      expect(body.data.verifiedExpired).toBe(false);
    }

    expect(mockRepo.updateStatus).not.toHaveBeenCalled();
  });

  it('enforces the per-job report ceiling regardless of how many distinct client IPs report', async () => {
    await startApp({ autoVerifyThreshold: 10, maxReportsPerJob: 3 });

    for (let i = 1; i <= 3; i++) {
      const res = await fetch(`${baseUrl}/api/public/jobs/job-abuse-1/report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `198.51.100.${i}`,
        },
        body: JSON.stringify({ reason: 'check' }),
      });
      expect(res.status).toBe(200);
    }

    const blockedRes = await fetch(`${baseUrl}/api/public/jobs/job-abuse-1/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.4',
      },
      body: JSON.stringify({ reason: 'flood' }),
    });
    const blockedBody = (await blockedRes.json()) as any;

    expect(blockedRes.status).toBe(429);
    expect(blockedBody.status).toBe(false);
    expect(blockedBody.code).toBe(429);
    expect(mockNotifyAdmin).toHaveBeenCalledTimes(3);
  });
});

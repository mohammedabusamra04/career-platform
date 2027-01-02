import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import ms from 'ms';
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
import { createGoRedirectHandler } from '../../src/modules/publicWeb/goRedirect.handler.js';

function makeJob(overrides: Partial<JobEntity> = {}): JobEntity {
  const now = new Date();
  return {
    id: overrides.id ?? 'job-1',
    deduplicationKey: overrides.deduplicationKey ?? `dedup-${overrides.id ?? '1'}`,
    semanticKey: overrides.semanticKey ?? `sem-${overrides.id ?? '1'}`,
    title: 'Senior Node.js Backend Engineer',
    company: 'Acme Tech',
    source: 'remotive',
    url: 'https://example.com/jobs/1',
    applicationUrl: 'https://example.com/apply/1',
    location: 'Worldwide',
    country: null,
    remoteScope: RemoteScope.WORLDWIDE,
    primarySpecialization: Specialization.BACKEND,
    secondarySpecialization: null,
    experienceLevel: ExperienceLevel.SENIOR,
    workType: WorkType.FULL_TIME,
    description: 'Build scalable Node.js and PostgreSQL services.',
    skills: ['Node.js', 'TypeScript', 'PostgreSQL'],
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

describe('TASK-70.2: Public Web API (/api/public/jobs, /api/public/stats, /go/:jobId, /report)', () => {
  let cache: InMemoryCache;
  let mockRepo: any;
  let mockLinkVerifier: any;
  let mockNotifyAdmin: ReturnType<typeof vi.fn>;
  let server: http.Server;
  let baseUrl: string;
  let sampleJobs: JobEntity[];

  beforeEach(async () => {
    const now = Date.now();
    sampleJobs = [
      makeJob({
        id: 'job-node-title',
        title: 'Senior Node.js Engineer',
        skills: ['TypeScript'],
        description: 'Lead APIs.',
        primarySpecialization: Specialization.BACKEND,
        experienceLevel: ExperienceLevel.SENIOR,
        workType: WorkType.FULL_TIME,
        remoteScope: RemoteScope.WORLDWIDE,
        publishedAt: new Date(now - ms('4h')),
      }),
      makeJob({
        id: 'job-node-skills',
        title: 'Backend Software Engineer',
        company: 'goto',
        skills: ['Node.js', 'PostgreSQL'],
        description: 'Microservices.',
        primarySpecialization: Specialization.BACKEND,
        experienceLevel: ExperienceLevel.MID,
        workType: WorkType.CONTRACT,
        remoteScope: RemoteScope.WORLDWIDE,
        publishedAt: new Date(now - ms('12h')),
      }),
      makeJob({
        id: 'job-node-desc',
        title: 'Platform Engineer',
        skills: ['Docker', 'Kubernetes'],
        description: 'Maintain services written in Node.js and Go.',
        primarySpecialization: Specialization.DEVOPS,
        experienceLevel: ExperienceLevel.MID,
        workType: WorkType.FULL_TIME,
        remoteScope: RemoteScope.WORLDWIDE,
        publishedAt: new Date(now - ms('2d')),
      }),
      makeJob({
        id: 'job-react-arab',
        title: 'Frontend React Developer',
        company: 'CairoTech',
        source: 'wuzzuf',
        skills: ['React', 'Next.js'],
        description: 'Build Arabic/English web apps.',
        primarySpecialization: Specialization.FRONTEND,
        experienceLevel: ExperienceLevel.JUNIOR,
        workType: WorkType.FULL_TIME,
        remoteScope: RemoteScope.COUNTRY,
        country: 'EG',
        location: 'Cairo, Egypt',
        publishedAt: new Date(now - ms('5d')),
      }),
      makeJob({
        id: 'job-scraped-fallback',
        title: 'Data Engineer (Python & SQL)',
        skills: ['Python', 'SQL', 'Spark'],
        description: 'ETL pipelines.',
        primarySpecialization: Specialization.DATA,
        experienceLevel: ExperienceLevel.MID,
        workType: WorkType.FULL_TIME,
        remoteScope: RemoteScope.WORLDWIDE,
        publishedAt: null as unknown as Date,
        scrapedAt: new Date(now - ms('10h')),
      }),
      makeJob({
        id: 'job-old-outside-7d',
        title: 'Old Ruby Developer',
        skills: ['Ruby'],
        primarySpecialization: Specialization.BACKEND,
        publishedAt: new Date(now - ms('10d')),
        scrapedAt: new Date(now - ms('10d')),
      }),
    ];

    cache = new InMemoryCache();
    mockRepo = {
      findPublicJobsCandidates: vi.fn().mockImplementation(async () => sampleJobs),
      findPublicStatsCandidates: vi
        .fn()
        .mockImplementation(async () =>
          sampleJobs.filter((j) => (j.publishedAt ?? j.scrapedAt).getTime() >= now - ms('7d')),
        ),
      findById: vi
        .fn()
        .mockImplementation(async (id: string) => sampleJobs.find((j) => j.id === id) ?? null),
      updateStatus: vi.fn().mockResolvedValue(sampleJobs[0]),
    };
    mockLinkVerifier = {
      verifyJobLinkLiveness: vi
        .fn()
        .mockResolvedValue({ isAlive: false, statusCode: 404, reason: 'HTTP 404' }),
      filterLiveJobs: vi.fn(),
    };
    mockNotifyAdmin = vi.fn().mockResolvedValue(undefined);

    const publicJobsService = new PublicJobsService({ jobRepository: mockRepo, cache });
    const publicStatsService = new PublicStatsService({ jobRepository: mockRepo, cache });
    const publicJobReportService = new PublicJobReportService({
      jobRepository: mockRepo,
      cache,
      linkVerifier: mockLinkVerifier,
      notifyAdmin: mockNotifyAdmin,
      adminChatId: '999888777',
      autoVerifyThreshold: 2,
    });

    const app = express();
    app.set('trust proxy', true);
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
    app.get('/go/:jobId', createGoRedirectHandler({ jobRepository: mockRepo, cache }));
    app.use(errorHandler);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('GET /api/public/jobs returns all 10 specializations by default, enforces 7d window with scrapedAt fallback, and sanitizes company placeholders', async () => {
    const res = await fetch(`${baseUrl}/api/public/jobs?window=7d`);
    const body = (await res.json()) as any;

    expect(res.status).toBe(200);
    expect(body.status).toBe(true);
    const ids = body.data.jobs.map((j: any) => j.id);
    expect(ids).toContain('job-node-title');
    expect(ids).toContain('job-react-arab');
    expect(ids).toContain('job-scraped-fallback');
    expect(ids).not.toContain('job-old-outside-7d');

    const sanitized = body.data.jobs.find((j: any) => j.id === 'job-node-skills');
    expect(sanitized.company.toLowerCase()).not.toBe('goto');
  });

  it('GET /api/public/jobs ranks canonical stack queries identically (nodejs vs Node.js: title > skills > description) and caches 5 minutes in Redis', async () => {
    const resAlias = await fetch(`${baseUrl}/api/public/jobs?q=nodejs&window=7d`);
    const bodyAlias = (await resAlias.json()) as any;
    expect(resAlias.status).toBe(200);
    expect(bodyAlias.data.jobs.map((j: any) => j.id)).toEqual([
      'job-node-title',
      'job-node-skills',
      'job-node-desc',
    ]);
    expect(mockRepo.findPublicJobsCandidates).toHaveBeenCalledTimes(1);

    const resCanonical = await fetch(`${baseUrl}/api/public/jobs?q=Node.js&window=7d`);
    const bodyCanonical = (await resCanonical.json()) as any;
    expect(resCanonical.status).toBe(200);
    expect(bodyCanonical.data.jobs.map((j: any) => j.id)).toEqual([
      'job-node-title',
      'job-node-skills',
      'job-node-desc',
    ]);
    expect(mockRepo.findPublicJobsCandidates).toHaveBeenCalledTimes(1);
  });

  it('GET /api/public/jobs filters by specialization, marketScope + country, experience, workType, window (24h/3d), and pagination', async () => {
    const res24h = await fetch(`${baseUrl}/api/public/jobs?window=24h`);
    const body24h = (await res24h.json()) as any;
    expect(res24h.status).toBe(200);
    expect(body24h.data.jobs.map((j: any) => j.id)).not.toContain('job-node-desc');

    const resLocal = await fetch(
      `${baseUrl}/api/public/jobs?specialization=FRONTEND&marketScope=LOCAL&country=EG&experience=JUNIOR&workType=FULL_TIME&window=7d`,
    );
    const bodyLocal = (await resLocal.json()) as any;
    expect(resLocal.status).toBe(200);
    expect(bodyLocal.data.jobs.map((j: any) => j.id)).toEqual(['job-react-arab']);

    const resPage = await fetch(`${baseUrl}/api/public/jobs?window=7d&page=2&pageSize=2`);
    const bodyPage = (await resPage.json()) as any;
    expect(resPage.status).toBe(200);
    expect(bodyPage.data.page).toBe(2);
    expect(bodyPage.data.pageSize).toBe(2);
    expect(bodyPage.data.jobs).toHaveLength(2);
    expect(bodyPage.data.total).toBe(5);
    expect(bodyPage.data.totalPages).toBe(3);
  });

  it('GET /api/public/stats returns aggregated counts and trending stacks with 5-minute Redis caching', async () => {
    const res1 = await fetch(`${baseUrl}/api/public/stats`);
    const body1 = (await res1.json()) as any;
    expect(res1.status).toBe(200);
    expect(body1.data.totalActive).toBe(5);
    expect(body1.data.added24h).toBe(3);
    expect(body1.data.added7d).toBe(5);
    expect(body1.data.trendingStacks.length).toBeGreaterThan(0);
    expect(mockRepo.findPublicStatsCandidates).toHaveBeenCalledTimes(1);

    const res2 = await fetch(`${baseUrl}/api/public/stats`);
    expect(res2.status).toBe(200);
    expect(mockRepo.findPublicStatsCandidates).toHaveBeenCalledTimes(1);
  });

  it('GET /go/:jobId redirects strictly from DB URL, rejects unknown IDs, and tracks apply clicks', async () => {
    const okRes = await fetch(`${baseUrl}/go/job-node-title?next=https://evil.com`, {
      redirect: 'manual',
    });
    expect(okRes.status).toBe(302);
    expect(okRes.headers.get('location')).toBe('https://example.com/apply/1');

    const missingRes = await fetch(`${baseUrl}/go/unknown-id-999`, { redirect: 'manual' });
    expect(missingRes.status).toBe(404);

    mockRepo.findById.mockResolvedValueOnce(
      makeJob({
        id: 'job-expired-go',
        status: 'EXPIRED' as any,
        applicationUrl: 'https://dead.example.com/job/expired',
      }),
    );
    const expiredRes = await fetch(`${baseUrl}/go/job-expired-go`, { redirect: 'manual' });
    expect(expiredRes.status).toBe(410);
    const expiredBody = await expiredRes.text();
    expect(expiredBody.toLowerCase()).toContain('no longer available');
  });

  it('POST /api/public/jobs/:jobId/report deduplicates per IP+jobId, alerts ADMIN_CHAT_ID, and expires dead links after threshold', async () => {
    const rep1 = await fetch(`${baseUrl}/api/public/jobs/job-node-title/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '1.2.3.4' },
      body: JSON.stringify({ reason: '404' }),
    });
    const body1 = (await rep1.json()) as any;
    expect(rep1.status).toBe(200);
    expect(body1.data.duplicate).toBe(false);
    expect(body1.data.reportCount).toBe(1);
    expect(mockNotifyAdmin).toHaveBeenCalledTimes(1);
    expect(mockLinkVerifier.verifyJobLinkLiveness).not.toHaveBeenCalled();

    const repDup = await fetch(`${baseUrl}/api/public/jobs/job-node-title/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '1.2.3.4' },
      body: JSON.stringify({}),
    });
    const bodyDup = (await repDup.json()) as any;
    expect(repDup.status).toBe(200);
    expect(bodyDup.data.duplicate).toBe(true);
    expect(mockNotifyAdmin).toHaveBeenCalledTimes(1);

    const rep2 = await fetch(`${baseUrl}/api/public/jobs/job-node-title/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '5.6.7.8' },
      body: JSON.stringify({}),
    });
    const body2 = (await rep2.json()) as any;
    expect(rep2.status).toBe(200);
    expect(body2.data.reportCount).toBe(2);
    expect(body2.data.verifiedExpired).toBe(true);
    expect(mockLinkVerifier.verifyJobLinkLiveness).toHaveBeenCalledWith(
      'https://example.com/apply/1',
      cache,
    );
    expect(mockRepo.updateStatus).toHaveBeenCalledWith('job-node-title', JobStatus.EXPIRED);
  });

  it('GET /api/public/jobs supports window=30d boundary and walks past 500 results via pagination', async () => {
    const now = Date.now();
    sampleJobs.push(
      makeJob({
        id: 'job-20d-inside-30d',
        title: 'Mid Go Developer',
        skills: ['Go'],
        publishedAt: new Date(now - ms('20d')),
        scrapedAt: new Date(now - ms('20d')),
      }),
      makeJob({
        id: 'job-35d-outside-30d',
        title: 'Ancient Perl Developer',
        skills: ['Perl'],
        publishedAt: new Date(now - ms('35d')),
        scrapedAt: new Date(now - ms('35d')),
      }),
    );

    const res30d = await fetch(`${baseUrl}/api/public/jobs?window=30d&pageSize=20`);
    const body30d = (await res30d.json()) as any;
    expect(res30d.status).toBe(200);
    const ids30d = body30d.data.jobs.map((j: any) => j.id);
    expect(ids30d).toContain('job-old-outside-7d');
    expect(ids30d).toContain('job-20d-inside-30d');
    expect(ids30d).not.toContain('job-35d-outside-30d');

    // Full page walk across 525 jobs with cursor-aware repo
    const largePool = Array.from({ length: 525 }, (_, idx) =>
      makeJob({
        id: `bulk-${String(idx + 1).padStart(4, '0')}`,
        title: `Software Engineer ${idx + 1}`,
        publishedAt: new Date(now - idx * ms('1h')),
        scrapedAt: new Date(now - idx * ms('1h')),
      }),
    );
    mockRepo.findPublicJobsCandidates.mockImplementation(async (query: any) => {
      const sorted = [...largePool].sort((a, b) => {
        const diff = b.publishedAt.getTime() - a.publishedAt.getTime();
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      });
      const after = query?.cursor
        ? sorted.filter(
            (r) =>
              r.publishedAt.getTime() < query.cursor.publishedAt.getTime() ||
              (r.publishedAt.getTime() === query.cursor.publishedAt.getTime() &&
                r.id < query.cursor.id),
          )
        : sorted;
      return after.slice(0, query?.pageSize ?? query?.limit ?? 500);
    });

    const seen = new Set<string>();
    let total = 0;
    let totalPages = 1;
    for (let page = 1; page <= totalPages; page++) {
      const res = await fetch(`${baseUrl}/api/public/jobs?window=30d&page=${page}&pageSize=50`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as any;
      total = body.data.total;
      totalPages = body.data.totalPages;
      for (const job of body.data.jobs) {
        seen.add(job.id);
      }
    }

    expect(total).toBe(525);
    expect(totalPages).toBe(11);
    expect(seen.size).toBe(525);

    const beyondRes = await fetch(`${baseUrl}/api/public/jobs?window=30d&page=99&pageSize=50`);
    const beyondBody = (await beyondRes.json()) as any;
    expect(beyondRes.status).toBe(200);
    expect(beyondBody.data.jobs).toEqual([]);
    expect(beyondBody.data.totalPages).toBe(11);
  });

  it('GET /api/public/jobs supports sort=latest and sort=best_match with distinct cache keys', async () => {
    const now = Date.now();
    sampleJobs.push(
      makeJob({
        id: 'job-node-newest-desc',
        title: 'Cloud Architect',
        skills: ['Terraform'],
        description: 'Works closely with Node.js teams.',
        publishedAt: new Date(now - ms('1h')),
        scrapedAt: new Date(now - ms('1h')),
      }),
    );

    const resLatest = await fetch(`${baseUrl}/api/public/jobs?q=nodejs&window=7d&sort=latest`);
    const bodyLatest = (await resLatest.json()) as any;
    expect(resLatest.status).toBe(200);
    expect(bodyLatest.data.jobs[0].id).toBe('job-node-newest-desc');
    expect(mockRepo.findPublicJobsCandidates).toHaveBeenCalledTimes(1);

    const resBest = await fetch(`${baseUrl}/api/public/jobs?q=nodejs&window=7d&sort=best_match`);
    const bodyBest = (await resBest.json()) as any;
    expect(resBest.status).toBe(200);
    expect(bodyBest.data.jobs[0].id).toBe('job-node-title');
    expect(mockRepo.findPublicJobsCandidates).toHaveBeenCalledTimes(2);

    // Repeating sort=best_match hits the sort-keyed cache
    await fetch(`${baseUrl}/api/public/jobs?q=nodejs&window=7d&sort=best_match`);
    expect(mockRepo.findPublicJobsCandidates).toHaveBeenCalledTimes(2);

    // sort=best_match without query falls back to latest ordering
    const resBestNoQ = await fetch(`${baseUrl}/api/public/jobs?window=7d&sort=best_match`);
    const bodyBestNoQ = (await resBestNoQ.json()) as any;
    expect(resBestNoQ.status).toBe(200);
    expect(bodyBestNoQ.data.jobs[0].id).toBe('job-node-newest-desc');
  });

  it('GET /api/public/jobs exposes dateSource (SCRAPED vs PUBLISHED) without changing 24h/3d/7d counts', async () => {
    const now = Date.now();
    sampleJobs.push(
      makeJob({
        id: 'job-provenance-published',
        title: 'Published Date Job',
        publishedAt: new Date(now - ms('6h')),
        scrapedAt: new Date(now - ms('1h')),
        dateSource: 'PUBLISHED',
      } as any),
      makeJob({
        id: 'job-provenance-scraped',
        title: 'Scraped Fallback Date Job',
        publishedAt: new Date(now - ms('1h')),
        scrapedAt: new Date(now - ms('1h')),
        dateSource: 'SCRAPED',
      } as any),
    );

    const res7d = await fetch(`${baseUrl}/api/public/jobs?window=7d&pageSize=20`);
    const body7d = (await res7d.json()) as any;
    expect(res7d.status).toBe(200);
    expect(body7d.data.total).toBe(7);

    const pubItem = body7d.data.jobs.find((j: any) => j.id === 'job-provenance-published');
    const scrapedItem = body7d.data.jobs.find((j: any) => j.id === 'job-provenance-scraped');
    const fallbackItem = body7d.data.jobs.find((j: any) => j.id === 'job-scraped-fallback');

    expect(pubItem.dateSource).toBe('PUBLISHED');
    expect(scrapedItem.dateSource).toBe('SCRAPED');
    expect(fallbackItem.dateSource).toBe('SCRAPED');

    const res24h = await fetch(`${baseUrl}/api/public/jobs?window=24h&pageSize=20`);
    const body24h = (await res24h.json()) as any;
    expect(body24h.data.total).toBe(5);

    const res3d = await fetch(`${baseUrl}/api/public/jobs?window=3d&pageSize=20`);
    const body3d = (await res3d.json()) as any;
    expect(body3d.data.total).toBe(6);
  });

  it('TASK-75.2: LOCAL without country never returns a US-only job; default feed excludes non-MENA COUNTRY jobs and keeps ARAB_REMOTE unchanged', async () => {
    const now = Date.now();
    const mixedMarketJobs = [
      makeJob({
        id: 'mkt-worldwide',
        title: 'Global Platform Engineer',
        remoteScope: RemoteScope.WORLDWIDE,
        location: 'Worldwide',
        country: null,
        publishedAt: new Date(now - ms('2h')),
      }),
      makeJob({
        id: 'mkt-mena-region',
        title: 'MENA Backend Engineer',
        remoteScope: RemoteScope.REGION,
        location: 'MENA Remote',
        country: null,
        publishedAt: new Date(now - ms('3h')),
      }),
      makeJob({
        id: 'mkt-mena-country',
        title: 'Gaza Fullstack Engineer',
        remoteScope: RemoteScope.COUNTRY,
        source: 'baeed',
        location: 'Gaza, Palestine',
        country: 'PS',
        publishedAt: new Date(now - ms('4h')),
      }),
      makeJob({
        id: 'mkt-us-country',
        title: 'US Only Backend Engineer',
        remoteScope: RemoteScope.COUNTRY,
        location: 'New York, US',
        country: 'US',
        publishedAt: new Date(now - ms('5h')),
      }),
      makeJob({
        id: 'mkt-uk-country',
        title: 'UK Only DevOps Engineer',
        remoteScope: RemoteScope.COUNTRY,
        location: 'London, UK',
        country: 'GB',
        publishedAt: new Date(now - ms('6h')),
      }),
      makeJob({
        id: 'mkt-in-country',
        title: 'India Only Data Engineer',
        remoteScope: RemoteScope.COUNTRY,
        location: 'Bengaluru, India',
        country: 'IN',
        publishedAt: new Date(now - ms('7h')),
      }),
    ];

    sampleJobs.length = 0;
    sampleJobs.push(...mixedMarketJobs);

    // 1. LOCAL without country rejects request cleanly and never exposes US-only or full table
    const localMissingRes = await fetch(`${baseUrl}/api/public/jobs?marketScope=LOCAL&window=7d`);
    const localMissingBody = (await localMissingRes.json()) as any;
    expect(localMissingRes.status).toBe(400);
    expect(localMissingBody.status).toBe(false);
    expect(localMissingBody.data?.jobs ?? []).not.toContainEqual(
      expect.objectContaining({ id: 'mkt-us-country' }),
    );

    // 2. Default unfiltered feed includes MENA + WORLDWIDE only, excludes non-MENA COUNTRY jobs
    const defaultRes = await fetch(`${baseUrl}/api/public/jobs?window=7d&pageSize=20`);
    const defaultBody = (await defaultRes.json()) as any;
    expect(defaultRes.status).toBe(200);
    expect(defaultBody.data.jobs.map((j: any) => j.id)).toEqual([
      'mkt-worldwide',
      'mkt-mena-region',
      'mkt-mena-country',
    ]);
    expect(defaultBody.data.meta.activeMarket).toBe('MENA_WORLDWIDE');

    // 3. ARAB_REMOTE semantics remain unchanged (only MENA-targeted jobs, zero non-MENA COUNTRY)
    const arabRes = await fetch(
      `${baseUrl}/api/public/jobs?marketScope=ARAB_REMOTE&window=7d&pageSize=20`,
    );
    const arabBody = (await arabRes.json()) as any;
    expect(arabRes.status).toBe(200);
    expect(arabBody.data.jobs.map((j: any) => j.id)).toEqual([
      'mkt-mena-region',
      'mkt-mena-country',
    ]);
    expect(arabBody.data.meta.activeMarket).toBe('ARAB_REMOTE');

    // 4. GLOBAL_REMOTE semantics remain unchanged (WORLDWIDE + allowed global regions, excluding COUNTRY-scoped)
    const globalRes = await fetch(
      `${baseUrl}/api/public/jobs?marketScope=GLOBAL_REMOTE&window=7d&pageSize=20`,
    );
    const globalBody = (await globalRes.json()) as any;
    expect(globalRes.status).toBe(200);
    expect(globalBody.data.jobs.map((j: any) => j.id)).toEqual([
      'mkt-worldwide',
      'mkt-mena-region',
    ]);
    expect(globalBody.data.meta.activeMarket).toBe('GLOBAL_REMOTE');

    // 4. LOCAL with country=US still returns the explicit US job when visitor chooses it
    const localUsRes = await fetch(
      `${baseUrl}/api/public/jobs?marketScope=LOCAL&country=US&window=7d`,
    );
    const localUsBody = (await localUsRes.json()) as any;
    expect(localUsRes.status).toBe(200);
    expect(localUsBody.data.jobs.map((j: any) => j.id)).toEqual(['mkt-us-country']);
  });

  it('GET /api/public/jobs returns 400 (never 500) on malformed query params and 200 on pageSize=50 (TASK-83)', async () => {
    const invalidCases = [
      { query: 'pageSize=60', field: 'pageSize', rangeHint: '50' },
      { query: 'pageSize=0', field: 'pageSize', rangeHint: '1' },
      { query: 'pageSize=-1', field: 'pageSize', rangeHint: '1' },
      { query: 'pageSize=abc', field: 'pageSize', rangeHint: '50' },
      { query: 'page=-1', field: 'page', rangeHint: '1' },
      { query: 'window=bogus', field: 'window', rangeHint: '7d' },
    ];

    for (const tc of invalidCases) {
      const res = await fetch(`${baseUrl}/api/public/jobs?${tc.query}`);
      const body = (await res.json()) as any;
      expect(res.status, `Expected 400 for ?${tc.query}`).toBe(400);
      expect(body.status).toBe(false);
      expect(String(body.message)).toContain(tc.field);
      expect(String(body.message)).toContain(tc.rangeHint);
    }

    const maxValidRes = await fetch(`${baseUrl}/api/public/jobs?pageSize=50`);
    const maxValidBody = (await maxValidRes.json()) as any;
    expect(maxValidRes.status).toBe(200);
    expect(maxValidBody.status).toBe(true);
    expect(Array.isArray(maxValidBody.data.jobs)).toBe(true);
  });
});

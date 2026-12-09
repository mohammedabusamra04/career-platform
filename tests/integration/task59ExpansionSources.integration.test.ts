import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  For9aJobSource,
  AkhtabootJobSource,
  GulfTalentJobSource,
  JobMatchPalestineJobSource,
  GreenhouseJobSource,
  LeverJobSource,
  JobSourceCoordinator,
  JobSourceRegistry,
} from '../../src/modules/jobs/sources/index.js';
import { JobCollectionService } from '../../src/modules/jobs/job.collection.service.js';
import { JobSourceType } from '../../src/modules/jobs/job.types.js';
import { LinkTier, getLinkTier } from '../../src/modules/deduplication/listingMerger.service.js';
import type {
  IJobRepository,
  NormalizedJobInput,
} from '../../src/modules/jobs/repositories/job.repository.interface.js';
import { activeJobSources } from '../../src/config/services.js';
import { loadSourceFixture, loadSourceJsonFixture } from '../helpers/fixtureLoader.js';

describe('TASK-59 Integration: Arab Regional & Direct ATS Sources End-to-End Normalization', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('collects, normalizes, validates, classifies, and persists jobs from all 6 new adapters without paid aggregators', async () => {
    const for9aHtml = loadSourceFixture('for9a.html');
    const akhtabootHtml = loadSourceFixture('akhtaboot.html');
    const gulftalentHtml = loadSourceFixture('gulftalent.html');
    const jobmatchHtml = loadSourceFixture('jobmatchPalestine.html');
    const rawGreenhouse = loadSourceJsonFixture<{ jobs: Array<Record<string, unknown>> }>(
      'greenhouse.json',
    );
    const greenhouseJson = {
      ...rawGreenhouse,
      jobs: rawGreenhouse.jobs.map((job) => ({ ...job, updated_at: new Date().toISOString() })),
    };
    const rawLever = loadSourceJsonFixture<Array<Record<string, unknown>>>('lever.json');
    const leverJson = rawLever.map((job) => ({ ...job, createdAt: Date.now() }));

    global.fetch = vi.fn().mockImplementation(async (rawUrl: string) => {
      const url = String(rawUrl);
      if (url.includes('for9a.com')) {
        return { ok: true, text: async () => for9aHtml };
      }
      if (url.includes('akhtaboot.com')) {
        return { ok: true, text: async () => akhtabootHtml };
      }
      if (url.includes('gulftalent.com')) {
        return { ok: true, text: async () => gulftalentHtml };
      }
      if (url.includes('jobmatch.ps')) {
        return { ok: true, text: async () => jobmatchHtml };
      }
      if (url.includes('boards-api.greenhouse.io')) {
        return { ok: true, json: async () => greenhouseJson };
      }
      if (url.includes('api.lever.co')) {
        return { ok: true, json: async () => leverJson };
      }
      return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
    });

    const persisted: NormalizedJobInput[] = [];
    const repoStub: IJobRepository = {
      upsertJob: vi.fn(async (input) => {
        persisted.push(input);
        return { id: `job-${persisted.length}`, ...input } as any;
      }),
      upsertJobWithResult: vi.fn(async (input) => {
        persisted.push(input);
        return { job: { id: `job-${persisted.length}`, ...input } as any, isNew: true };
      }),
    } as unknown as IJobRepository;

    const sources = [
      new For9aJobSource(),
      new AkhtabootJobSource(),
      new GulfTalentJobSource(),
      new JobMatchPalestineJobSource(),
      new GreenhouseJobSource(['acmecloud']),
      new LeverJobSource(['menatech']),
    ];

    const mockAdvisoryLock = {
      tryAcquire: vi.fn().mockResolvedValue(true),
      release: vi.fn().mockResolvedValue(undefined),
    };
    const mockEnricher = {
      enrichJobs: vi.fn(async (jobs: any[]) => jobs),
    };

    const coordinator = new JobSourceCoordinator(sources);
    const collectionService = new JobCollectionService(
      coordinator,
      repoStub,
      undefined,
      undefined,
      undefined,
      mockAdvisoryLock,
      undefined,
      mockEnricher as any,
    );

    const cycle = await collectionService.executeCollectionCycle({
      force: true,
      query: { jobTitle: 'Engineer' },
    });

    expect(cycle.executed).toBe(true);
    expect(cycle.stats?.sourcesAttempted).toBe(6);
    expect(cycle.stats?.sourcesFailed).toBe(0);

    const seenSources = new Set(persisted.map((job) => job.source));
    expect(seenSources).toEqual(
      new Set([
        JobSourceType.FOR9A,
        JobSourceType.AKHTABOOT,
        JobSourceType.GULF_TALENT,
        JobSourceType.JOBMATCH_PALESTINE,
        JobSourceType.GREENHOUSE,
        JobSourceType.LEVER,
      ]),
    );

    // TASK-61: Internships are now ingested and classified as INTERN
    expect(
      persisted.some(
        (j) => /\bintern\b|internship|trainee/i.test(j.title) && j.experienceLevel === 'INTERN',
      ),
    ).toBe(true);

    // Direct ATS precedence & Job Board tiers
    expect(getLinkTier('https://boards.greenhouse.io/acmecloud/jobs/900101', 'greenhouse')).toBe(
      LinkTier.DIRECT_ATS,
    );
    expect(getLinkTier('https://jobs.lever.co/menatech/lever-1111-aaaa', 'lever')).toBe(
      LinkTier.DIRECT_ATS,
    );
    expect(getLinkTier('https://www.for9a.com/opportunities/jobs/101', 'for9a')).toBe(
      LinkTier.JOB_BOARD,
    );

    // Registry badges
    expect(JobSourceRegistry.formatSourceBadge(JobSourceType.FOR9A, 'en')).toContain('For9a');
    expect(JobSourceRegistry.formatSourceBadge(JobSourceType.JOBMATCH_PALESTINE, 'en')).toContain(
      'JobMatch Palestine',
    );
    expect(JobSourceRegistry.formatSourceBadge(JobSourceType.GREENHOUSE, 'en')).toContain(
      'Greenhouse',
    );
    expect(JobSourceRegistry.formatSourceBadge(JobSourceType.LEVER, 'en')).toContain('Lever');
  });

  it('registers all 6 free expansion sources in activeJobSources without paid aggregators', () => {
    const activeTypes = new Set(activeJobSources.map((s) => s.type));
    expect(activeTypes.has(JobSourceType.FOR9A)).toBe(true);
    expect(activeTypes.has(JobSourceType.AKHTABOOT)).toBe(true);
    expect(activeTypes.has(JobSourceType.GULF_TALENT)).toBe(true);
    expect(activeTypes.has(JobSourceType.JOBMATCH_PALESTINE)).toBe(true);
    expect(activeTypes.has(JobSourceType.GREENHOUSE)).toBe(true);
    expect(activeTypes.has(JobSourceType.LEVER)).toBe(true);

    // Paid Firecrawl/RapidAPI aggregators must not be required
    expect(activeTypes.has('firecrawl_linkedin' as JobSourceType)).toBe(false);
  });
});

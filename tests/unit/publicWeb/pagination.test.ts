import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ms from 'ms';
import {
  ExperienceLevel,
  JobAnalysisStatus,
  JobStatus,
  RemoteScope,
  Specialization,
  WorkType,
} from '../../../src/shared/types/domain.types.js';
import type {
  IJobRepository,
  JobEntity,
  PublicJobsRepoQuery,
} from '../../../src/modules/jobs/repositories/job.repository.interface.js';
import { sortAndPaginateExplorerJobs } from '../../../src/modules/jobs/explorer/jobExplorer.pagination.js';
import type { ExplorerJobItem } from '../../../src/modules/jobs/explorer/jobExplorer.types.js';
import { PublicJobsService } from '../../../src/modules/publicWeb/publicJobs.service.js';
import { PublicStatsService } from '../../../src/modules/publicWeb/publicStats.service.js';
import logger from '../../../src/shared/utils/logger.js';
import { buildPaginationModel } from '../../../web/src/utils/pagination.js';
import { readFiltersFromUrl, writeFiltersToUrl } from '../../../web/src/utils/urlSync.js';
import { UI_COPY } from '../../../web/src/i18n/copy.js';
import { JobCard } from '../../../web/src/components/JobCard.js';
import { FiltersBar } from '../../../web/src/components/FiltersBar.js';
import { StatsTicker } from '../../../web/src/components/StatsTicker.js';
import { JobsPage } from '../../../web/src/pages/JobsPage.js';
import type { PublicJobItem, PublicStatsData } from '../../../web/src/types/publicApi.js';

function makeEntity(overrides: Partial<JobEntity> = {}): JobEntity {
  const now = new Date();
  const id = overrides.id ?? 'job-1';
  return {
    id,
    deduplicationKey: `dedup-${id}`,
    semanticKey: `sem-${id}`,
    title: 'Backend Engineer',
    company: 'Acme',
    source: 'remotive',
    url: `https://example.com/jobs/${id}`,
    applicationUrl: `https://example.com/apply/${id}`,
    location: 'Worldwide',
    country: null,
    remoteScope: RemoteScope.WORLDWIDE,
    primarySpecialization: Specialization.BACKEND,
    secondarySpecialization: null,
    experienceLevel: ExperienceLevel.MID,
    workType: WorkType.FULL_TIME,
    description: 'Build reliable backend APIs.',
    skills: ['Node.js', 'PostgreSQL'],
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

function makePublicCardJob(overrides: Partial<PublicJobItem> = {}): PublicJobItem {
  return {
    id: overrides.id ?? 'card-1',
    title: 'Product Designer',
    company: 'DeployStudio',
    source: 'remotive',
    location: 'Cairo, Egypt',
    country: 'EG',
    remoteScope: 'WORLDWIDE',
    primarySpecialization: 'UIUX',
    secondarySpecialization: null,
    experienceLevel: 'MID',
    workType: 'FULL_TIME',
    description: 'Design developer tools.',
    skills: ['Figma', 'UI/UX'],
    salaryMin: 4000,
    salaryMax: 6000,
    currency: 'USD',
    publishedAt: new Date().toISOString(),
    applyPath: '/go/card-1',
    ...overrides,
  };
}

describe('Pagination 10-page window model', () => {
  it('shows all pages directly when totalPages <= 10 without +-10 jump controls', () => {
    const model = buildPaginationModel(2, 4);
    expect(model.pages).toEqual([1, 2, 3, 4]);
    expect(model.showFirst).toBe(false);
    expect(model.showLast).toBe(false);
    expect(model.jumpBackTarget).toBeNull();
    expect(model.jumpForwardTarget).toBeNull();
  });

  it('shows 10 page numbers, last-page shortcut, and +10 jump when totalPages = 42', () => {
    const model = buildPaginationModel(2, 42);
    expect(model.pages).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(model.showFirst).toBe(false);
    expect(model.showLast).toBe(true);
    expect(model.showTrailingEllipsis).toBe(true);
    expect(model.jumpBackTarget).toBe(1);
    expect(model.jumpForwardTarget).toBe(12);
  });

  it('centers a 10-page window in the middle with both -10 and +10 jumps', () => {
    const model = buildPaginationModel(20, 42);
    expect(model.pages).toHaveLength(10);
    expect(model.pages).toContain(20);
    expect(model.showFirst).toBe(true);
    expect(model.showLast).toBe(true);
    expect(model.jumpBackTarget).toBe(10);
    expect(model.jumpForwardTarget).toBe(30);
  });
});

describe('TASK-73.1: PublicJobsService cursor pagination, out-of-range pages, safety ceiling, and sort parity', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns empty jobs array with accurate totalPages when page > totalPages (no clamping)', async () => {
    const now = Date.now();
    const jobs = Array.from({ length: 5 }, (_, idx) =>
      makeEntity({
        id: `job-p-${idx + 1}`,
        publishedAt: new Date(now - idx * ms('1h')),
      }),
    );

    const repo = {
      findPublicJobsCandidates: vi.fn().mockResolvedValue(jobs),
    } as unknown as IJobRepository;

    const service = new PublicJobsService({ jobRepository: repo });
    const result = await service.searchJobs({ window: '7d', page: 11, pageSize: 2 });

    expect(result.total).toBe(5);
    expect(result.totalPages).toBe(3);
    expect(result.page).toBe(11);
    expect(result.jobs).toEqual([]);
  });

  it('loops with cursor until the window is exhausted so candidates past 500 are all reachable', async () => {
    const now = Date.now();
    const allJobs = Array.from({ length: 55 }, (_, idx) =>
      makeEntity({
        id: `job-cur-${String(idx + 1).padStart(3, '0')}`,
        publishedAt: new Date(now - idx * ms('1h')),
      }),
    );

    const fetchMock = vi.fn().mockImplementation(async (query: PublicJobsRepoQuery) => {
      const sorted = [...allJobs].sort((a, b) => {
        const diff = b.publishedAt.getTime() - a.publishedAt.getTime();
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      });
      const afterCursor = query.cursor
        ? sorted.filter(
            (row) =>
              row.publishedAt.getTime() < query.cursor!.publishedAt.getTime() ||
              (row.publishedAt.getTime() === query.cursor!.publishedAt.getTime() &&
                row.id < query.cursor!.id),
          )
        : sorted;
      const take = query.pageSize ?? query.limit ?? 500;
      return afterCursor.slice(0, take);
    });

    const repo = {
      findPublicJobsCandidates: fetchMock,
    } as unknown as IJobRepository;

    const service = new PublicJobsService({
      jobRepository: repo,
      candidateBatchSize: 20,
    } as any);

    const page1 = await service.searchJobs({ window: '7d', page: 1, pageSize: 50 });
    const page2 = await service.searchJobs({ window: '7d', page: 2, pageSize: 50 });

    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(page1.total).toBe(55);
    expect(page1.jobs).toHaveLength(50);
    expect(page2.jobs).toHaveLength(5);
  });

  it('stops at the safety ceiling and logs one structured warning via logger.warn', async () => {
    const now = Date.now();
    const allJobs = Array.from({ length: 8 }, (_, idx) =>
      makeEntity({
        id: `job-ceil-${idx + 1}`,
        publishedAt: new Date(now - idx * ms('1h')),
      }),
    );

    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn().mockImplementation(async (query: PublicJobsRepoQuery) => {
      const afterCursor = query.cursor
        ? allJobs.filter(
            (row) =>
              row.publishedAt.getTime() < query.cursor!.publishedAt.getTime() ||
              (row.publishedAt.getTime() === query.cursor!.publishedAt.getTime() &&
                row.id < query.cursor!.id),
          )
        : allJobs;
      const take = query.pageSize ?? query.limit ?? 500;
      return afterCursor.slice(0, take);
    });

    const repo = {
      findPublicJobsCandidates: fetchMock,
    } as unknown as IJobRepository;

    const service = new PublicJobsService({
      jobRepository: repo,
      candidateBatchSize: 2,
      maxCandidates: 5,
    } as any);

    const result = await service.searchJobs({ window: '7d', page: 1, pageSize: 10 });

    expect(result.total).toBe(5);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0]?.[0]).toMatch(/ceiling/i);
  });

  it('matches sortAndPaginateExplorerJobs ordering on the same fixture for both latest and best_match', async () => {
    const baseTime = Date.UTC(2026, 11, 29, 12, 0, 0);
    const fixture: JobEntity[] = [
      makeEntity({
        id: 'job-b',
        title: 'Backend Engineer',
        skills: ['Docker'],
        description: 'Requires Node.js experience',
        publishedAt: new Date(baseTime - ms('1h')),
        scrapedAt: new Date(baseTime - ms('1h')),
      }),
      makeEntity({
        id: 'job-a',
        title: 'Senior Node.js Engineer',
        skills: ['TypeScript'],
        description: 'Lead API development',
        publishedAt: new Date(baseTime - ms('4h')),
        scrapedAt: new Date(baseTime - ms('4h')),
      }),
      makeEntity({
        id: 'job-c',
        title: 'Platform Engineer',
        skills: ['Node.js'],
        description: 'Core services',
        publishedAt: new Date(baseTime - ms('1h')),
        scrapedAt: new Date(baseTime - ms('1h')),
      }),
    ];

    const repo = {
      findPublicJobsCandidates: vi.fn().mockResolvedValue(fixture),
    } as unknown as IJobRepository;
    const service = new PublicJobsService({ jobRepository: repo });

    const explorerItems: ExplorerJobItem[] = fixture.map((j) => ({
      id: j.id,
      title: j.title,
      company: j.company,
      url: j.url,
      publishedAt: j.publishedAt,
      score: j.id === 'job-a' ? 300 : j.id === 'job-c' ? 200 : 100,
      frameworkScore: j.id === 'job-a' ? 25 : j.id === 'job-c' ? 20 : 15,
    }));

    const publicLatest = await service.searchJobs({
      q: 'nodejs',
      window: '7d',
      sort: 'latest',
      pageSize: 10,
    } as any);
    const botLatest = sortAndPaginateExplorerJobs(explorerItems, {
      page: 1,
      pageSize: 10,
      sort: 'LATEST',
    });
    expect(publicLatest.jobs.map((j) => j.id)).toEqual(botLatest.jobs.map((j) => j.id));

    const publicBest = await service.searchJobs({
      q: 'nodejs',
      window: '7d',
      sort: 'best_match',
      pageSize: 10,
    } as any);
    const botBest = sortAndPaginateExplorerJobs(explorerItems, {
      page: 1,
      pageSize: 10,
      sort: 'BEST_MATCH',
    });
    expect(publicBest.jobs.map((j) => j.id)).toEqual(botBest.jobs.map((j) => j.id));

    // best_match without query falls back to latest ordering
    const publicBestNoQuery = await service.searchJobs({
      q: '',
      window: '7d',
      sort: 'best_match',
      pageSize: 10,
    } as any);
    expect(publicBestNoQuery.jobs.map((j) => j.id)).toEqual(botLatest.jobs.map((j) => j.id));
  });

  it('keeps PublicStatsService totalActive and PublicJobsService total identical for the 7d window', async () => {
    const now = Date.now();
    const candidates: JobEntity[] = [
      makeEntity({
        id: 'eligible-1',
        publishedAt: new Date(now - ms('2h')),
        scrapedAt: new Date(now - ms('2h')),
      }),
      makeEntity({
        id: 'stale-pub-fresh-scrape',
        publishedAt: new Date(now - ms('15d')),
        scrapedAt: new Date(now - ms('1h')),
      }),
      makeEntity({
        id: 'not-ready',
        publishedAt: new Date(now - ms('3h')),
        scrapedAt: new Date(now - ms('3h')),
        analysisStatus: JobAnalysisStatus.FAILED,
      }),
    ];

    const repo = {
      findPublicJobsCandidates: vi.fn().mockResolvedValue(candidates),
      findPublicStatsCandidates: vi.fn().mockResolvedValue(candidates),
    } as unknown as IJobRepository;

    const jobsService = new PublicJobsService({ jobRepository: repo });
    const statsService = new PublicStatsService({ jobRepository: repo });

    const [listRes, statsRes] = await Promise.all([
      jobsService.searchJobs({ window: '7d' }),
      statsService.getStats(),
    ]);

    expect(listRes.total).toBe(1);
    expect(statsRes.totalActive).toBe(listRes.total);
    expect(statsRes.added7d).toBe(listRes.total);
  });
});

describe('TASK-73.1: Web URL sync, copy hygiene, JobCard, FiltersBar, and 390x844 viewport', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    globalThis.window = originalWindow;
  });

  it('round-trips 30d window and sort choice through urlSync', () => {
    let writtenUrl = '';
    globalThis.window = {
      location: { pathname: '/', search: '?window=30d&sort=best_match&q=react&page=2' },
      history: {
        replaceState: (_state: unknown, _title: string, url: string) => {
          writtenUrl = url;
        },
      },
    } as unknown as Window & typeof globalThis;

    const parsed = readFiltersFromUrl(globalThis.window.location.search);
    expect(parsed.window).toBe('30d');
    expect((parsed as any).sort).toBe('best_match');
    expect(parsed.q).toBe('react');
    expect(parsed.page).toBe(2);

    writeFiltersToUrl(parsed);
    expect(writtenUrl).toContain('window=30d');
    expect(writtenUrl).toContain('sort=best_match');
  });

  it('contains no leftover old brand name or calmly translation, and softens About link claim', () => {
    for (const dict of [UI_COPY.ar, UI_COPY.en]) {
      const serialized = JSON.stringify(dict);
      expect(serialized).not.toContain('رواق');
      expect(serialized.toLowerCase()).not.toContain('calmly');
    }
    expect(UI_COPY.en.aboutHighlights[1].text.toLowerCase()).not.toContain(
      'no broken or duplicate links',
    );
    expect(UI_COPY.ar.aboutHighlights[1].text).not.toContain('بدون روابط معطلة أو مكررة');
  });

  it('renders JobCard fields per available data in AR/EN with no English "Not specified" fallback in Arabic', () => {
    const richJob = makePublicCardJob({
      location: 'Not specified',
      country: null,
      remoteScope: 'WORLDWIDE',
      workType: 'FULL_TIME',
      primarySpecialization: 'UIUX',
      salaryMin: 4000,
      salaryMax: 6000,
      currency: 'USD',
    });

    const arHtml = renderToStaticMarkup(
      React.createElement(JobCard, {
        job: richJob,
        lang: 'ar',
        onPreview: () => {},
      }),
    );

    expect(arHtml).not.toContain('Not specified');
    expect(arHtml).toContain('غير محدد');
    expect(arHtml).toContain('UI/UX');
    expect(arHtml).toContain('عن بُعد (عالمي)');
    expect(arHtml).toContain('دوام كامل');
    expect(arHtml).toContain('4000');
    expect(arHtml).toContain('USD');

    const minimalEnHtml = renderToStaticMarkup(
      React.createElement(JobCard, {
        job: makePublicCardJob({
          location: null,
          country: null,
          remoteScope: 'UNKNOWN',
          workType: 'UNKNOWN',
          salaryMin: null,
          salaryMax: null,
          currency: null,
        }),
        lang: 'en',
        onPreview: () => {},
      }),
    );

    expect(minimalEnHtml).toContain('Not specified');
    expect(minimalEnHtml).not.toContain('USD');
  });

  it('renders 30d window option, sort toggle, and no-query hint when best_match is selected without q', () => {
    const html = renderToStaticMarkup(
      React.createElement(FiltersBar, {
        filters: {
          q: '',
          spec: '',
          market: '',
          country: '',
          exp: 'ALL',
          work: '',
          window: '30d',
          sort: 'best_match',
          page: 1,
        } as any,
        chips: [],
        lang: 'en',
        onUpdate: () => {},
        onReset: () => {},
      }),
    );

    expect(html).toContain('value="30d"');
    expect(html).toContain(UI_COPY.en.sortLatest);
    expect(html).toContain(UI_COPY.en.sortBestMatch);
    expect(html).toContain(UI_COPY.en.sortBestMatchNeedsQuery);
  });

  it('hides StatsTicker and keeps search input in first viewport at 390x844', () => {
    const stats: PublicStatsData = {
      totalActive: 825,
      added24h: 40,
      added7d: 825,
      byWorkMode: { remote: 500, hybrid: 100, onsite: 225 },
      trendingStacks: [],
      generatedAt: new Date().toISOString(),
    };

    globalThis.window = {
      innerWidth: 390,
      innerHeight: 844,
      location: { pathname: '/', search: '' },
      history: { replaceState: () => {} },
      localStorage: { getItem: () => null, setItem: () => {} },
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as Window & typeof globalThis;

    const ticker390 = renderToStaticMarkup(React.createElement(StatsTicker, { stats, lang: 'en' }));
    expect(ticker390).toBe('');

    const pageHtml = renderToStaticMarkup(React.createElement(JobsPage, { lang: 'en', stats }));
    expect(pageHtml).toContain('type="search"');
    expect(pageHtml).toMatch(/max-height:\s*\d+px/);

    (globalThis.window as any).innerWidth = 768;
    const ticker768 = renderToStaticMarkup(React.createElement(StatsTicker, { stats, lang: 'en' }));
    expect(ticker768).toContain('stats-ticker-wrap');
  });
});

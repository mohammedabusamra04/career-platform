import { describe, it, expect, vi, beforeEach } from 'vitest';
import ms from 'ms';
import * as cheerio from 'cheerio';
import {
  SPECIALIZATION_SEARCH_QUERIES,
  buildSpecializationQueries,
} from '../../../src/modules/jobs/sources/core/specializationSearchQueries.js';
import {
  DEFAULT_MAX_AGE_MS,
  DEFAULT_MAX_JOBS_PER_SOURCE,
  DEFAULT_MAX_PAGES_PER_QUERY,
  collectPaginatedItems,
  extractHtmlListingDate,
  fetchHtmlPage,
  isListingOlderThan,
} from '../../../src/modules/jobs/sources/core/paginatedSourceCollector.js';
import { Specialization } from '../../../src/shared/types/domain.types.js';
import logger from '../../../src/shared/utils/logger.js';

describe('TASK-57: Specialization Search Queries & Paginated Source Collector', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('covers all 10 approved specializations in SPECIALIZATION_SEARCH_QUERIES', () => {
    const allSpecs = Object.values(Specialization);
    const coveredSpecs = SPECIALIZATION_SEARCH_QUERIES.map((q) => q.specialization);

    expect(allSpecs).toHaveLength(10);
    expect(coveredSpecs).toHaveLength(10);
    expect(new Set(coveredSpecs)).toEqual(new Set(allSpecs));

    for (const entry of SPECIALIZATION_SEARCH_QUERIES) {
      expect(entry.jobTitle.trim().length).toBeGreaterThan(0);
      expect(entry.arabicJobTitle.trim().length).toBeGreaterThan(0);
    }
  });

  it('splits into 10 queries when base query is omitted and preserves single query when provided', () => {
    const splitQueries = buildSpecializationQueries();
    expect(splitQueries).toHaveLength(10);

    const single = buildSpecializationQueries({ jobTitle: 'Rust Engineer' });
    expect(single).toEqual([{ jobTitle: 'Rust Engineer' }]);
  });

  it('defines default ingestion limits of 100 jobs, 5 pages, and 48h early-stop window', () => {
    expect(DEFAULT_MAX_JOBS_PER_SOURCE).toBeGreaterThanOrEqual(80);
    expect(DEFAULT_MAX_JOBS_PER_SOURCE).toBeLessThanOrEqual(100);
    expect(DEFAULT_MAX_PAGES_PER_QUERY).toBeGreaterThanOrEqual(3);
    expect(DEFAULT_MAX_PAGES_PER_QUERY).toBeLessThanOrEqual(5);
    expect(DEFAULT_MAX_AGE_MS).toBe(ms('48h'));
  });

  it('extracts explicit ISO and Arabic/English relative dates from HTML cards without fabricating dates', () => {
    const now = new Date('2026-12-07T12:00:00Z');
    const html = `
      <div class="card-iso"><time datetime="2026-12-06T12:00:00Z">Yesterday</time></div>
      <div class="card-ar"><span class="date">منذ 3 أيام</span></div>
      <div class="card-en"><span class="posted-date">Posted 5 hours ago</span></div>
      <div class="card-nodate"><h2>Backend Developer</h2><span>Cairo</span></div>
    `;
    const $ = cheerio.load(html);

    const isoDate = extractHtmlListingDate($, $('.card-iso').get(0)!, now);
    expect(isoDate?.toISOString()).toBe('2026-12-06T12:00:00.000Z');
    expect(isListingOlderThan(isoDate, ms('48h'), now)).toBe(false);

    const arDate = extractHtmlListingDate($, $('.card-ar').get(0)!, now);
    expect(arDate).not.toBeNull();
    expect(isListingOlderThan(arDate, ms('48h'), now)).toBe(true);

    const enDate = extractHtmlListingDate($, $('.card-en').get(0)!, now);
    expect(enDate).not.toBeNull();
    expect(isListingOlderThan(enDate, ms('48h'), now)).toBe(false);

    const noDate = extractHtmlListingDate($, $('.card-nodate').get(0)!, now);
    expect(noDate).toBeNull();
    expect(isListingOlderThan(noDate, ms('48h'), now)).toBe(false);
  });

  it('collects across 3-5 pages up to 100 items and stops early when stale cutoff is hit', async () => {
    const fetchedPages: number[] = [];

    const items = await collectPaginatedItems({
      query: { jobTitle: 'Backend' },
      maxJobs: 100,
      maxPages: 5,
      fetchPage: async (_q, page) => {
        fetchedPages.push(page);
        return `page-${page}`;
      },
      parsePage: (html) => {
        const pageNum = Number(html.replace('page-', ''));
        if (pageNum === 3) {
          return {
            items: Array.from({ length: 10 }, (_, idx) => ({
              url: `https://example.com/job/p${pageNum}-${idx}`,
            })),
            reachedStaleCutoff: true,
          };
        }
        return {
          items: Array.from({ length: 25 }, (_, idx) => ({
            url: `https://example.com/job/p${pageNum}-${idx}`,
          })),
          reachedStaleCutoff: false,
        };
      },
    });

    expect(fetchedPages).toEqual([1, 2, 3]);
    expect(items).toHaveLength(60);
  });

  it('distributes collection across all 10 specializations when query is omitted', async () => {
    const queriedTitles: string[] = [];

    const items = await collectPaginatedItems({
      maxJobs: 100,
      maxPages: 5,
      fetchPage: async (searchQuery, page) => {
        if (page === 1) {
          queriedTitles.push(searchQuery.jobTitle);
        }
        return `${searchQuery.jobTitle}::${page}`;
      },
      parsePage: (html) => {
        const [title, pageStr] = html.split('::');
        if (pageStr !== '1') {
          return { items: [], reachedStaleCutoff: false };
        }
        return {
          items: Array.from({ length: 10 }, (_, idx) => ({
            url: `https://example.com/${encodeURIComponent(title)}/${idx}`,
          })),
          reachedStaleCutoff: false,
        };
      },
    });

    expect(queriedTitles).toHaveLength(10);
    expect(items).toHaveLength(100);
  });

  it('logs HTTP error status and body length when fetchHtmlPage receives non-OK response or empty body', async () => {
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      statusText: 'Forbidden',
      text: async () => '<html>Just a moment...</html>',
    });

    const denied = await fetchHtmlPage('WuzzufJobSource', 'https://wuzzuf.net/search/jobs');
    expect(denied).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('HTTP 403'));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('htmlLength=29'));

    warnSpy.mockClear();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '   ',
    });

    const empty = await fetchHtmlPage(
      'BaeedJobSource',
      'https://baaeed.com/categories/remote-programming-jobs',
    );
    expect(empty).toBe('   ');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('htmlLength=0'));
  });
});

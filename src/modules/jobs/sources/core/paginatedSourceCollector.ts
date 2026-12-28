import type * as cheerio from 'cheerio';
import ms from 'ms';
import type { Job, JobSearchQuery, JobSourceType } from '../../job.types.js';
import { ExperienceLevel, WorkType } from '../../../../shared/types/job.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import { buildSpecializationQueries } from './specializationSearchQueries.js';
import { resolveWorkMode } from './regionalJobSupport.js';
import logger from '../../../../shared/utils/logger.js';

export type CheerioRoot = ReturnType<typeof cheerio.load>;
export type CheerioElement = Parameters<CheerioRoot>[0];

export const DEFAULT_MAX_JOBS_PER_SOURCE = 100;
export const DEFAULT_MAX_PAGES_PER_QUERY = 5;
export const DEFAULT_MAX_AGE_MS = ms('48h');
export const DEFAULT_PAGE_FETCH_TIMEOUT_MS = ms('8s');

export const DEFAULT_HTML_HEADERS: Readonly<Record<string, string>> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8',
};

export interface PageParseResult<T> {
  items: T[];
  reachedStaleCutoff: boolean;
}

export interface PaginatedCollectOptions<T extends { url: string; applicationUrl?: string }> {
  query?: JobSearchQuery;
  useArabicQueries?: boolean;
  maxJobs?: number;
  maxPages?: number;
  maxAgeMs?: number;
  now?: Date;
  fetchPage: (searchQuery: JobSearchQuery, page: number) => Promise<string | null>;
  parsePage: (
    html: string,
    searchQuery: JobSearchQuery,
    context: { maxAgeMs: number; now: Date },
  ) => PageParseResult<T>;
}

const DATE_SELECTOR =
  'time[datetime], [datetime], [data-date], .date, .posted-date, .job-date, .css-4c4ojb, [class*="date"], [class*="time"], [class*="ago"]';

/**
 * Extracts an explicit publication Date from an HTML job card if present.
 * Returns `null` when no explicit date token exists so undated fixtures never trigger early stop.
 */
export function extractHtmlListingDate(
  $: CheerioRoot,
  el: CheerioElement,
  now: Date = new Date(),
): Date | null {
  const card = $(el);
  const rawAttr =
    card.find('time[datetime], [datetime]').first().attr('datetime') ||
    card.attr('data-date') ||
    card.find('[data-date]').first().attr('data-date');

  if (rawAttr) {
    const parsedAttr = tryParsePublicationDate(rawAttr, now);
    if (parsedAttr) {
      return parsedAttr;
    }
  }

  const candidates = card.find(DATE_SELECTOR).toArray();
  for (const node of candidates) {
    const rawText = $(node)
      .text()
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^(?:posted|published|updated|added|on|تاريخ النشر|نشر)\s*:?\s*/i, '')
      .replace(/(\d+)\+\s*(?=(?:day|week|month|hour))/i, '$1 ');

    const parsed = tryParsePublicationDate(rawText, now);
    if (parsed) {
      return parsed;
    }
  }

  return null;
}

/**
 * Returns true only when an explicit listing timestamp is older than `maxAgeMs` (default 48h).
 */
export function isListingOlderThan(
  publishedAt: Date | null | undefined,
  maxAgeMs: number = DEFAULT_MAX_AGE_MS,
  now: Date = new Date(),
): boolean {
  if (!publishedAt || Number.isNaN(publishedAt.getTime())) {
    return false;
  }
  return now.getTime() - publishedAt.getTime() > maxAgeMs;
}

/**
 * Logs an explicit diagnostic warning when a non-empty response yields zero parsed jobs.
 */
export function logZeroYieldHtml(sourceTag: string, htmlLength: number, url?: string): void {
  const target = url ? ` for ${url}` : '';
  logger.warn(`[${sourceTag}] Parsed 0 jobs (htmlLength=${htmlLength})${target}`);
}

export interface BuildPaginatedJobInput {
  title: string;
  company: string;
  source: JobSourceType;
  link: string;
  location: string;
  description: string;
  isRemote: boolean;
  workType?: WorkType;
  publishedAt: Date;
  scrapedAt: Date;
  query: JobSearchQuery;
  skills?: string[];
}

/**
 * Builds a normalized raw Job record without injecting synthetic seniority or country guesses.
 */
export function buildPaginatedJob(input: BuildPaginatedJobInput): Job {
  const workType =
    input.workType ??
    resolveWorkMode(`${input.title} ${input.location} ${input.description}`, {
      remote: input.isRemote,
    });
  return {
    title: input.title,
    company: input.company,
    source: input.source,
    applicationUrl: input.link,
    url: input.link,
    location: input.location,
    country: undefined,
    remote: workType === WorkType.REMOTE,
    workType,
    experienceLevel: ExperienceLevel.UNKNOWN,
    description: input.description,
    skills: input.skills ?? input.query.skills ?? [],
    publicationDate: input.publishedAt,
    publishedAt: input.publishedAt,
    scrapedAt: input.scrapedAt,
  };
}

/**
 * Fetches an HTML/JSON page with timeout and explicit warning logging on HTTP errors and length.
 */
export async function fetchHtmlPage(
  sourceTag: string,
  url: string,
  headers: Record<string, string> = DEFAULT_HTML_HEADERS,
  timeoutMs: number = DEFAULT_PAGE_FETCH_TIMEOUT_MS,
): Promise<string | null> {
  try {
    const response = await fetch(url, {
      headers: { ...DEFAULT_HTML_HEADERS, ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      const errorBody =
        typeof response.text === 'function' ? await response.text().catch(() => '') : '';
      logger.warn(
        `[${sourceTag}] HTTP ${response.status} ${response.statusText || 'Error'} (htmlLength=${errorBody.length}) for ${url}`,
      );
      return null;
    }

    const body = await response.text();
    if (!body || body.trim().length === 0) {
      logger.warn(`[${sourceTag}] Empty response body (htmlLength=0) for ${url}`);
    }
    return body;
  } catch (err: unknown) {
    logger.warn(`[${sourceTag}] Fetch error for ${url}: ${(err as Error).message}`);
    return null;
  }
}

/**
 * Runs paginated collection across either a single query or all 10 specialization queries,
 * deduplicating by URL, enforcing per-source caps (80-100), and halting early on 48h stale items.
 */
export async function collectPaginatedItems<T extends { url: string; applicationUrl?: string }>(
  options: PaginatedCollectOptions<T>,
): Promise<T[]> {
  const maxJobs = options.maxJobs ?? DEFAULT_MAX_JOBS_PER_SOURCE;
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES_PER_QUERY;
  const maxAgeMs = options.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
  const now = options.now ?? new Date();

  const queries = buildSpecializationQueries(options.query, options.useArabicQueries);
  const collected: T[] = [];
  const seenUrls = new Set<string>();

  for (let queryIndex = 0; queryIndex < queries.length; queryIndex++) {
    const remainingBudget = maxJobs - collected.length;
    if (remainingBudget <= 0) {
      break;
    }

    const remainingQueries = queries.length - queryIndex;
    const queryCap = Math.ceil(remainingBudget / remainingQueries);
    const searchQuery = queries[queryIndex];
    let collectedForQuery = 0;

    for (let page = 1; page <= maxPages; page++) {
      const html = await options.fetchPage(searchQuery, page);
      if (!html) {
        break;
      }

      const parsed = options.parsePage(html, searchQuery, { maxAgeMs, now });
      let addedOnPage = 0;

      for (const item of parsed.items) {
        const dedupeKey = item.url || item.applicationUrl || '';
        if (!dedupeKey || seenUrls.has(dedupeKey)) {
          continue;
        }

        seenUrls.add(dedupeKey);
        collected.push(item);
        collectedForQuery++;
        addedOnPage++;

        if (collectedForQuery >= queryCap || collected.length >= maxJobs) {
          break;
        }
      }

      if (
        parsed.reachedStaleCutoff ||
        parsed.items.length === 0 ||
        addedOnPage === 0 ||
        collectedForQuery >= queryCap ||
        collected.length >= maxJobs
      ) {
        break;
      }
    }
  }

  return collected;
}

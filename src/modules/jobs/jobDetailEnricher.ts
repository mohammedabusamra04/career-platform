import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import ms from 'ms';
import type { Cache, ICache } from '../../cache/cache.interface.js';
import { cacheKeys } from '../../cache/cache.keys.js';
import { CACHE_TTL } from '../../cache/cache.ttl.js';
import logger from '../../shared/utils/logger.js';
import type { Job } from './job.types.js';
import {
  DEFAULT_MIN_DESCRIPTION_LENGTH,
  SNIPPET_MIN_DESCRIPTION_LENGTH,
  isSyntheticFallbackDescription,
  resolveInitialAnalysisStatus,
  shouldEnrichJob,
} from './enrichment/enrichmentTrigger.js';

export {
  DEFAULT_MIN_DESCRIPTION_LENGTH,
  SNIPPET_MIN_DESCRIPTION_LENGTH,
  resolveInitialAnalysisStatus,
  shouldEnrichJob,
};

export const WORKER_FETCH_TIMEOUT_MS = ms('8s');
export const WORKER_MAX_HTML_BYTES = 300 * 1024;

export interface JobEnrichedData {
  description?: string;
  experienceRequirements?: string;
  applicantLocationRequirements?: string;
  jobLocationType?: string;
}

export interface JobDetailEnricherOptions {
  concurrency?: number;
  timeoutMs?: number;
  maxBytes?: number;
}

export interface StrictEnrichResult<T> {
  job: T;
  enriched: boolean;
  details: JobEnrichedData | null;
}

const DOM_DESCRIPTION_SELECTORS = [
  '[data-testid="job-description"]',
  '[data-automation-id="job-description"]',
  '.job-description',
  '#job-description',
  '.job-details',
  '.job-view-description',
  '.baaeed-job-details',
  '.jd-desc',
  '.opportunity-description',
  '.opportunity-details',
  '.card-description',
  '.description-section',
  '.css-1uobp1k',
  '.t-break',
  '.job-content',
  '.description',
  'article',
  'main',
] as const;

export function hashUrl(url: string): string {
  return crypto.createHash('sha256').update(url.trim()).digest('hex');
}

function stripJsonLdHtml(rawDesc: string): string {
  if (!rawDesc.includes('<')) {
    return rawDesc.replace(/\s+/g, ' ').trim();
  }
  const $ = cheerio.load(rawDesc);
  return $('body').text().replace(/\s+/g, ' ').trim();
}

/**
 * Extracts Schema.org JobPosting JSON-LD or fallback DOM description from HTML.
 * Processes Cheerio DOM inside an isolated scope so memory is released immediately on return.
 */
export function extractJobPostingDetails(html: string): JobEnrichedData | null {
  if (!html || !html.trim()) {
    return null;
  }

  const $ = cheerio.load(html);

  // 1. Schema.org JobPosting via JSON-LD
  const scriptTags = $('script[type="application/ld+json"]').toArray();
  for (const script of scriptTags) {
    try {
      const content = $(script).html();
      if (!content || !content.trim()) continue;
      const parsed = JSON.parse(content.trim()) as Record<string, unknown> | unknown[];
      const candidates: unknown[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as { '@graph'?: unknown[] })['@graph'])
          ? (parsed as { '@graph': unknown[] })['@graph']
          : [parsed];

      for (const candidate of candidates) {
        if (!candidate || typeof candidate !== 'object') continue;
        const item = candidate as Record<string, unknown>;
        const itemType = item['@type'];
        const isJobPosting =
          itemType === 'JobPosting' ||
          (Array.isArray(itemType) && itemType.includes('JobPosting')) ||
          (typeof itemType === 'string' && itemType.includes('JobPosting'));

        if (!isJobPosting) continue;

        const cleanedDesc =
          typeof item.description === 'string' ? stripJsonLdHtml(item.description) : '';

        const expReq = item.experienceRequirements
          ? typeof item.experienceRequirements === 'string'
            ? item.experienceRequirements.replace(/\s+/g, ' ').trim()
            : JSON.stringify(item.experienceRequirements)
          : undefined;

        const locReqObj = item.applicantLocationRequirements as
          string | { name?: string } | undefined;
        const locReq = locReqObj
          ? typeof locReqObj === 'string'
            ? locReqObj.replace(/\s+/g, ' ').trim()
            : locReqObj.name || JSON.stringify(locReqObj)
          : undefined;

        const locType =
          typeof item.jobLocationType === 'string'
            ? item.jobLocationType.replace(/\s+/g, ' ').trim()
            : undefined;

        if (cleanedDesc.length > 50) {
          return {
            description: cleanedDesc,
            experienceRequirements: expReq,
            applicantLocationRequirements: locReq,
            jobLocationType: locType,
          };
        }
      }
    } catch (err: unknown) {
      logger.debug(
        `[JobDetailEnricher] JSON-LD parse warning: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // 2. Fallback DOM selectors for detailed job description
  for (const selector of DOM_DESCRIPTION_SELECTORS) {
    const el = $(selector);
    if (el.length > 0) {
      const cleaned = el.first().clone().find('script, style, noscript, svg').remove().end();
      const text = cleaned.text().replace(/\s+/g, ' ').trim();
      if (text.length >= 100) {
        return { description: text };
      }
    }
  }

  return null;
}

export async function readCappedResponseHtml(
  response: Response,
  maxBytes: number = WORKER_MAX_HTML_BYTES,
): Promise<string> {
  if (!response.body) {
    if (typeof response.text === 'function') {
      const text = await response.text();
      return text.length > maxBytes ? text.slice(0, maxBytes) : text;
    }
    return '';
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    const remaining = maxBytes - receivedBytes;
    if (remaining <= 0) {
      await reader.cancel().catch(() => undefined);
      break;
    }

    if (value.byteLength >= remaining) {
      chunks.push(value.subarray(0, remaining));
      receivedBytes += remaining;
      await reader.cancel().catch(() => undefined);
      break;
    }

    chunks.push(value);
    receivedBytes += value.byteLength;
  }

  const combined = new Uint8Array(receivedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder('utf-8').decode(combined);
}

const DEFAULT_FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8',
} as const;

/**
 * Strict streaming HTML fetch that caps response body at maxBytes (default 300KB)
 * and throws on non-2xx HTTP status or network errors so background workers can retry.
 */
export async function fetchHtmlStrict(
  url: string,
  timeoutMs: number = WORKER_FETCH_TIMEOUT_MS,
  maxBytes: number = WORKER_MAX_HTML_BYTES,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: DEFAULT_FETCH_HEADERS,
      redirect: 'follow',
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`HTTP ${response.status} fetching job detail page`);
    }

    return await readCappedResponseHtml(response, maxBytes);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fail-open streaming HTML fetch capped at maxBytes (default 300KB).
 */
export async function fetchHtmlSnippet(
  url: string,
  timeoutMs: number = WORKER_FETCH_TIMEOUT_MS,
  maxBytes: number = WORKER_MAX_HTML_BYTES,
): Promise<string> {
  try {
    return await fetchHtmlStrict(url, timeoutMs, maxBytes);
  } catch (err: unknown) {
    logger.debug(
      `[JobDetailEnricher] fetchHtmlSnippet failed for ${url}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return '';
  }
}

export class JobDetailEnricher {
  private readonly concurrency: number;
  private readonly timeoutMs: number;
  private readonly maxBytes: number;

  constructor(
    private readonly cache?: Cache | ICache | null,
    options?: JobDetailEnricherOptions,
  ) {
    this.concurrency = options?.concurrency ?? 5;
    this.timeoutMs = options?.timeoutMs ?? WORKER_FETCH_TIMEOUT_MS;
    this.maxBytes = options?.maxBytes ?? WORKER_MAX_HTML_BYTES;
  }

  public async enrichJob<T extends Partial<Job> & { url?: string; applicationUrl?: string | null }>(
    job: T,
  ): Promise<T> {
    try {
      const result = await this.enrichJobInternal(job, false);
      return result.job;
    } catch (err: unknown) {
      logger.debug(
        `[JobDetailEnricher] enrichJob fail-open fallback: ${err instanceof Error ? err.message : String(err)}`,
      );
      return job;
    }
  }

  public async enrichJobStrict<
    T extends Partial<Job> & { url?: string; applicationUrl?: string | null },
  >(job: T): Promise<StrictEnrichResult<T>> {
    return this.enrichJobInternal(job, true);
  }

  private async enrichJobInternal<
    T extends Partial<Job> & { url?: string; applicationUrl?: string | null },
  >(job: T, strict: boolean): Promise<StrictEnrichResult<T>> {
    if (!shouldEnrichJob(job)) {
      return { job, enriched: false, details: null };
    }

    const currentDesc = (job.description || '').trim();
    const targetUrl = job.applicationUrl || job.url;
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      return { job, enriched: false, details: null };
    }

    const hash = hashUrl(targetUrl);
    const cacheKey = cacheKeys.jobEnrichment(hash);

    if (this.cache) {
      try {
        const cached = await this.cache.get<JobEnrichedData>(cacheKey);
        if (
          cached &&
          cached.description &&
          this.isBetterDescription(cached.description, currentDesc, job)
        ) {
          job.description = cached.description;
          return { job, enriched: true, details: cached };
        }
      } catch (err: unknown) {
        logger.debug(
          `[JobDetailEnricher] Cache get failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    let html: string | null = strict
      ? await fetchHtmlStrict(targetUrl, this.timeoutMs, this.maxBytes)
      : await fetchHtmlSnippet(targetUrl, this.timeoutMs, this.maxBytes);

    if (!html) {
      return { job, enriched: false, details: null };
    }

    const details = extractJobPostingDetails(html);
    html = null;

    if (
      details &&
      details.description &&
      this.isBetterDescription(details.description, currentDesc, job)
    ) {
      job.description = details.description;

      if (this.cache) {
        try {
          await this.cache.set(cacheKey, details, CACHE_TTL.JOB_ENRICHMENT);
        } catch (err: unknown) {
          logger.debug(
            `[JobDetailEnricher] Cache set failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
      return { job, enriched: true, details };
    }

    return { job, enriched: false, details };
  }

  private isBetterDescription(candidate: string, currentDesc: string, job: Partial<Job>): boolean {
    if (candidate.length > currentDesc.length) {
      return true;
    }
    return (
      candidate.length >= 100 &&
      isSyntheticFallbackDescription(currentDesc, {
        title: job.title,
        company: job.company,
        location: job.location,
      })
    );
  }

  public async enrichJobs<
    T extends Partial<Job> & { url?: string; applicationUrl?: string | null },
  >(jobs: T[]): Promise<T[]> {
    if (!Array.isArray(jobs) || jobs.length === 0) {
      return [];
    }

    const enrichedList: T[] = new Array(jobs.length);
    const queue = jobs.map((job, index) => ({ job, index }));

    const workerCount = Math.min(this.concurrency, jobs.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (queue.length > 0) {
        const item = queue.shift();
        if (!item) break;
        try {
          enrichedList[item.index] = await this.enrichJob(item.job);
        } catch (err: unknown) {
          logger.warn(
            `[JobDetailEnricher] Worker enrichment error: ${err instanceof Error ? err.message : String(err)}`,
          );
          enrichedList[item.index] = item.job;
        }
      }
    });

    await Promise.all(workers);
    return enrichedList;
  }
}

export const jobDetailEnricher = new JobDetailEnricher();

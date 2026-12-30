import crypto from 'node:crypto';
import ms from 'ms';
import type { Cache, ICache } from '../../cache/cache.interface.js';
import { cacheKeys } from '../../cache/cache.keys.js';
import { CACHE_TTL } from '../../cache/cache.ttl.js';
import { isPaywalledOrMiddlemanUrl } from './sanitization/urlSanitizer.js';
import { assertSafePublicUrl, UnsafeUrlError } from '../../shared/network/urlSafety.js';
import logger from '../../shared/utils/logger.js';

export type JobLivenessStatus = 'ALIVE' | 'DEAD' | 'UNVERIFIED' | 'BLOCKED';

export interface JobLivenessResult {
  isAlive: boolean;
  status?: JobLivenessStatus;
  reason?: string;
  statusCode?: number;
  inconclusive?: boolean;
}

export const EXPIRED_JOB_REGEX =
  /\b(?:(?:this|the)\s+(?:job\s+position|job|position|posting|listing)\s+(?:has\s+expired|is\s+no\s+longer\s+available|was\s+removed)|no\s+longer\s+accepting\s+applications|application\s+period\s+has\s+ended|position\s+has\s+been\s+filled|job\s+not\s+found)\b/i;

export const STALE_POSTING_REGEX =
  /\bposted\s+(?:almost\s+)?(?:\d+\s+years?|(?:[2-9]|\d{2,})\s+months?)\s+ago\b/i;

export const CLOSURE_STEM_REGEX =
  /\b(?:expired|no\s+longer\s+(?:available|accepting|open|active)|not\s+available(?:\s+anymore)?|anymore|has\s+been\s+filled|position\s+filled|job\s+not\s+found|listing\s+(?:was\s+)?removed|page\s+not\s+found|404\s+not\s+found|job\s+closed|vacancy\s+closed)\b/i;

export const AGGREGATOR_FALLBACK_PAGE_REGEX =
  /\b(?:adzuna\s+jobs\s+search|search\s+jobs\s+on\s+adzuna|search\s+jobs\s+[-–—:]\s*adzuna|no\s+longer\s+available|this\s+job\s+ad\s+is\s+closed)\b/i;

export const WAF_BLOCK_REGEX =
  /\b(?:access\s+denied|403\s+forbidden|forbidden|edgesuite\.net|cloudflare|attention\s+required|security\s+service|pardon\s+our\s+interruption|request\s+blocked|unauthorized\s+access|geo-?blocked|awswaf|gokuprops|challenge-platform|aws-waf|cf-browser-verification|cf_chl_opt)\b/i;

export const LINK_VERIFIER_TIMEOUT_MS = ms('3.5s');
export const LINK_VERIFIER_SAMPLE_BYTES = 25 * 1024; // ~25KB
export const MAX_LINK_VERIFIER_REDIRECTS = 5;

const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);

const PROBE_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8',
  'Sec-Ch-Ua': '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
  'Sec-Ch-Ua-Mobile': '?0',
  'Sec-Ch-Ua-Platform': '"Windows"',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1',
};

function hashUrl(url: string): string {
  return crypto.createHash('sha256').update(url.trim()).digest('hex');
}

function unverifiedResult(reason: string, statusCode?: number): JobLivenessResult {
  return {
    isAlive: true,
    status: 'UNVERIFIED',
    inconclusive: true,
    ...(statusCode !== undefined ? { statusCode } : {}),
    reason,
  };
}

function deadResult(reason: string, statusCode?: number): JobLivenessResult {
  return {
    isAlive: false,
    status: 'DEAD',
    ...(statusCode !== undefined ? { statusCode } : {}),
    reason,
  };
}

function blockedResult(reason: string, statusCode?: number): JobLivenessResult {
  return {
    isAlive: false,
    status: 'BLOCKED',
    ...(statusCode !== undefined ? { statusCode } : {}),
    reason,
  };
}

function isWafOrChallengeBody(rawHtml: string, normalizedText: string): boolean {
  if (
    rawHtml.includes('awsWafCookieDomainList') ||
    rawHtml.includes('gokuProps') ||
    /window\.(?:awsWaf|gokuProps)/i.test(rawHtml) ||
    /\/cdn-cgi\/challenge-platform|cf-browser-verification|cf_chl_opt|attention\s+required!\s*\|\s*cloudflare/i.test(
      rawHtml,
    )
  ) {
    return true;
  }

  if (
    /<title[^>]*>\s*just\s+a\s+moment/i.test(rawHtml) &&
    /(?:cloudflare|challenge|javascript\s+and\s+cookies)/i.test(rawHtml)
  ) {
    return true;
  }

  return normalizedText.length < 5000 && WAF_BLOCK_REGEX.test(normalizedText);
}

/**
 * Normalizes HTML snippet by stripping markup and collapsing whitespace.
 */
export function normalizeHtmlText(htmlSnippet: string): string {
  return htmlSnippet
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchWithSafeRedirects(
  initialUrl: string,
  cache?: Cache | ICache | null,
  cacheKey?: string,
): Promise<{ response: Response; finalUrl: string } | { terminal: JobLivenessResult }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_LINK_VERIFIER_REDIRECTS; hop++) {
    const response = await fetch(currentUrl, {
      method: 'GET',
      headers: PROBE_HEADERS,
      signal: AbortSignal.timeout(LINK_VERIFIER_TIMEOUT_MS),
      redirect: 'manual',
    });

    if (!REDIRECT_STATUS_CODES.has(response.status)) {
      return { response, finalUrl: response.url || currentUrl };
    }

    const location = response.headers?.get?.('location');
    if (!location) {
      return {
        terminal: unverifiedResult(
          `HTTP ${response.status} redirect without Location header (inconclusive, keeping job)`,
          response.status,
        ),
      };
    }

    if (hop >= MAX_LINK_VERIFIER_REDIRECTS) {
      return {
        terminal: unverifiedResult(
          `Exceeded max redirect hops (${MAX_LINK_VERIFIER_REDIRECTS})`,
          response.status,
        ),
      };
    }

    let nextUrl: string;
    try {
      nextUrl = new URL(location, currentUrl).toString();
    } catch {
      return {
        terminal: blockedResult('Invalid redirect target URL', response.status),
      };
    }

    await assertSafePublicUrl(nextUrl);

    if (isPaywalledOrMiddlemanUrl(nextUrl)) {
      const result = blockedResult(
        'Redirected to paywalled or forced-signup middleman URL',
        response.status,
      );
      if (cacheKey) {
        await saveToCache(cache, cacheKey, result);
      }
      return { terminal: result };
    }

    currentUrl = nextUrl;
  }

  return {
    terminal: unverifiedResult(`Exceeded max redirect hops (${MAX_LINK_VERIFIER_REDIRECTS})`),
  };
}

/**
 * Verifies the liveness of a job application/detail URL.
 * Validates URL safety (SSRF guard) before the first request and on every manual redirect hop.
 * Treats 403, 429, 5xx, and WAF/Cloudflare challenge pages as UNVERIFIED; only 404, 410,
 * and explicit closed-posting / stale-age markers resolve to DEAD.
 */
export async function verifyJobLinkLiveness(
  url: string,
  cache?: Cache | ICache | null,
): Promise<JobLivenessResult> {
  if (!url || !url.trim()) {
    return blockedResult('Invalid or missing URL');
  }

  try {
    await assertSafePublicUrl(url);
  } catch (err: unknown) {
    if (err instanceof UnsafeUrlError) {
      return blockedResult(`Unsafe destination blocked: ${err.message}`);
    }
    const message = err instanceof Error ? err.message : String(err);
    return unverifiedResult(`DNS lookup failed: ${message} (inconclusive, keeping job)`);
  }

  if (isPaywalledOrMiddlemanUrl(url)) {
    return blockedResult('Paywalled or forced-signup middleman URL blocked');
  }

  const hash = hashUrl(url);
  const cacheKey = cacheKeys.linkLiveness(hash);

  if (cache) {
    try {
      const cached = await cache.get<JobLivenessResult>(cacheKey);
      if (cached && typeof cached.isAlive === 'boolean') {
        return cached;
      }
    } catch (err: unknown) {
      logger.debug(
        `[JobLinkVerifier] Cache read failed for ${url}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  try {
    const fetchOutcome = await fetchWithSafeRedirects(url, cache, cacheKey);
    if ('terminal' in fetchOutcome) {
      return fetchOutcome.terminal;
    }

    const { response, finalUrl } = fetchOutcome;
    const status = response.status;

    if (finalUrl && isPaywalledOrMiddlemanUrl(finalUrl)) {
      const result = blockedResult(
        'Redirected to paywalled or forced-signup middleman URL',
        status,
      );
      await saveToCache(cache, cacheKey, result);
      return result;
    }

    if (finalUrl && /[?&]not_found=true\b/i.test(finalUrl)) {
      const result = deadResult('Closed posting redirect (?not_found=true)', status);
      await saveToCache(cache, cacheKey, result);
      return result;
    }

    // Only explicit 404/410 HTTP statuses indicate a definitively dead posting
    if (status === 404 || status === 410) {
      const result = deadResult(
        `HTTP ${status} (${status === 410 ? 'Gone' : 'Not Found'})`,
        status,
      );
      await saveToCache(cache, cacheKey, result);
      return result;
    }

    // 403, 429, 202 anti-bot challenges, and any non-404/410 error status are UNVERIFIED
    if (status !== 404 && status !== 410 && (status < 200 || status >= 400 || status === 202)) {
      return unverifiedResult(
        `HTTP ${status} protection or transient block (inconclusive, keeping job)`,
        status,
      );
    }

    const rawHtml = await response.text();
    const htmlSnippet = rawHtml.slice(0, LINK_VERIFIER_SAMPLE_BYTES);
    const text = normalizeHtmlText(htmlSnippet);

    // WAF / Cloudflare / AWS WAF challenge bodies resolve to UNVERIFIED
    if (isWafOrChallengeBody(rawHtml, text)) {
      return unverifiedResult(
        'WAF / anti-bot challenge page detected (inconclusive, keeping job)',
        status,
      );
    }

    // Structural Stems: inspect <title>, <h1>, <h2>, and normalized headings
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawHtml);
    const titleText = titleMatch ? normalizeHtmlText(titleMatch[1]) : '';

    const h1Matches = Array.from(rawHtml.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi))
      .map((m) => normalizeHtmlText(m[1]))
      .join(' ');

    const h2Matches = Array.from(rawHtml.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi))
      .map((m) => normalizeHtmlText(m[1]))
      .join(' ');

    const structuralHeadings = `${titleText} ${h1Matches} ${h2Matches}`.toLowerCase();

    if (CLOSURE_STEM_REGEX.test(structuralHeadings)) {
      const result = deadResult(
        'Expired/closed job posting indicator found in HTML (heading closure stem)',
        status,
      );
      await saveToCache(cache, cacheKey, result);
      return result;
    }

    const isAdzunaUrl = url.includes('adzuna.');
    const isSearchFallback =
      AGGREGATOR_FALLBACK_PAGE_REGEX.test(structuralHeadings) ||
      (isAdzunaUrl && (/adzuna\s+jobs\s+search/i.test(rawHtml) || finalUrl.includes('/search')));

    if (isSearchFallback) {
      const result = deadResult(
        'Aggregator search fallback page detected (job posting is closed/expired)',
        status,
      );
      await saveToCache(cache, cacheKey, result);
      return result;
    }

    if (EXPIRED_JOB_REGEX.test(text) || (text.length < 5000 && CLOSURE_STEM_REGEX.test(text))) {
      const result = deadResult('Expired/closed job posting indicator found in HTML', status);
      await saveToCache(cache, cacheKey, result);
      return result;
    }

    if (STALE_POSTING_REGEX.test(text)) {
      const result = deadResult('Stale job age indicator found in HTML', status);
      await saveToCache(cache, cacheKey, result);
      return result;
    }

    const result: JobLivenessResult = {
      isAlive: true,
      status: 'ALIVE',
      statusCode: status,
    };
    await saveToCache(cache, cacheKey, result);
    return result;
  } catch (err: unknown) {
    if (err instanceof UnsafeUrlError) {
      return blockedResult(`Unsafe destination blocked: ${err.message}`);
    }

    const message = err instanceof Error ? err.message : String(err);
    logger.debug(`[JobLinkVerifier] Probe error for ${url}: ${message}`);

    if (
      (url.includes('adzuna.') || url.includes('tanqeeb.')) &&
      (message.includes('timeout') ||
        message.includes('Timeout') ||
        message.includes('ECONNREFUSED') ||
        message.includes('UND_ERR_CONNECT_TIMEOUT'))
    ) {
      const result = deadResult(`Aggregator link unreachable or timed out (${message})`);
      await saveToCache(cache, cacheKey, result);
      return result;
    }

    return unverifiedResult(`Probe exception: ${message} (inconclusive, keeping job)`);
  }
}

async function saveToCache(
  cache: Cache | null | undefined,
  cacheKey: string,
  result: JobLivenessResult,
): Promise<void> {
  if (!cache) return;
  try {
    await cache.set(cacheKey, result, CACHE_TTL.LINK_LIVENESS);
  } catch (err: unknown) {
    logger.debug(
      `[JobLinkVerifier] Cache write failed for ${cacheKey}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

/**
 * Filters a list of jobs with bounded concurrency (default batch size 5).
 * Drops jobs whose application/posting URL is verified to be dead, expired, or blocked.
 */
export async function filterLiveJobs<
  T extends { url: string; applicationUrl?: string | null; title?: string },
>(jobs: T[], cache?: Cache | null, batchSize: number = 5): Promise<T[]> {
  if (!Array.isArray(jobs) || jobs.length === 0) {
    return [];
  }

  const liveJobs: T[] = [];

  for (let i = 0; i < jobs.length; i += batchSize) {
    const batch = jobs.slice(i, i + batchSize);
    const verifications = await Promise.all(
      batch.map(async (job) => {
        const targetUrl = job.applicationUrl || job.url;
        const liveness = await verifyJobLinkLiveness(targetUrl, cache);
        return { job, liveness };
      }),
    );

    for (const { job, liveness } of verifications) {
      if (liveness.isAlive) {
        liveJobs.push(job);
      } else {
        logger.info(
          `[JobLinkVerifier] Dropping dead/expired job: "${job.title || job.url}" (${liveness.reason})`,
        );
      }
    }
  }

  return liveJobs;
}

export type PersistedJobLinkStatus = 'LIVE' | 'DEAD' | 'UNVERIFIED';

export interface JobLinkSweepCandidate {
  id: string;
  title?: string;
  url: string;
  applicationUrl?: string | null;
  linkCheckedAt?: Date | null;
}

export interface JobLinkSweepVerdict {
  jobId: string;
  url: string;
  linkStatus: PersistedJobLinkStatus;
  checkedAt: Date;
  statusCode?: number;
  reason?: string;
  backoffRecommended: boolean;
}

export interface BatchVerifyLinksOptions {
  limit?: number;
  concurrency?: number;
  backoffMs?: number;
  cache?: Cache | ICache | null;
}

const DEFAULT_SWEEP_BATCH_CONCURRENCY = 5;
const DEFAULT_SWEEP_BACKOFF_MS = 250;

function extractHostname(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function mapLivenessToSweepVerdict(
  job: Pick<JobLinkSweepCandidate, 'id' | 'url' | 'applicationUrl'>,
  liveness: JobLivenessResult,
  checkedAt: Date = new Date(),
): JobLinkSweepVerdict {
  const targetUrl = (job.applicationUrl || job.url || '').trim();
  const isRateOrBotBlocked = liveness.statusCode === 403 || liveness.statusCode === 429;

  let linkStatus: PersistedJobLinkStatus;
  if (liveness.status === 'DEAD') {
    linkStatus = 'DEAD';
  } else if (liveness.status === 'ALIVE' || (liveness.isAlive && !liveness.inconclusive)) {
    linkStatus = 'LIVE';
  } else {
    linkStatus = 'UNVERIFIED';
  }

  return {
    jobId: job.id,
    url: targetUrl,
    linkStatus,
    checkedAt,
    ...(liveness.statusCode !== undefined ? { statusCode: liveness.statusCode } : {}),
    ...(liveness.reason ? { reason: liveness.reason } : {}),
    backoffRecommended: isRateOrBotBlocked,
  };
}

/**
 * Verifies a bounded batch of stored jobs by reusing `verifyJobLinkLiveness`,
 * mapping each outcome to LIVE / DEAD / UNVERIFIED and applying host backoff on 403/429.
 */
export async function verifyBatchLinks(
  jobs: readonly JobLinkSweepCandidate[],
  options: BatchVerifyLinksOptions = {},
): Promise<JobLinkSweepVerdict[]> {
  if (!Array.isArray(jobs) || jobs.length === 0) {
    return [];
  }

  const limit = options.limit !== undefined ? Math.max(0, Math.floor(options.limit)) : jobs.length;
  const boundedJobs = jobs.slice(0, limit);
  if (boundedJobs.length === 0) {
    return [];
  }

  const concurrency = Math.max(1, options.concurrency ?? DEFAULT_SWEEP_BATCH_CONCURRENCY);
  const backoffMs = Math.max(0, options.backoffMs ?? DEFAULT_SWEEP_BACKOFF_MS);
  const throttledHosts = new Set<string>();
  const verdicts: JobLinkSweepVerdict[] = [];

  for (let i = 0; i < boundedJobs.length; i += concurrency) {
    const chunk = boundedJobs.slice(i, i + concurrency);
    const chunkResults = await Promise.all(
      chunk.map(async (job) => {
        const targetUrl = (job.applicationUrl || job.url || '').trim();
        const hostname = extractHostname(targetUrl);
        if (hostname && throttledHosts.has(hostname) && backoffMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, backoffMs));
        }

        const liveness = await verifyJobLinkLiveness(targetUrl, options.cache);
        const verdict = mapLivenessToSweepVerdict(job, liveness);
        if (hostname && verdict.backoffRecommended) {
          throttledHosts.add(hostname);
        }
        return verdict;
      }),
    );

    verdicts.push(...chunkResults);
  }

  return verdicts;
}

export interface IJobLinkVerifier {
  filterLiveJobs<T extends { url: string; applicationUrl?: string | null; title?: string }>(
    jobs: T[],
    cache?: Cache | ICache | null,
    batchSize?: number,
  ): Promise<T[]>;
  verifyJobLinkLiveness(url: string, cache?: Cache | ICache | null): Promise<JobLivenessResult>;
  verifyBatchLinks?(
    jobs: readonly JobLinkSweepCandidate[],
    options?: BatchVerifyLinksOptions,
  ): Promise<JobLinkSweepVerdict[]>;
}

export class JobLinkVerifier implements IJobLinkVerifier {
  public filterLiveJobs<T extends { url: string; applicationUrl?: string | null; title?: string }>(
    jobs: T[],
    cache?: Cache | ICache | null,
    batchSize?: number,
  ): Promise<T[]> {
    return filterLiveJobs(jobs, cache, batchSize);
  }

  public verifyJobLinkLiveness(
    url: string,
    cache?: Cache | ICache | null,
  ): Promise<JobLivenessResult> {
    return verifyJobLinkLiveness(url, cache);
  }

  public verifyBatchLinks(
    jobs: readonly JobLinkSweepCandidate[],
    options?: BatchVerifyLinksOptions,
  ): Promise<JobLinkSweepVerdict[]> {
    return verifyBatchLinks(jobs, options);
  }
}

export const jobLinkVerifier: IJobLinkVerifier = new JobLinkVerifier();

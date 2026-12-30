import type { JobAnalysisStatus } from '../../../shared/types/domain.types.js';
import type { Job } from '../job.types.js';

export const SNIPPET_MIN_DESCRIPTION_LENGTH = 650;
export const DEFAULT_MIN_DESCRIPTION_LENGTH = 350;

export const ALWAYS_FULL_API_SOURCES = new Set<string>([
  'greenhouse',
  'lever',
  'ashby',
  'remotive',
  'arbeitnow',
  'we_work_remotely',
  'mostaql',
  'mostaqel',
  'himalayas',
  'jobicy',
  'remote_ok',
  'remoteok',
  'real_work_from_anywhere',
  'recruitee',
  'neptune_careers',
]);

export const HYBRID_API_OR_FALLBACK_SOURCES = new Set<string>(['wuzzuf', 'linkedin']);

export const SNIPPET_FALLBACK_SOURCES = new Set<string>([
  'bayt',
  'forasna',
  'jooble',
  'adzuna',
  'googleboolean',
  'google_alerts',
  'tanqeeb',
  'gulftalent',
  'naukrigulf',
  'narigulf',
  'akhtaboot',
  'for9a',
  'baeed',
  'jobmatch_palestine',
  'jobmatchpalestine',
  'firecrawllinkedin',
  'four_day_week',
  '4dayweek',
  'working_nomads',
  'daily_remote',
  'jobgether',
  'bright_gaza',
  'ggateway',
  'tabby',
  'yabnee',
  'workable',
  'teamtailor',
  'breezy_hr',
  'smart_recruiters',
  'only_frontend_jobs',
  'remotely_scaled',
  'coding_job_board',
  'jobspresso',
  'remote_only',
  'deel_careers',
  'dynamite_jobs',
  'opentrain_ai',
  'career_spotlight',
  'mawahebna',
  'build_saudi',
]);

const TRAILING_ELLIPSIS_RE = /(?:\.\.\.|…)\s*$/;
const SYNTHETIC_AT_IN_RE = /^[^\r\n.]{2,160}\s+at\s+[^\r\n.]{2,120}\s+in\s+[^\r\n.]{2,120}$/i;
const SYNTHETIC_BAEED_RE = /\s-\sوظيفة عن بعد عبر منصة بعيد$/;

export interface EnrichmentTriggerInput {
  source?: string | null;
  description?: string | null;
  title?: string;
  company?: string;
  location?: string;
  url?: string | null;
  applicationUrl?: string | null;
}

export function normalizeSourceKey(source?: string | null): string {
  return (source || '').trim().toLowerCase();
}

export function isFullApiSource(source?: string | null): boolean {
  const key = normalizeSourceKey(source);
  return ALWAYS_FULL_API_SOURCES.has(key) || HYBRID_API_OR_FALLBACK_SOURCES.has(key);
}

export function isSnippetSource(source?: string | null): boolean {
  return SNIPPET_FALLBACK_SOURCES.has(normalizeSourceKey(source));
}

export function hasTrailingEllipsis(description: string): boolean {
  return TRAILING_ELLIPSIS_RE.test(description.trim());
}

export function isSyntheticFallbackDescription(
  description: string,
  job?: Pick<EnrichmentTriggerInput, 'title' | 'company' | 'location'>,
): boolean {
  const trimmed = description.trim();
  if (!trimmed) {
    return true;
  }

  if (job?.title && trimmed.toLowerCase() === job.title.trim().toLowerCase()) {
    return true;
  }

  if (SYNTHETIC_AT_IN_RE.test(trimmed) || SYNTHETIC_BAEED_RE.test(trimmed)) {
    return true;
  }

  if (job?.title && job?.company) {
    const syntheticAt = `${job.title.trim()} at ${job.company.trim()}`.toLowerCase();
    if (trimmed.toLowerCase() === syntheticAt) {
      return true;
    }
  }

  if (job?.title && job?.location) {
    const syntheticIn = `${job.title.trim()} in ${job.location.trim()}`.toLowerCase();
    if (trimmed.toLowerCase() === syntheticIn) {
      return true;
    }
  }

  return false;
}

export function hasValidEnrichmentUrl(
  job: Pick<EnrichmentTriggerInput, 'url' | 'applicationUrl'>,
): boolean {
  const targetUrl = (job.applicationUrl || job.url || '').trim();
  return /^https?:\/\//i.test(targetUrl);
}

/**
 * Determines whether a job needs background description enrichment based on its source,
 * description length, truncation ellipsis, or synthetic fallback pattern.
 */
export function shouldEnrichJob(job: EnrichmentTriggerInput | Partial<Job>): boolean {
  const sourceKey = normalizeSourceKey(job.source);
  const desc = (job.description || '').trim();

  if (ALWAYS_FULL_API_SOURCES.has(sourceKey)) {
    return false;
  }

  if (HYBRID_API_OR_FALLBACK_SOURCES.has(sourceKey)) {
    return (
      desc.length === 0 ||
      hasTrailingEllipsis(desc) ||
      isSyntheticFallbackDescription(desc, {
        title: job.title,
        company: job.company,
        location: job.location,
      })
    );
  }

  const minLength = SNIPPET_FALLBACK_SOURCES.has(sourceKey)
    ? SNIPPET_MIN_DESCRIPTION_LENGTH
    : DEFAULT_MIN_DESCRIPTION_LENGTH;

  return (
    desc.length < minLength ||
    hasTrailingEllipsis(desc) ||
    isSyntheticFallbackDescription(desc, {
      title: job.title,
      company: job.company,
      location: job.location,
    })
  );
}

/**
 * Resolves the initial JobAnalysisStatus during harvest/ingestion.
 * Full-API sources default to READY; snippet/fallback jobs with a fetchable HTTP URL default to PENDING.
 */
export function resolveInitialAnalysisStatus(
  job: EnrichmentTriggerInput | Partial<Job>,
): JobAnalysisStatus {
  if (!shouldEnrichJob(job)) {
    return 'READY';
  }
  return hasValidEnrichmentUrl(job) ? 'PENDING' : 'READY';
}

export const ANALYSIS_ERROR_CODES = {
  RETRYABLE_TIMEOUT: 'RETRYABLE_TIMEOUT',
  TERMINAL_FORBIDDEN: 'TERMINAL_FORBIDDEN',
  TERMINAL_NOT_FOUND: 'TERMINAL_NOT_FOUND',
  TERMINAL_UNKNOWN: 'TERMINAL_UNKNOWN',
} as const;

export type AnalysisErrorCode = (typeof ANALYSIS_ERROR_CODES)[keyof typeof ANALYSIS_ERROR_CODES];

export const RETRYABLE_ANALYSIS_ERROR_CODES: readonly AnalysisErrorCode[] = [
  ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT,
];

export interface ClassifyEnrichmentErrorInput {
  message?: string | null;
  statusCode?: number | null;
}

/**
 * Pure classifier mapping enrichment fetch/parse errors or HTTP status codes
 * into a bounded set of retryable vs terminal reason codes.
 */
export function classifyEnrichmentError(
  input: string | number | ClassifyEnrichmentErrorInput | unknown,
): AnalysisErrorCode {
  let rawMessage = '';
  let statusCode: number | null = null;

  if (typeof input === 'string') {
    rawMessage = input;
  } else if (typeof input === 'number' && Number.isFinite(input)) {
    statusCode = input;
  } else if (input instanceof Error) {
    rawMessage = `${input.name} ${input.message}`;
    const maybeErr = input as { status?: unknown; statusCode?: unknown };
    if (typeof maybeErr.statusCode === 'number') statusCode = maybeErr.statusCode;
    else if (typeof maybeErr.status === 'number') statusCode = maybeErr.status;
  } else if (input && typeof input === 'object') {
    const obj = input as ClassifyEnrichmentErrorInput & { status?: unknown; name?: unknown };
    const namePart = typeof obj.name === 'string' ? obj.name : '';
    const msgPart = typeof obj.message === 'string' ? obj.message : '';
    rawMessage = `${namePart} ${msgPart}`.trim();
    if (typeof obj.statusCode === 'number') statusCode = obj.statusCode;
    else if (typeof obj.status === 'number') statusCode = obj.status;
  } else if (input !== undefined && input !== null) {
    rawMessage = String(input);
  }

  const trimmed = rawMessage.trim();
  const upper = trimmed.toUpperCase();
  if (upper === ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT)
    return ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT;
  if (upper === ANALYSIS_ERROR_CODES.TERMINAL_FORBIDDEN) {
    return ANALYSIS_ERROR_CODES.TERMINAL_FORBIDDEN;
  }
  if (upper === ANALYSIS_ERROR_CODES.TERMINAL_NOT_FOUND) {
    return ANALYSIS_ERROR_CODES.TERMINAL_NOT_FOUND;
  }
  if (upper === ANALYSIS_ERROR_CODES.TERMINAL_UNKNOWN) return ANALYSIS_ERROR_CODES.TERMINAL_UNKNOWN;

  if (
    statusCode === 404 ||
    /\bHTTP\s*404\b/i.test(trimmed) ||
    /\bstatus\s*(?:code\s*)?[:=]?\s*404\b/i.test(trimmed)
  ) {
    return ANALYSIS_ERROR_CODES.TERMINAL_NOT_FOUND;
  }

  if (
    statusCode === 403 ||
    /\bHTTP\s*403\b/i.test(trimmed) ||
    /\bstatus\s*(?:code\s*)?[:=]?\s*403\b/i.test(trimmed) ||
    /\bforbidden\b/i.test(trimmed)
  ) {
    return ANALYSIS_ERROR_CODES.TERMINAL_FORBIDDEN;
  }

  if (
    statusCode === 408 ||
    statusCode === 429 ||
    statusCode === 502 ||
    statusCode === 503 ||
    statusCode === 504 ||
    /\bHTTP\s*(?:408|429|502|503|504)\b/i.test(trimmed) ||
    /\b(?:aborted|aborterror|timeout|timeouterror|timed\s*out|etimedout|econnreset|econnaborted)\b/i.test(
      trimmed,
    )
  ) {
    return ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT;
  }

  return ANALYSIS_ERROR_CODES.TERMINAL_UNKNOWN;
}

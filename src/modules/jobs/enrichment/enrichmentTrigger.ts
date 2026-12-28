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

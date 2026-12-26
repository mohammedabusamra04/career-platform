import type { Job, JobSearchQuery, JobSourceType } from '../../job.types.js';
import { ExperienceLevel, WorkType } from '../../../../shared/types/job.js';
import type { RemoteScope } from '../../../../shared/types/domain.types.js';
import {
  decodeHtmlEntities,
  sanitizeSingleLine,
  stripHtml,
} from '../../sanitization/htmlSanitizer.js';
import { sanitizeCompanyName } from '../../sanitization/companySanitizer.js';
import { cleanUrl, isPaywalledOrMiddlemanUrl } from '../../sanitization/urlSanitizer.js';
import {
  UNAMBIGUOUS_NON_TECH_RULES,
  findMatchingExclusionRule,
} from '../../classifier/negativeExclusion.matcher.js';

export const REMOTE_HINT_RE = /\b(?:remote|telecommute|work from home|wfh|anywhere)\b|عن\s*بعد/i;
const HYBRID_HINT_RE = /\bhybrid\b|\bdays?\s+(?:a\s+week\s+|per\s+week\s+)?in[- ]?office\b/i;
const ONSITE_HINT_RE = /\bon[- ]?site\b|\bin[- ]?office\b|\bin[- ]?person\b/i;

export interface ScrapedJobFields {
  title: string;
  company: string;
  source: JobSourceType;
  url: string;
  applicationUrl?: string;
  location?: string;
  country?: string;
  remote?: boolean;
  remoteScope?: RemoteScope;
  workType?: WorkType;
  description?: string;
  skills?: string[];
  publishedAt?: Date | null;
  now?: Date;
}

/**
 * Checks whether a query explicitly requests student/internship listings.
 */
export function isInternshipQuery(query?: JobSearchQuery): boolean {
  const level = String(query?.experienceLevel || '')
    .trim()
    .toUpperCase();
  const workType = String(query?.workType || '')
    .trim()
    .toUpperCase();
  return level === 'INTERN' || workType === 'INTERNSHIP';
}

export { isPaywalledOrMiddlemanUrl };

/**
 * Resolves relative URLs safely against a source base origin.
 */
export function resolveAbsoluteUrl(rawUrl: string | undefined, baseUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  return `${normalizedBase}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

/**
 * Builds a sanitized, normalized Job record without injecting synthetic seniority or country guesses.
 */
export function buildNormalizedScrapedJob(fields: ScrapedJobFields): Job {
  const now = fields.now ?? new Date();
  const publishedAt = fields.publishedAt ?? now;
  const title = sanitizeSingleLine(fields.title);
  const company = sanitizeCompanyName(fields.company);
  const location = sanitizeSingleLine(fields.location);
  const rawDesc = fields.description || '';
  const decodedDesc = rawDesc.includes('&lt;') ? decodeHtmlEntities(rawDesc) : rawDesc;
  const description = stripHtml(decodedDesc) || `${title} at ${company}`;
  const rawUrl = fields.url.trim();
  const rawApplyUrl = (fields.applicationUrl || rawUrl).trim();
  const url = cleanUrl(rawUrl) || rawUrl;
  const applicationUrl = cleanUrl(rawApplyUrl) || rawApplyUrl;
  const searchable = `${title} ${location} ${description}`;
  const isRemote = fields.remote ?? REMOTE_HINT_RE.test(searchable);
  const resolvedWorkType =
    fields.workType ??
    (ONSITE_HINT_RE.test(searchable) && !REMOTE_HINT_RE.test(searchable)
      ? WorkType.ON_SITE
      : HYBRID_HINT_RE.test(searchable)
        ? WorkType.HYBRID
        : isRemote
          ? WorkType.REMOTE
          : WorkType.ON_SITE);

  return {
    title,
    company,
    source: fields.source,
    applicationUrl,
    url,
    location,
    country: fields.country,
    remote: fields.remote ?? resolvedWorkType === WorkType.REMOTE,
    ...(fields.remoteScope ? { remoteScope: fields.remoteScope } : {}),
    workType: resolvedWorkType,
    experienceLevel: ExperienceLevel.UNKNOWN,
    description,
    skills: Array.isArray(fields.skills) ? fields.skills : [],
    publicationDate: publishedAt,
    publishedAt,
    scrapedAt: now,
  };
}

/**
 * Formats a hyphen/underscore slug or board token into a clean company display name.
 */
export function formatSlugDisplayName(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Checks whether an ATS/API listing matches a supplied search query.
 */
export function matchesSearchQuery(searchableText: string, query?: JobSearchQuery): boolean {
  const terms = [query?.jobTitle, ...(query?.skills || [])]
    .map((term) => (term || '').trim().toLowerCase())
    .filter((term) => term.length > 0);

  if (terms.length === 0) {
    return true;
  }

  const haystack = searchableText.toLowerCase();
  return terms.some((term) => {
    if (haystack.includes(term)) {
      return true;
    }
    const tokens = term.split(/\s+/).filter((t) => t.length >= 3);
    return tokens.length > 0 && tokens.every((token) => haystack.includes(token));
  });
}

/**
 * Merges primary and supplemental job lists while deduplicating by URL.
 */
export function mergeUniqueJobsByUrl(primary: Job[], supplemental: Job[]): Job[] {
  const seen = new Set<string>(primary.map((j) => j.url || j.applicationUrl));
  const merged = [...primary];
  for (const job of supplemental) {
    const key = job.url || job.applicationUrl;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(job);
  }
  return merged;
}

export const DEFAULT_SOURCE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const INVALID_SCRAPED_TITLE_RE =
  /^(?:apply(?:\s+on\s+site)?(?:\s*apply)?|apply\s+now|view\s+job|view\s+details|read\s+more|learn\s+more|details|see\s+more|more\s+info|submit)$/i;

const CLOSED_OR_EXPIRED_RE =
  /\b(?:closed(?:\s+(?:on|at|\d{1,2}\b|[a-z]{3,9}\s+\d{1,2}))?|filled|expired|no\s+longer\s+accepting(?:\s+applications)?|position\s+filled|applications?\s+closed)\b|(?:مغلق[ة]?|مكتمل[ة]?|منتهي[ة]?|انتهى\s+التقديم)/i;

const CONCATENATED_CLOSED_RE = /(?<=[a-z])Closed\b/;

const NON_TECH_CATEGORY_ONLY_RE =
  /\b(?:finance|financial|procurement|logistics|shipping|customer\s+support|operations|admin(?:istrative|istration)?|executive\s+assistant)\b/i;

const NON_IC_PRODUCT_OR_PROJECT_RE =
  /\b(?:product\s+(?:manager|owner|lead)|project\s+manager|scrum\s+master)\b/i;

const TECH_CATEGORY_RE =
  /\b(?:engineering|engineer|software|developer|development|back[- ]?end|front[- ]?end|full[- ]?stack|mobile|devops|sre|cloud|platform|data|ai|ml|machine\s+learning|security|cybersecurity|secops|infra|qa|quality\s+assurance|testing|ui|ux|design|designer|it|tech|technology|analytics)\b|(?:مطور|مبرمج|مهندس|برمجة|تطبيقات|تطوير|تقنية|بيانات|ذكاء\s*اصطناعي|أمن\s*سيبراني|اختبار|جودة|تصميم|واجهات|سحابة|شبكات|محلل\s*نظم)/i;

/**
 * Detects closed or expired listing markers in English or Arabic card text/titles.
 */
export function isClosedOrExpiredListing(text: string): boolean {
  const normalized = sanitizeSingleLine(text).trim();
  if (!normalized) return false;
  return CLOSED_OR_EXPIRED_RE.test(normalized) || CONCATENATED_CLOSED_RE.test(normalized);
}

/**
 * Rejects scraped CTA/button labels (e.g. "Apply on siteApply"), closed listings, and overly short noise titles.
 */
export function isInvalidScrapedTitle(title: string): boolean {
  const normalized = sanitizeSingleLine(title).trim();
  if (normalized.length < 3) return true;
  if (isClosedOrExpiredListing(normalized)) return true;
  return INVALID_SCRAPED_TITLE_RE.test(normalized);
}

/**
 * Structured allowlist/denylist check for API/ATS category, department, or tag fields.
 * Returns true when no category metadata is supplied (handled downstream by the specialization gate).
 */
export function isAllowedTechCategory(values: string[]): boolean {
  const cleaned = values.map((v) => sanitizeSingleLine(v).trim()).filter(Boolean);
  if (cleaned.length === 0) return true;

  const joined = cleaned.join(' ');
  if (
    findMatchingExclusionRule(joined, UNAMBIGUOUS_NON_TECH_RULES) ||
    NON_IC_PRODUCT_OR_PROJECT_RE.test(joined)
  ) {
    return false;
  }

  const techCheckText = joined.replace(/\bbusiness\s+development\b/gi, ' ');
  if (NON_TECH_CATEGORY_ONLY_RE.test(joined) && !TECH_CATEGORY_RE.test(techCheckText)) {
    return false;
  }
  return TECH_CATEGORY_RE.test(techCheckText);
}

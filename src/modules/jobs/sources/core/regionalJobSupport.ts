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
export const REMOTE_NEGATION_RE =
  /\b(?:not\s+(?:a\s+|fully\s+)?remote|no\s+remote|non[- ]?remote|not\s+(?:available|eligible|open)\s+(?:for\s+|to\s+)?remote|remote\s+(?:interview|hiring|onboarding|recruitment|screening|assessment)s?)\b|غير\s+متاح\s+عن\s*بعد|ليس\s+عن\s*بعد|لا\s+يدعم\s+العمل\s+عن\s*بعد/gi;
export const HYBRID_HINT_RE =
  /\bhybrid\b|\bdays?\s+(?:a\s+week\s+|per\s+week\s+)?in[- ]?office\b|هجين/i;
export const ONSITE_HINT_RE =
  /\bon[- ]?site\b|\bin[- ]?office\b|\bin[- ]?person\b|حضوري|في\s*المقر/i;

/**
 * Resolves `WorkType` (`REMOTE`, `HYBRID`, or `ON_SITE`) from structured ATS/API hints and text cues.
 */
export function resolveWorkMode(
  text: string,
  hints?: { remote?: boolean; hybrid?: boolean; onSite?: boolean; workplace?: string },
): WorkType {
  const normWorkplace = (hints?.workplace || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  if (hints?.hybrid || normWorkplace === 'hybrid') return WorkType.HYBRID;
  if (hints?.remote || normWorkplace === 'remote' || normWorkplace === 'telecommute') {
    return WorkType.REMOTE;
  }
  if (hints?.onSite || normWorkplace === 'onsite' || normWorkplace === 'inoffice') {
    return WorkType.ON_SITE;
  }
  const sanitizedText = text.replace(REMOTE_NEGATION_RE, ' ');
  if (HYBRID_HINT_RE.test(text)) return WorkType.HYBRID;
  if (ONSITE_HINT_RE.test(text) && !REMOTE_HINT_RE.test(sanitizedText)) return WorkType.ON_SITE;
  if (REMOTE_HINT_RE.test(sanitizedText)) return WorkType.REMOTE;
  return WorkType.ON_SITE;
}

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
  const resolvedWorkType =
    fields.workType ??
    resolveWorkMode(searchable, {
      remote: fields.remote,
    });
  const isRemote = fields.remote ?? resolvedWorkType === WorkType.REMOTE;

  return {
    title,
    company,
    source: fields.source,
    applicationUrl,
    url,
    location,
    country: fields.country,
    remote: isRemote,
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

const NON_SOFTWARE_ENGINEERING_RE =
  /\b(?:bridge|traffic\s+control|civil|structural|mechanical|electrical|architectural|interior|landscape|hvac|piping|geotechnical|petroleum|mining|chemical)\s+engineer(?:ing)?\b|\barchitectural\b/i;

const NON_TECH_BUILDING_ARCHITECT_RE =
  /^(?!.*\b(?:software|cloud|solutions|system|systems|data|security|cybersecurity|enterprise|network|infrastructure|platform|backend|frontend|full[- ]?stack|devops|ml|ai\s+systems|it)\b).*\barchitect\b/i;

const NON_IC_PRODUCT_OR_PROJECT_RE =
  /\b(?:product\s+(?:manager|owner|lead)|project\s+manager|scrum\s+master)\b/i;

const TECH_CATEGORY_RE =
  /\b(?:engineering|engineer|software|developer|programmer|development|back[- ]?end|front[- ]?end|full[- ]?stack|mobile|ios|android|flutter|devops|sre|sysadmin|cloud|platform|data(?:\s+scien(?:ce|tist)|\s+analy(?:st|tics))?|dba|database|ai|ml|mlops|machine\s+learning|deep\s+learning|security|cybersecurity|secops|infosec|appsec|pentest|infra|qa|sdet|quality\s+assurance|testing|ui|ux|design|designer|it|tech|technology|analytics)\b|(?:مطور|مبرمج|مهندس|برمجة|تطبيقات|تطوير|تقنية|بيانات|علم\s*البيانات|تحليل\s*البيانات|ذكاء\s*اصطناعي|أمن\s*سيبراني|اختبار|جودة|تصميم|واجهات|تجربة\s*المستخدم|سحابة|شبكات|محلل\s*نظم)/i;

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
 * Rejects unambiguous non-technical titles (Finance, HR, Sales, Marketing, Legal, Operations,
 * Product/Project Manager, C-suite) without requiring a positive keyword match on pre-searched feeds.
 */
export function isExcludedNonTechTitle(title: string): boolean {
  const cleaned = sanitizeSingleLine(title).trim();
  if (!cleaned) return true;
  if (
    findMatchingExclusionRule(cleaned, UNAMBIGUOUS_NON_TECH_RULES) ||
    NON_IC_PRODUCT_OR_PROJECT_RE.test(cleaned) ||
    NON_SOFTWARE_ENGINEERING_RE.test(cleaned) ||
    NON_TECH_BUILDING_ARCHITECT_RE.test(cleaned)
  ) {
    return true;
  }
  const techCheckText = cleaned.replace(/\bbusiness\s+development\b/gi, ' ');
  return NON_TECH_CATEGORY_ONLY_RE.test(cleaned) && !TECH_CATEGORY_RE.test(techCheckText);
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
    NON_IC_PRODUCT_OR_PROJECT_RE.test(joined) ||
    NON_SOFTWARE_ENGINEERING_RE.test(joined) ||
    NON_TECH_BUILDING_ARCHITECT_RE.test(joined)
  ) {
    return false;
  }

  const techCheckText = joined.replace(/\bbusiness\s+development\b/gi, ' ');
  if (NON_TECH_CATEGORY_ONLY_RE.test(joined) && !TECH_CATEGORY_RE.test(techCheckText)) {
    return false;
  }
  return TECH_CATEGORY_RE.test(techCheckText);
}

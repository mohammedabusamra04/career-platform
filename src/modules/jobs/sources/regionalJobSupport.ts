import type { Job, JobSearchQuery, JobSourceType } from '../job.types.js';
import { ExperienceLevel, WorkType } from '../../../shared/types/job.js';
import type { RemoteScope } from '../../../shared/types/domain.types.js';
import {
  decodeHtmlEntities,
  sanitizeSingleLine,
  stripHtml,
} from '../sanitization/htmlSanitizer.js';
import { cleanUrl } from '../sanitization/urlSanitizer.js';

const INTERNSHIP_EN_RE = /\b(?:intern|internship|trainee|apprentice|co-op|coop)\b/i;
const INTERNSHIP_AR_TOKENS = [
  'تدريب تعاوني',
  'تدريب عملي',
  'تدريب صيفي',
  'فرصة تدريب',
  'متدرب',
] as const;
const INTERNSHIP_URL_RE = /\/internships?(?:\/|$|\?)/i;
export const REMOTE_HINT_RE = /\b(?:remote|telecommute|work from home|wfh|anywhere)\b|عن\s*بعد/i;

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
 * Keeps the Internship feature deferred to a later phase by rejecting
 * internship/trainee postings and internship-only paths.
 */
export function isDeferredInternship(
  title: string,
  extraText: string = '',
  url: string = '',
): boolean {
  if (url && INTERNSHIP_URL_RE.test(url)) {
    return true;
  }
  const combined = `${title} ${extraText}`.replace(/\s+/g, ' ');
  if (INTERNSHIP_EN_RE.test(combined)) {
    return true;
  }
  return INTERNSHIP_AR_TOKENS.some((token) => combined.includes(token));
}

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
  const company = sanitizeSingleLine(fields.company);
  const location = sanitizeSingleLine(fields.location);
  const rawDesc = fields.description || '';
  const decodedDesc = rawDesc.includes('&lt;') ? decodeHtmlEntities(rawDesc) : rawDesc;
  const description = stripHtml(decodedDesc) || `${title} at ${company}`;
  const rawUrl = fields.url.trim();
  const rawApplyUrl = (fields.applicationUrl || rawUrl).trim();
  const url = cleanUrl(rawUrl) || rawUrl;
  const applicationUrl = cleanUrl(rawApplyUrl) || rawApplyUrl;
  const isRemote = fields.remote ?? REMOTE_HINT_RE.test(`${title} ${location} ${description}`);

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
    workType: fields.workType ?? (isRemote ? WorkType.REMOTE : WorkType.ON_SITE),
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

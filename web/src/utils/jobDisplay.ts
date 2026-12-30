import { getUiCopy, type UiLang } from '../i18n/copy.js';
import type { PublicJobDateSource } from '../types/publicApi.js';

const NOISY_SKILL_TAGS = new Set([
  'all',
  'n/a',
  'na',
  'none',
  'null',
  'undefined',
  'unknown',
  'other',
  'any',
  '-',
]);

function normalizeWhitespaceLower(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Formats an ISO timestamp into natural Arabic or concise English relative time.
 */
export function formatRelativeDate(iso: string, lang: UiLang, nowMs: number = Date.now()): string {
  const timestamp = new Date(iso).getTime();
  const diffMs = Number.isFinite(timestamp) ? Math.max(0, nowMs - timestamp) : 0;
  const diffHours = Math.max(1, Math.floor(diffMs / 3_600_000));

  if (diffHours < 24) {
    if (lang === 'en') {
      return `${diffHours}h ago`;
    }
    if (diffHours === 1) return 'منذ ساعة';
    if (diffHours === 2) return 'منذ ساعتين';
    if (diffHours <= 10) return `منذ ${diffHours} ساعات`;
    return `منذ ${diffHours} ساعة`;
  }

  const days = Math.floor(diffHours / 24);
  if (lang === 'en') {
    return `${days}d ago`;
  }
  if (days === 1) return 'منذ يوم';
  if (days === 2) return 'منذ يومين';
  if (days <= 10) return `منذ ${days} أيام`;
  return `منذ ${days} يوم`;
}

const UNSPECIFIED_LOCATION_PATTERN =
  /^(?:not\s+specified|unspecified|unknown|n\/?a|none|-|غير\s+محدد)$/i;

/**
 * Formats a job location with localized fallback when missing or set to a placeholder string.
 */
export function formatJobLocation(
  location: string | null | undefined,
  country: string | null | undefined,
  lang: UiLang,
): string {
  const fallback = lang === 'ar' ? 'غير محدد' : 'Not specified';
  const cleanLocation = location?.trim() ?? '';
  if (cleanLocation && !UNSPECIFIED_LOCATION_PATTERN.test(cleanLocation)) {
    return cleanLocation;
  }
  const cleanCountry = country?.trim() ?? '';
  if (cleanCountry && !UNSPECIFIED_LOCATION_PATTERN.test(cleanCountry)) {
    return cleanCountry;
  }
  return fallback;
}

/**
 * Formats salary min/max and currency when known, otherwise returns null.
 */
export function formatJobSalary(
  salaryMin: number | null | undefined,
  salaryMax: number | null | undefined,
  currency: string | null | undefined,
): string | null {
  if (salaryMin == null && salaryMax == null) {
    return null;
  }
  const range =
    salaryMin != null && salaryMax != null
      ? `${salaryMin} - ${salaryMax}`
      : String(salaryMin ?? salaryMax);
  const cleanCurrency = currency?.trim() ?? '';
  return cleanCurrency ? `${range} ${cleanCurrency}` : range;
}

/**
 * Returns localized provenance label ("Posted"/"نُشرت" vs "Added"/"أُضيفت") for job dates.
 */
export function formatDateSourceLabel(
  dateSource: PublicJobDateSource | undefined,
  lang: UiLang,
): string {
  const t = getUiCopy(lang);
  return dateSource === 'SCRAPED' ? t.addedLabel : t.postedLabel;
}

/**
 * Formats a job's relative date prefixed with its localized provenance label.
 */
export function formatJobDateLabel(
  iso: string,
  dateSource: PublicJobDateSource | undefined,
  lang: UiLang,
  nowMs: number = Date.now(),
): string {
  return `${formatDateSourceLabel(dateSource, lang)} ${formatRelativeDate(iso, lang, nowMs)}`;
}

/**
 * Removes noisy placeholder tags (e.g. "All"), duplicates, and tags identical to the job title.
 */
export function cleanJobSkills(skills: readonly string[], jobTitle: string): string[] {
  const normalizedTitle = normalizeWhitespaceLower(jobTitle);
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const rawSkill of skills) {
    const trimmed = rawSkill.trim();
    if (!trimmed) {
      continue;
    }

    const norm = normalizeWhitespaceLower(trimmed);
    if (NOISY_SKILL_TAGS.has(norm)) {
      continue;
    }
    if (normalizedTitle && norm === normalizedTitle) {
      continue;
    }
    if (seen.has(norm)) {
      continue;
    }

    seen.add(norm);
    cleaned.push(trimmed);
  }

  return cleaned;
}

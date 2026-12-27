import type { UiLang } from '../i18n/copy.js';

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

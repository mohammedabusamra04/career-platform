import ms from 'ms';

const ARABIC_RELATIVE_DATE_PATTERNS: Array<[RegExp, (match: RegExpExecArray) => number]> = [
  [/^(?:الآن|للتو|حالياً)$/i, () => 0],
  [/^(?:اليوم)$/i, () => 0],
  [/^(?:أمس|بالأمس)$/i, () => -ms('1d')],
  [/منذ\s*(\d+)\s*(?:ثوانٍ|ثواني|ثانية)/i, (m) => -parseInt(m[1]!, 10) * ms('1s')],
  [/منذ\s*دقيقتين/i, () => -ms('2m')],
  [/منذ\s*دقيقة/i, () => -ms('1m')],
  [/منذ\s*(\d+)\s*(?:دقائق|دقيقة)/i, (m) => -parseInt(m[1]!, 10) * ms('1m')],
  [/منذ\s*ساعتين/i, () => -ms('2h')],
  [/منذ\s*ساعة/i, () => -ms('1h')],
  [/منذ\s*(\d+)\s*(?:ساعات|ساعة)/i, (m) => -parseInt(m[1]!, 10) * ms('1h')],
  [/منذ\s*يومين/i, () => -ms('2d')],
  [/منذ\s*يوم(?![ء-ي])/i, () => -ms('1d')],
  [/منذ\s*(\d+)\s*(?:أيام|ايام|يوم)/i, (m) => -parseInt(m[1]!, 10) * ms('1d')],
  [/منذ\s*(?:أسبوعين|اسبوعين)/i, () => -ms('14d')],
  [/منذ\s*(?:أسبوع|اسبوع)(?![ء-ي])/i, () => -ms('7d')],
  [/منذ\s*(\d+)\s*(?:أسابيع|اسابيع|أسبوع|اسبوع)/i, (m) => -parseInt(m[1]!, 10) * ms('7d')],
  [/منذ\s*شهرين/i, () => -ms('60d')],
  [/منذ\s*شهر(?![ء-ي])/i, () => -ms('30d')],
  [/منذ\s*(\d+)\s*(?:أشهر|اشهر|شهور|شهر)/i, (m) => -parseInt(m[1]!, 10) * ms('30d')],
];

const ENGLISH_UNIT_MS: Record<string, number> = {
  second: ms('1s'),
  minute: ms('1m'),
  hour: ms('1h'),
  day: ms('1d'),
  week: ms('7d'),
  month: ms('30d'),
  year: ms('365d'),
};

const ENGLISH_SINGLE_OFFSET: Array<[RegExp, number]> = [
  [/^(?:just now|today)$/i, 0],
  [/^yesterday$/i, -ms('1d')],
  [/^an?\s+hour\s+ago$/i, -ms('1h')],
  [/^a\s+day\s+ago$/i, -ms('1d')],
  [/^a\s+week\s+ago$/i, -ms('7d')],
  [/^a\s+month\s+ago$/i, -ms('30d')],
];

function parseEnglishRelativeDate(text: string, now: Date): Date | null {
  const trimmed = text.trim().toLowerCase();

  for (const [pattern, offset] of ENGLISH_SINGLE_OFFSET) {
    if (pattern.test(trimmed)) {
      return new Date(now.getTime() + offset);
    }
  }

  const agoMatch = /^(\d+)\s*(second|minute|hour|day|week|month|year)s?\s+ago$/i.exec(trimmed);
  if (!agoMatch) {
    return null;
  }

  const amount = parseInt(agoMatch[1]!, 10);
  const unitMs = ENGLISH_UNIT_MS[agoMatch[2]!.toLowerCase()];
  return unitMs ? new Date(now.getTime() - amount * unitMs) : null;
}

/**
 * Parses Date, epoch (s/ms), ISO-8601, RFC-2822, and relative Arabic/English dates.
 * Returns `null` when missing or unparseable instead of fabricating a fallback date.
 */
export function tryParsePublicationDate(
  value: string | number | Date | undefined | null,
  referenceDate: Date = new Date(),
): Date | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (
    typeof value === 'number' ||
    (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim()))
  ) {
    const num = typeof value === 'number' ? value : parseFloat(value.trim());
    if (Number.isNaN(num) || num <= 0) return null;
    const ts = num < 1e11 ? num * 1000 : num;
    const date = new Date(ts);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const str = String(value).trim();

  for (const [pattern, getOffset] of ARABIC_RELATIVE_DATE_PATTERNS) {
    const match = pattern.exec(str);
    if (match) {
      return new Date(referenceDate.getTime() + getOffset(match));
    }
  }

  const englishRelative = parseEnglishRelativeDate(str, referenceDate);
  if (englishRelative) {
    return englishRelative;
  }

  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Parses Date, epoch (s/ms), ISO-8601, RFC-2822, and relative Arabic/English dates.
 * Falls back to `scrapedAt` when missing or unparseable.
 */
export function parsePublicationDate(
  value: string | number | Date | undefined | null,
  scrapedAt: Date = new Date(),
): Date {
  return tryParsePublicationDate(value, scrapedAt) ?? scrapedAt;
}

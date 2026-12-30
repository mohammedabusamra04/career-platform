import { sanitizeSingleLine } from './htmlSanitizer.js';

/**
 * Single authoritative set of known company/source placeholders to treat as non-employers.
 */
export const INVALID_COMPANY_PLACEHOLDERS: ReadonlySet<string> = new Set([
  'goto',
  'company',
  'direct employer',
  'djinni employer',
  'onrender',
  'unknown',
  'n/a',
  'na',
  'none',
  'null',
  'undefined',
  'redirect',
  'apply',
  'employer',
]);

/**
 * Returns true when the given company name is missing or matches a known placeholder label.
 */
export function isPlaceholderCompany(name: string | undefined | null): boolean {
  if (!name) {
    return true;
  }
  const cleaned = sanitizeSingleLine(name).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!cleaned) {
    return true;
  }
  return INVALID_COMPANY_PLACEHOLDERS.has(cleaned);
}

export function isInvalidCompanyPlaceholder(value: string | undefined | null): boolean {
  return isPlaceholderCompany(value);
}

/**
 * Sanitizes company names by stripping HTML/whitespace and replacing known placeholder tokens.
 */
export function sanitizeCompanyName(
  rawCompany: string | undefined | null,
  fallback: string = 'Direct Employer',
): string {
  const cleaned = sanitizeSingleLine(rawCompany);
  if (!cleaned || isPlaceholderCompany(cleaned)) {
    return fallback;
  }
  return cleaned;
}

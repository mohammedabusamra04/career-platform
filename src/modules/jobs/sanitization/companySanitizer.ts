import { sanitizeSingleLine } from './htmlSanitizer.js';

/**
 * External config list of invalid company/source placeholders to reject or replace.
 */
export const INVALID_COMPANY_PLACEHOLDERS: ReadonlySet<string> = new Set([
  'goto',
  'company',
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

export function isInvalidCompanyPlaceholder(value: string | undefined | null): boolean {
  if (!value) {
    return true;
  }
  const cleaned = sanitizeSingleLine(value).trim().toLowerCase();
  if (!cleaned) {
    return true;
  }
  return INVALID_COMPANY_PLACEHOLDERS.has(cleaned);
}

/**
 * Sanitizes company names by stripping HTML/whitespace and replacing known placeholder tokens.
 */
export function sanitizeCompanyName(
  rawCompany: string | undefined | null,
  fallback: string = 'Direct Employer',
): string {
  const cleaned = sanitizeSingleLine(rawCompany);
  if (!cleaned || isInvalidCompanyPlaceholder(cleaned)) {
    return fallback;
  }
  return cleaned;
}

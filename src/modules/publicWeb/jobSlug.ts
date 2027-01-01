const UUID_FULL_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_HEX_RE = /^[0-9a-f]{8}$/i;
const TRAILING_SHORT_HEX_RE = /-([0-9a-f]{8})$/i;
const MAX_SLUG_PREFIX_LENGTH = 64;

/**
 * Extracts the canonical short identifier from a job UUID (first 8 hex characters).
 */
export function toShortJobId(id: string): string {
  const trimmed = id.trim();
  if (UUID_FULL_RE.test(trimmed)) {
    return trimmed.slice(0, 8).toLowerCase();
  }
  return trimmed;
}

/**
 * Generates a deterministic, ASCII-safe slug from a job title plus its short id.
 */
export function buildJobSlug(title: string, id: string): string {
  const shortId = toShortJobId(id);
  const asciiPrefix = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_PREFIX_LENGTH)
    .replace(/-+$/g, '');

  const prefix = asciiPrefix || 'job';
  return `${prefix}-${shortId}`;
}

/**
 * Returns the relative canonical path for a job detail page.
 */
export function buildJobPath(title: string, id: string): string {
  return `/jobs/${buildJobSlug(title, id)}`;
}

export interface ParsedJobLookupToken {
  isFullUuid: boolean;
  lookupId: string;
}

/**
 * Parses `/jobs/:slugId` (or a raw UUID/shortId) back into a repository lookup token.
 */
export function parseJobLookupToken(slugOrId: string): ParsedJobLookupToken {
  const cleaned = slugOrId.trim().replace(/^\/+|\/+$/g, '');
  if (UUID_FULL_RE.test(cleaned)) {
    return { isFullUuid: true, lookupId: cleaned.toLowerCase() };
  }
  if (SHORT_HEX_RE.test(cleaned)) {
    return { isFullUuid: false, lookupId: cleaned.toLowerCase() };
  }
  const trailingHex = TRAILING_SHORT_HEX_RE.exec(cleaned);
  if (trailingHex) {
    return { isFullUuid: false, lookupId: trailingHex[1].toLowerCase() };
  }
  const lastHyphen = cleaned.lastIndexOf('-');
  if (lastHyphen !== -1 && lastHyphen < cleaned.length - 1) {
    return { isFullUuid: false, lookupId: cleaned.slice(lastHyphen + 1) };
  }
  return { isFullUuid: false, lookupId: cleaned };
}

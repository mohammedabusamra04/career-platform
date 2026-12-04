import ms from 'ms';
import { z } from 'zod';
import logger from '../../../shared/utils/logger.js';

/** Default processing timeout for expensive regex operations */
export const DEFAULT_SANITIZATION_TIMEOUT_MS = ms('2s');

/** Default URL cache TTL for memoized normalization */
export const URL_NORMALIZATION_CACHE_TTL_MS = ms('1h');

/**
 * Zod schema for strict URL validation (HTTP / HTTPS).
 */
export const urlSchema = z
  .string()
  .url()
  .refine(
    (val) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch (err: unknown) {
        logger.debug(
          `[JobSanitizer] Invalid URL protocol parse for ${val}: ${(err as Error).message}`,
        );
        return false;
      }
    },
    { message: 'URL must use http or https protocol' },
  );

/**
 * Common tracking and attribution query parameters stripped during URL sanitization.
 */
export const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'utm_source_platform',
  'utm_creative_format',
  'utm_marketing_tactic',
  'fbclid',
  'gclid',
  'gclsrc',
  'dclid',
  'msclkid',
  'mc_eid',
  'zanpid',
  'igshid',
  'ref',
  'referrer',
  'affiliate_id',
]);

/**
 * Strips UTM and advertising tracking query params while preserving functional query params.
 */
export function stripUtmParams(rawUrl: string): string {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    const keysToDelete: string[] = [];

    for (const key of parsed.searchParams.keys()) {
      if (TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        keysToDelete.push(key);
      }
    }

    for (const key of keysToDelete) {
      parsed.searchParams.delete(key);
    }

    return parsed.toString().replace(/\?$/, '');
  } catch (err: unknown) {
    logger.debug(
      `[JobSanitizer] URL normalization fallback for ${trimmed}: ${(err as Error).message}`,
    );
    return trimmed;
  }
}

/**
 * Validates whether a given string is a valid HTTP/HTTPS URL using Zod.
 */
export function isValidUrl(url: string): boolean {
  return urlSchema.safeParse(url).success;
}

/**
 * Strips tracking parameters from a URL and validates it with Zod.
 */
export function cleanUrl(rawUrl: string | undefined | null): string {
  if (!rawUrl) return '';
  const cleaned = stripUtmParams(rawUrl.trim());
  return isValidUrl(cleaned) ? cleaned : '';
}

/**
 * Formats a duration in milliseconds using `ms`.
 */
export function formatDurationMs(durationMs: number): string {
  return ms(durationMs);
}

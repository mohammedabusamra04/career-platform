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
 * Paywalled or forced-signup middleman job domains rejected at sanitization, validation, and verification.
 */
export const PAYWALL_MIDDLEMAN_DOMAINS = [
  'lensa.com',
  'jobright.ai',
  'flexjobs.com',
  'jobleads.com',
  'bebee.com',
  'ziprecruiter.com',
] as const;

/**
 * Direct company ATS domains preferred over third-party job boards when extracting application links.
 */
export const DIRECT_ATS_APPLY_DOMAINS = [
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'workable.com',
  'teamtailor.com',
  'personio.de',
] as const;

function matchesDomain(hostname: string, domain: string): boolean {
  const host = hostname.toLowerCase();
  const target = domain.toLowerCase();
  return host === target || host.endsWith(`.${target}`);
}

/**
 * Checks whether a URL points to a paywalled or forced-signup middleman site
 * (e.g. lensa.com, jobright.ai, flexjobs.com, jobleads.com, bebee.com, ziprecruiter.com, remotive.com/accelerator).
 */
export function isPaywalledOrMiddlemanUrl(rawUrl: string | undefined | null): boolean {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return false;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (PAYWALL_MIDDLEMAN_DOMAINS.some((domain) => matchesDomain(host, domain))) {
      return true;
    }
    if (
      matchesDomain(host, 'remotive.com') &&
      parsed.pathname.toLowerCase().startsWith('/accelerator')
    ) {
      return true;
    }
    return false;
  } catch (err: unknown) {
    logger.debug(
      `[UrlSanitizer] Paywall check parse skipped for ${trimmed}: ${(err as Error).message}`,
    );
    return false;
  }
}

/**
 * Extracts the first valid direct company ATS URL (Greenhouse, Lever, Ashby, Workable, Personio)
 * embedded inside an HTML description or plain text block.
 */
export function extractDirectAtsUrl(textOrHtml: string | undefined | null): string | null {
  if (!textOrHtml || !textOrHtml.trim()) return null;

  const urlRegex = /https?:\/\/[^\s"'<>)\]]+/gi;
  for (const match of textOrHtml.matchAll(urlRegex)) {
    const candidate = match[0].replace(/[.,;!?]+$/, '');
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      const isAts = DIRECT_ATS_APPLY_DOMAINS.some((domain) =>
        matchesDomain(parsed.hostname, domain),
      );
      if (!isAts || isPaywalledOrMiddlemanUrl(candidate)) continue;
      const cleaned = cleanUrl(candidate);
      if (cleaned) return cleaned;
    } catch (err: unknown) {
      logger.debug(`[UrlSanitizer] ATS URL candidate ignored: ${(err as Error).message}`);
    }
  }

  return null;
}

/**
 * Formats a duration in milliseconds using `ms`.
 */
export function formatDurationMs(durationMs: number): string {
  return ms(durationMs);
}

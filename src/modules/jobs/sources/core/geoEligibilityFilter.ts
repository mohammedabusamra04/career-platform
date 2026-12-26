import { RemoteScope } from '../../../../shared/types/domain.types.js';
import { normalizeLocation } from '../../sanitization/locationNormalizer.js';

export interface GeoEligibilityOptions {
  allowEmea?: boolean;
  allowMena?: boolean;
  allowPalestine?: boolean;
  allowEmptyAsWorldwide?: boolean;
}

const WORLDWIDE_TOKEN_RE =
  /\b(?:worldwide|anywhere|global(?:ly)?|everywhere|work from anywhere|remote anywhere|all countries)\b/i;
const EMEA_TOKEN_RE = /\b(?:emea|europe\s*(?:&|and|\/)\s*middle\s*east)\b/i;
const MENA_TOKEN_RE = /\b(?:mena|middle\s*east|arab\s*world|gcc|gulf)\b/i;
const PALESTINE_TOKEN_RE =
  /\b(?:palestine|palestinian|gaza|west\s*bank|ramallah|ps)\b|فلسطين|غزة|رام\s*الله/i;

const EXPLICIT_LOCKED_RE =
  /\b(?:us\s*only|usa\s*only|u\.s\.?\s*only|united\s*states\s*only|america\s*only|north\s*america\s*only|canada\s*only|uk\s*only|eu\s*only|europe\s*only|latam\s*only|apac\s*only|australia\s*only|india\s*only|must\s*reside\s*in\s+(?:the\s+)?(?:us|usa|united\s*states|canada|uk|germany|europe|india|australia)|us\s*citizens?\s*only|work\s*authorization\s*in\s*(?:the\s*)?(?:us|usa|united\s*states))\b/i;

const NON_ELIGIBLE_COUNTRY_ONLY_RE =
  /^(?:remote\s*[-–—:,/]?\s*)?(?:us|usa|u\.s\.?a?|united\s*states(?:\s*of\s*america)?|america|north\s*america|canada|uk|united\s*kingdom|great\s*britain|germany|france|spain|italy|netherlands|poland|portugal|ireland|switzerland|austria|belgium|sweden|norway|denmark|finland|czechia|czech\s*republic|malaysia|india|pakistan|brazil|mexico|argentina|colombia|australia|new\s*zealand|japan|singapore|philippines|latam|latin\s*america|apac|oceania|asia|europe|eu|european\s*union)(?:\s*\([^)]*\))?(?:\s*only)?$/i;

const TZ_RESTRICTION_RE =
  /\b(?:est|pst|cst|mst|cet|aest|ist|utc[-+]\d+|gmt[-+]\d+)\s*(?:only|timezone)?\b/i;

/**
 * Evaluates whether a location/restriction string is geographically eligible
 * for global-anywhere, Palestine, or EMEA/MENA remote job seekers.
 */
export function isGeoEligibleLocation(
  rawLocation: string | undefined | null,
  options: GeoEligibilityOptions = {},
): boolean {
  const cleaned = (rawLocation || '').replace(/\s+/g, ' ').trim();

  if (!cleaned) {
    return Boolean(options.allowEmptyAsWorldwide);
  }

  if (EXPLICIT_LOCKED_RE.test(cleaned)) {
    return false;
  }

  if (WORLDWIDE_TOKEN_RE.test(cleaned)) {
    return true;
  }

  if (options.allowPalestine && PALESTINE_TOKEN_RE.test(cleaned)) {
    return true;
  }

  if (options.allowEmea && EMEA_TOKEN_RE.test(cleaned)) {
    return true;
  }

  if (options.allowMena && MENA_TOKEN_RE.test(cleaned)) {
    return true;
  }

  if (NON_ELIGIBLE_COUNTRY_ONLY_RE.test(cleaned)) {
    return false;
  }

  // Comma/slash separated multi-region tags (e.g. "US, EMEA" or "UK, Canada")
  const tokens = cleaned
    .split(/[,/|;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length > 0) {
    const hasAllowed = tokens.some(
      (token) =>
        WORLDWIDE_TOKEN_RE.test(token) ||
        (options.allowPalestine && PALESTINE_TOKEN_RE.test(token)) ||
        (options.allowEmea && EMEA_TOKEN_RE.test(token)) ||
        (options.allowMena && MENA_TOKEN_RE.test(token)),
    );
    if (hasAllowed) {
      return true;
    }

    const allDisallowed = tokens.every((token) => NON_ELIGIBLE_COUNTRY_ONLY_RE.test(token));
    if (allDisallowed) {
      return false;
    }
  }

  return false;
}

/**
 * Checks whether a 4-Day-Week or Worldwide-only listing carries hidden location or timezone locks.
 */
export function hasLocationOrTimezoneLock(text: string | undefined | null): boolean {
  const cleaned = (text || '').trim();
  if (!cleaned) return false;
  if (EXPLICIT_LOCKED_RE.test(cleaned) || NON_ELIGIBLE_COUNTRY_ONLY_RE.test(cleaned)) {
    return true;
  }
  if (TZ_RESTRICTION_RE.test(cleaned) && !WORLDWIDE_TOKEN_RE.test(cleaned)) {
    return true;
  }
  return false;
}

/**
 * Resolves structured country code and RemoteScope from a location string.
 */
export function resolveGeoMetadata(
  rawLocation: string | undefined | null,
  isRemote: boolean = true,
): { location: string; country?: string; remoteScope?: RemoteScope } {
  const cleaned = (rawLocation || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return { location: isRemote ? 'Remote' : '' };
  }

  if (WORLDWIDE_TOKEN_RE.test(cleaned) && !EXPLICIT_LOCKED_RE.test(cleaned)) {
    return {
      location: cleaned,
      remoteScope: RemoteScope.WORLDWIDE,
    };
  }

  if (EMEA_TOKEN_RE.test(cleaned) || MENA_TOKEN_RE.test(cleaned)) {
    return {
      location: cleaned,
      remoteScope: RemoteScope.REGION,
    };
  }

  const normalized = normalizeLocation(cleaned, isRemote);
  if (normalized.country) {
    return {
      location: cleaned,
      country: normalized.country,
      remoteScope: RemoteScope.COUNTRY,
    };
  }

  return { location: cleaned };
}

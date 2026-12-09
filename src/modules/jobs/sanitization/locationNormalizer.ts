import { stripControlCharacters } from './htmlSanitizer.js';
import { LOCATION_TAXONOMY } from './locationTaxonomy.js';

export interface NormalizedLocation {
  /** Cleaned location text */
  location: string;
  /** Recognized city name if identified */
  city?: string;
  /** ISO 3166-1 alpha-2 country code if identified */
  country?: string;
  /** Whether the role is remote */
  isRemote: boolean;
}

const REMOTE_REGEX =
  /(?:\b(remote|remotely|telecommute|distributed|work from home|wfh|work from anywhere)\b|(?:عن\s*بعد|عمل\s*عن\s*بعد|العمل\s*عن\s*بعد|من\s*المنزل))/i;

/**
 * Normalizes a raw location string into structured city, ISO country code, and remote flag.
 */
export function normalizeLocation(
  rawLocation: string | undefined | null,
  explicitRemote?: boolean,
): NormalizedLocation {
  if (!rawLocation) {
    return {
      location: '',
      isRemote: explicitRemote ?? false,
    };
  }

  const cleaned = stripControlCharacters(rawLocation)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const isRemote = explicitRemote ?? REMOTE_REGEX.test(cleaned);

  let detectedCountry: string | undefined;
  let detectedCity: string | undefined;

  for (const item of LOCATION_TAXONOMY) {
    const matchedCity = item.cities.find((city) => city.pattern.test(cleaned));
    if (matchedCity) {
      detectedCity = matchedCity.name;
      detectedCountry = item.countryCode;
      break;
    }
  }

  if (!detectedCountry) {
    const matchedCountry = LOCATION_TAXONOMY.find((item) => item.countryPattern.test(cleaned));
    detectedCountry = matchedCountry?.countryCode;
  }

  return {
    location: cleaned,
    city: detectedCity,
    country: detectedCountry,
    isRemote,
  };
}

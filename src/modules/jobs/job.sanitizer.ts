/**
 * TASK-27 / TASK-51: Job Normalization & Sanitization Barrel
 * Re-exports cohesive HTML/text, URL, timestamp, and location normalization modules.
 */

export {
  decodeHtmlEntities,
  stripControlCharacters,
  stripHtml,
  sanitizeSingleLine,
  sanitizeMultiLine,
} from './sanitization/htmlSanitizer.js';

export {
  DEFAULT_SANITIZATION_TIMEOUT_MS,
  URL_NORMALIZATION_CACHE_TTL_MS,
  urlSchema,
  TRACKING_QUERY_PARAMS,
  PAYWALL_MIDDLEMAN_DOMAINS,
  DIRECT_ATS_APPLY_DOMAINS,
  stripUtmParams,
  isValidUrl,
  cleanUrl,
  isPaywalledOrMiddlemanUrl,
  extractDirectAtsUrl,
  formatDurationMs,
} from './sanitization/urlSanitizer.js';

export { parsePublicationDate } from './sanitization/dateNormalizer.js';

export { normalizeLocation, type NormalizedLocation } from './sanitization/locationNormalizer.js';

export {
  INVALID_COMPANY_PLACEHOLDERS,
  isInvalidCompanyPlaceholder,
  sanitizeCompanyName,
} from './sanitization/companySanitizer.js';

import {
  MarketScope,
  RegionPreference,
  normalizeTargetCountry,
} from '../preferences/preference.taxonomy.js';
import {
  NON_MENA_REGION_REGEX,
  extractCountryCodesFromText,
} from '../preferences/geoTaxonomy.config.js';

export interface MarketFilterableJob {
  title?: string;
  remoteScope?: string | null;
  country?: string | null;
  location?: string | null;
  workType?: string | null;
  remote?: boolean | null;
  source?: string | null;
}

export interface MarketFilterPreferences {
  regionPreference: RegionPreference;
  targetMarkets?: MarketScope[];
  targetCountry?: string | null;
}

const REMOTE_SOURCES = new Set<string>([
  'remotive',
  'we_work_remotely',
  'baeed',
  'mostaql',
  'mostaqel',
]);

const ONSITE_TOKEN_REGEX =
  /\b(?:on[-\s]?site|in[-\s]?office|in[-\s]?person)\b|(?:حضوري|في\s+المقر|بالمقر|داخل\s+الشركة)/i;
const REMOTE_TOKEN_REGEX = /\b(?:remote|telecommute|work\s+from\s+home|wfh|anywhere)\b|عن\s*بعد/i;
const WORLDWIDE_EXPLICIT_REGEX =
  /\b(?:worldwide|work\s+from\s+anywhere|anywhere\s+in\s+the\s+world|global\s+remote)\b/i;
const ALLOWED_GLOBAL_REGION_REGEX = /\b(?:emea|mena|middle east|gcc|arab world|gulf)\b/i;

/**
 * Determines whether a job requires physical on-site presence rather than remote work.
 */
export function isOnsiteJob(job: MarketFilterableJob): boolean {
  const workType = (job.workType || '').trim().toUpperCase();
  if (workType === 'ON_SITE' || workType === 'ONSITE') {
    return true;
  }

  const scope = (job.remoteScope || '').trim().toUpperCase();
  if (scope === 'WORLDWIDE') {
    return false;
  }

  if (job.remote === false) {
    return true;
  }

  const text = `${job.title ?? ''} ${job.location ?? ''}`;
  const hasExplicitRemote =
    job.remote === true ||
    REMOTE_TOKEN_REGEX.test(text) ||
    Boolean(job.source && REMOTE_SOURCES.has(job.source.toLowerCase()));

  if (ONSITE_TOKEN_REGEX.test(text) && !hasExplicitRemote) {
    return true;
  }

  if (scope === 'COUNTRY' && !hasExplicitRemote) {
    return true;
  }

  return false;
}

function resolveJobCountryCode(job: MarketFilterableJob): string | null {
  if (job.country && job.country.trim()) {
    return normalizeTargetCountry(job.country) ?? job.country.trim().toUpperCase();
  }
  if (job.location && job.location.trim()) {
    const codes = extractCountryCodesFromText(job.location);
    if (codes.length > 0) {
      return codes[0];
    }
    return normalizeTargetCountry(job.location);
  }
  return null;
}

function matchesGlobalRemoteMarket(
  job: MarketFilterableJob,
  arabCountryCodes: ReadonlySet<string>,
): boolean {
  if (isOnsiteJob(job)) {
    return false;
  }

  const scope = (job.remoteScope || 'UNKNOWN').trim().toUpperCase();
  const locText = `${job.title ?? ''} ${job.location ?? ''}`;
  const jobCountry = resolveJobCountryCode(job);
  const hasExplicitWorldwide = WORLDWIDE_EXPLICIT_REGEX.test(locText);

  if (scope === 'WORLDWIDE') {
    if (
      !hasExplicitWorldwide &&
      (NON_MENA_REGION_REGEX.test(job.location ?? '') ||
        (jobCountry && !arabCountryCodes.has(jobCountry) && Boolean(job.location)))
    ) {
      return false;
    }
    return true;
  }

  if (scope === 'COUNTRY') {
    return false;
  }

  if (scope === 'REGION') {
    if (NON_MENA_REGION_REGEX.test(locText)) {
      return false;
    }
    if (jobCountry && !arabCountryCodes.has(jobCountry)) {
      return false;
    }
    return ALLOWED_GLOBAL_REGION_REGEX.test(locText);
  }

  if (NON_MENA_REGION_REGEX.test(locText)) {
    return false;
  }

  if (jobCountry && !arabCountryCodes.has(jobCountry)) {
    return false;
  }

  return true;
}

function matchesArabRemoteMarket(
  job: MarketFilterableJob,
  isArabMarket: boolean,
  arabCountryCodes: ReadonlySet<string>,
): boolean {
  if (isOnsiteJob(job) || !isArabMarket) {
    return false;
  }

  const jobCountry = resolveJobCountryCode(job);
  if (jobCountry && !arabCountryCodes.has(jobCountry)) {
    return false;
  }

  return true;
}

function matchesLocalMarket(
  job: MarketFilterableJob,
  targetCountry: string | null | undefined,
): boolean {
  const normTarget = normalizeTargetCountry(targetCountry);
  if (!normTarget) {
    return true;
  }

  const scope = (job.remoteScope || '').trim().toUpperCase();
  if (scope === 'WORLDWIDE') {
    return false;
  }

  const jobCountry = resolveJobCountryCode(job);
  if (jobCountry) {
    return jobCountry === normTarget;
  }

  return false;
}

/**
 * Evaluates multi-select market compatibility (ARAB_REMOTE, GLOBAL_REMOTE, LOCAL)
 * with strict ONSITE, foreign COUNTRY, non-MENA REGION, and targetCountry gates.
 */
export function isMultiSelectMarketCompatible(
  job: MarketFilterableJob,
  preferences: MarketFilterPreferences,
  isArabMarket: boolean,
  arabCountryCodes: ReadonlySet<string>,
): boolean {
  const markets = preferences.targetMarkets;
  if (!markets || markets.length === 0) {
    return true;
  }

  for (const market of markets) {
    if (market === MarketScope.GLOBAL_REMOTE && matchesGlobalRemoteMarket(job, arabCountryCodes)) {
      return true;
    }
    if (
      market === MarketScope.ARAB_REMOTE &&
      matchesArabRemoteMarket(job, isArabMarket, arabCountryCodes)
    ) {
      return true;
    }
    if (market === MarketScope.LOCAL && matchesLocalMarket(job, preferences.targetCountry)) {
      return true;
    }
  }

  return false;
}

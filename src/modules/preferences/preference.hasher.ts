import { createHash } from 'node:crypto';
import {
  Specialization,
  RegionPreference,
  FrameworkFilterMode,
  type MarketScope,
} from './preference.taxonomy.js';

export interface PreferenceVectorInput {
  specializations: (Specialization | string)[];
  regionPreference?: RegionPreference | string;
  targetMarkets?: (MarketScope | string)[] | null;
  targetCountry?: string | null;
  frameworks?: string[] | null;
  frameworkFilterMode?: FrameworkFilterMode | string | null;
  experienceLevel?: string | null;
  workType?: string | null;
}

/**
 * Normalizes preference attributes into a canonical vector string:
 * - Specializations sorted alphabetically
 * - Region uppercase (defaults to 'BOTH')
 * - Level uppercase or 'ANY'
 * - WorkType uppercase or 'ANY'
 *
 * Legacy Pattern: "SPEC1,SPEC2|REGION|LEVEL|WORK_TYPE"
 * Extended Pattern (when targetMarkets or targetCountry provided):
 *   "SPEC1,SPEC2|REGION|LEVEL|WORK_TYPE|MARKETS|COUNTRY"
 * Framework Pattern (only when frameworks.length > 0):
 *   "...|MARKETS|COUNTRY|FRAMEWORKS|MODE"
 */
export function buildPreferenceVectorString(input: PreferenceVectorInput): string {
  const sortedSpecs = [...input.specializations].map((s) => s.trim().toUpperCase()).sort();

  const region = (input.regionPreference ?? RegionPreference.BOTH).trim().toUpperCase();
  const level = input.experienceLevel ? input.experienceLevel.trim().toUpperCase() : 'ANY';
  const workType = input.workType ? input.workType.trim().toUpperCase() : 'ANY';

  const base = `${sortedSpecs.join(',')}|${region}|${level}|${workType}`;
  const rawMarkets = Array.isArray(input.targetMarkets) ? input.targetMarkets : [];
  const hasMarkets = rawMarkets.length > 0;
  const rawCountry = input.targetCountry ? input.targetCountry.trim() : '';
  const hasCountry = rawCountry.length > 0;
  const rawFrameworks = Array.isArray(input.frameworks) ? input.frameworks : [];
  const hasFrameworks = rawFrameworks.length > 0;

  if (!hasMarkets && !hasCountry && !hasFrameworks) {
    return base;
  }

  const sortedMarkets = hasMarkets
    ? [...rawMarkets]
        .map((m) => m.trim().toUpperCase())
        .sort()
        .join(',')
    : 'NONE';
  const country = hasCountry ? rawCountry.toUpperCase() : 'NONE';
  const marketVector = `${base}|${sortedMarkets}|${country}`;

  if (!hasFrameworks) {
    return marketVector;
  }

  const sortedFrameworks = [...rawFrameworks]
    .map((f) => f.trim().toUpperCase())
    .sort()
    .join(',');
  const mode = (input.frameworkFilterMode ?? FrameworkFilterMode.BOOST).trim().toUpperCase();

  return `${marketVector}|${sortedFrameworks}|${mode}`;
}

/**
 * Computes deterministic SHA-256 hash for preference vector.
 * Hash formula:
 * crypto.createHash('sha256').update(sortedSpecs.join(',') + '|' + region + '|' + (level ?? 'ANY') + '|' + (workType ?? 'ANY')).digest('hex')
 */
export function computePreferenceHash(input: PreferenceVectorInput): string {
  const vectorString = buildPreferenceVectorString(input);
  return createHash('sha256').update(vectorString).digest('hex');
}

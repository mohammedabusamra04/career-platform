import { describe, it, expect } from 'vitest';
import {
  MarketScope,
  RegionPreference,
  Specialization,
} from '../../../src/shared/types/domain.types.js';
import {
  TARGET_COUNTRY_OPTIONS,
  normalizeTargetCountry,
  deriveRegionPreferenceFromMarkets,
  deriveMarketsFromRegionPreference,
} from '../../../src/modules/preferences/marketScope.taxonomy.js';
import {
  validateUserPreferences,
  computePreferenceHash,
  buildPreferenceVectorString,
} from '../../../src/modules/preferences/index.js';

describe('TASK-60 Pillar 1: Multi-Select MarketScope & TargetCountry Taxonomy', () => {
  it('defines MarketScope enum values ARAB_REMOTE, GLOBAL_REMOTE, LOCAL', () => {
    expect(MarketScope.ARAB_REMOTE).toBe('ARAB_REMOTE');
    expect(MarketScope.GLOBAL_REMOTE).toBe('GLOBAL_REMOTE');
    expect(MarketScope.LOCAL).toBe('LOCAL');
  });

  it('includes both Arab and international countries in TARGET_COUNTRY_OPTIONS', () => {
    const codes = new Set(TARGET_COUNTRY_OPTIONS.map((c) => c.code));
    expect(codes.has('EG')).toBe(true);
    expect(codes.has('SA')).toBe(true);
    expect(codes.has('AE')).toBe(true);
    expect(codes.has('PS')).toBe(true);
    expect(codes.has('JO')).toBe(true);
    expect(codes.has('DE')).toBe(true);
    expect(codes.has('GB')).toBe(true);
    expect(codes.has('US')).toBe(true);
    expect(codes.has('CA')).toBe(true);
  });

  it('normalizes Arabic, English, and ISO country inputs to ISO-2 uppercase codes', () => {
    expect(normalizeTargetCountry('eg')).toBe('EG');
    expect(normalizeTargetCountry('Palestine')).toBe('PS');
    expect(normalizeTargetCountry('فلسطين')).toBe('PS');
    expect(normalizeTargetCountry('السعودية')).toBe('SA');
    expect(normalizeTargetCountry('Germany')).toBe('DE');
    expect(normalizeTargetCountry('United Kingdom')).toBe('GB');
    expect(normalizeTargetCountry('UK')).toBe('GB');
    expect(normalizeTargetCountry('USA')).toBe('US');
  });

  it('derives legacy RegionPreference accurately from selected MarketScopes', () => {
    expect(deriveRegionPreferenceFromMarkets([MarketScope.ARAB_REMOTE])).toBe(
      RegionPreference.ARAB,
    );
    expect(deriveRegionPreferenceFromMarkets([MarketScope.GLOBAL_REMOTE])).toBe(
      RegionPreference.INTERNATIONAL,
    );
    expect(
      deriveRegionPreferenceFromMarkets([MarketScope.ARAB_REMOTE, MarketScope.GLOBAL_REMOTE]),
    ).toBe(RegionPreference.BOTH);
    expect(deriveRegionPreferenceFromMarkets([MarketScope.LOCAL], 'EG')).toBe(
      RegionPreference.ARAB,
    );
    expect(deriveRegionPreferenceFromMarkets([MarketScope.LOCAL], 'DE')).toBe(
      RegionPreference.INTERNATIONAL,
    );
  });

  it('derives default MarketScopes from legacy RegionPreference', () => {
    expect(deriveMarketsFromRegionPreference(RegionPreference.ARAB)).toEqual([
      MarketScope.ARAB_REMOTE,
    ]);
    expect(deriveMarketsFromRegionPreference(RegionPreference.INTERNATIONAL)).toEqual([
      MarketScope.GLOBAL_REMOTE,
    ]);
    expect(deriveMarketsFromRegionPreference(RegionPreference.BOTH)).toEqual([
      MarketScope.ARAB_REMOTE,
      MarketScope.GLOBAL_REMOTE,
    ]);
  });

  it('validates targetMarkets and targetCountry in UserPreferenceSchema', () => {
    const parsed = validateUserPreferences({
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.ARAB,
      targetMarkets: ['arab_remote', 'local'],
      targetCountry: 'Egypt',
    });

    expect(parsed.targetMarkets).toEqual([MarketScope.ARAB_REMOTE, MarketScope.LOCAL]);
    expect(parsed.targetCountry).toBe('EG');
  });

  it('differentiates preference hashes when targetMarkets or targetCountry differ', () => {
    const hashRemoteOnly = computePreferenceHash({
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.ARAB,
      targetMarkets: [MarketScope.ARAB_REMOTE],
    });
    const hashLocalEg = computePreferenceHash({
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.ARAB,
      targetMarkets: [MarketScope.ARAB_REMOTE, MarketScope.LOCAL],
      targetCountry: 'EG',
    });
    const hashLocalSa = computePreferenceHash({
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.ARAB,
      targetMarkets: [MarketScope.ARAB_REMOTE, MarketScope.LOCAL],
      targetCountry: 'SA',
    });

    expect(hashRemoteOnly).not.toBe(hashLocalEg);
    expect(hashLocalEg).not.toBe(hashLocalSa);

    const legacyVector = buildPreferenceVectorString({
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.ARAB,
    });
    expect(legacyVector).toBe('BACKEND|ARAB|ANY|ANY');
  });
});

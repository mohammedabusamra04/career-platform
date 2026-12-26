import { MarketScope, RegionPreference } from '../../shared/types/domain.types.js';
import { EXTENDED_COUNTRY_ALIASES } from './geoTaxonomy.config.js';

export interface TargetCountryOption {
  code: string;
  flag: string;
  labelAr: string;
  labelEn: string;
  isArab: boolean;
}

export const APPROVED_MARKET_SCOPES = Object.freeze(
  Object.values(MarketScope) as readonly MarketScope[],
);

export function isApprovedMarketScope(value: string): value is MarketScope {
  return (APPROVED_MARKET_SCOPES as readonly string[]).includes(value.trim().toUpperCase());
}

export const TARGET_COUNTRY_OPTIONS: readonly TargetCountryOption[] = [
  { code: 'EG', flag: '🇪🇬', labelAr: 'مصر', labelEn: 'Egypt', isArab: true },
  { code: 'SA', flag: '🇸🇦', labelAr: 'السعودية', labelEn: 'Saudi Arabia', isArab: true },
  { code: 'AE', flag: '🇦🇪', labelAr: 'الإمارات', labelEn: 'UAE', isArab: true },
  { code: 'JO', flag: '🇯🇴', labelAr: 'الأردن', labelEn: 'Jordan', isArab: true },
  { code: 'PS', flag: '🇵🇸', labelAr: 'فلسطين', labelEn: 'Palestine', isArab: true },
  { code: 'QA', flag: '🇶🇦', labelAr: 'قطر', labelEn: 'Qatar', isArab: true },
  { code: 'KW', flag: '🇰🇼', labelAr: 'الكويت', labelEn: 'Kuwait', isArab: true },
  { code: 'BH', flag: '🇧🇭', labelAr: 'البحرين', labelEn: 'Bahrain', isArab: true },
  { code: 'OM', flag: '🇴🇲', labelAr: 'عُمان', labelEn: 'Oman', isArab: true },
  { code: 'LB', flag: '🇱🇧', labelAr: 'لبنان', labelEn: 'Lebanon', isArab: true },
  { code: 'MA', flag: '🇲🇦', labelAr: 'المغرب', labelEn: 'Morocco', isArab: true },
  { code: 'TN', flag: '🇹🇳', labelAr: 'تونس', labelEn: 'Tunisia', isArab: true },
  { code: 'DZ', flag: '🇩🇿', labelAr: 'الجزائر', labelEn: 'Algeria', isArab: true },
  { code: 'IQ', flag: '🇮🇶', labelAr: 'العراق', labelEn: 'Iraq', isArab: true },
  { code: 'DE', flag: '🇩🇪', labelAr: 'ألمانيا', labelEn: 'Germany', isArab: false },
  { code: 'GB', flag: '🇬🇧', labelAr: 'بريطانيا', labelEn: 'United Kingdom', isArab: false },
  { code: 'US', flag: '🇺🇸', labelAr: 'أمريكا', labelEn: 'United States', isArab: false },
  { code: 'CA', flag: '🇨🇦', labelAr: 'كندا', labelEn: 'Canada', isArab: false },
  { code: 'FR', flag: '🇫🇷', labelAr: 'فرنسا', labelEn: 'France', isArab: false },
  { code: 'NL', flag: '🇳🇱', labelAr: 'هولندا', labelEn: 'Netherlands', isArab: false },
  { code: 'TR', flag: '🇹🇷', labelAr: 'تركيا', labelEn: 'Turkey', isArab: false },
  { code: 'AU', flag: '🇦🇺', labelAr: 'أستراليا', labelEn: 'Australia', isArab: false },
];

const ARAB_CODES = new Set(TARGET_COUNTRY_OPTIONS.filter((c) => c.isArab).map((c) => c.code));

export function normalizeTargetCountry(input?: string | null): string | null {
  if (!input || !input.trim()) return null;
  const trimmed = input.trim();
  const mapped = EXTENDED_COUNTRY_ALIASES[trimmed.toLowerCase()];
  if (mapped) return mapped;
  if (/^[a-zA-Z]{2}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return null;
}

export function formatTargetCountryLabel(code: string, lang: 'ar' | 'en' = 'ar'): string {
  const upper = code.trim().toUpperCase();
  const found = TARGET_COUNTRY_OPTIONS.find((c) => c.code === upper);
  if (!found) return upper;
  return `${found.flag} ${lang === 'en' ? found.labelEn : found.labelAr}`;
}

export function deriveRegionPreferenceFromMarkets(
  markets: readonly MarketScope[],
  targetCountry?: string | null,
): RegionPreference {
  const set = new Set(markets);
  const hasArabRemote = set.has(MarketScope.ARAB_REMOTE);
  const hasGlobalRemote = set.has(MarketScope.GLOBAL_REMOTE);
  const hasLocal = set.has(MarketScope.LOCAL);

  if (hasArabRemote && hasGlobalRemote) {
    return RegionPreference.BOTH;
  }

  const normalizedCountry = normalizeTargetCountry(targetCountry);
  const localIsArab = normalizedCountry ? ARAB_CODES.has(normalizedCountry) : false;

  if (hasArabRemote) {
    return hasLocal && normalizedCountry && !localIsArab
      ? RegionPreference.BOTH
      : RegionPreference.ARAB;
  }

  if (hasGlobalRemote) {
    return hasLocal && localIsArab ? RegionPreference.BOTH : RegionPreference.INTERNATIONAL;
  }

  if (hasLocal && normalizedCountry) {
    return localIsArab ? RegionPreference.ARAB : RegionPreference.INTERNATIONAL;
  }

  return RegionPreference.BOTH;
}

export function deriveMarketsFromRegionPreference(
  regionPreference: RegionPreference,
): MarketScope[] {
  if (regionPreference === RegionPreference.ARAB) {
    return [MarketScope.ARAB_REMOTE];
  }
  if (regionPreference === RegionPreference.INTERNATIONAL) {
    return [MarketScope.GLOBAL_REMOTE];
  }
  return [MarketScope.ARAB_REMOTE, MarketScope.GLOBAL_REMOTE];
}

export function formatMarketScopeSummary(
  markets: readonly MarketScope[],
  targetCountry: string | null | undefined,
  lang: 'ar' | 'en' = 'ar',
): string {
  const parts: string[] = [];
  const set = new Set(markets);
  if (set.has(MarketScope.ARAB_REMOTE)) {
    parts.push(lang === 'en' ? '🏢 Arab Remote' : '🏢 عن بُعد (السوق العربي)');
  }
  if (set.has(MarketScope.GLOBAL_REMOTE)) {
    parts.push(lang === 'en' ? '🌐 Global Remote' : '🌐 عن بُعد (دولي / عالمي)');
  }
  if (set.has(MarketScope.LOCAL)) {
    const countryLabel = targetCountry
      ? formatTargetCountryLabel(targetCountry, lang)
      : lang === 'en'
        ? 'Country unset'
        : 'لم تُحدد الدولة';
    parts.push(lang === 'en' ? `📍 Local (${countryLabel})` : `📍 محلي (${countryLabel})`);
  }
  return parts.join(' + ');
}

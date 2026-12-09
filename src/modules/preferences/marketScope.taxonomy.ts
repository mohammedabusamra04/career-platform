import { MarketScope, RegionPreference } from '../../shared/types/domain.types.js';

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

const COUNTRY_ALIAS_MAP: Record<string, string> = {
  eg: 'EG',
  egypt: 'EG',
  مصر: 'EG',
  sa: 'SA',
  ksa: 'SA',
  saudi: 'SA',
  'saudi arabia': 'SA',
  السعودية: 'SA',
  ae: 'AE',
  uae: 'AE',
  dubai: 'AE',
  'united arab emirates': 'AE',
  الإمارات: 'AE',
  الامارات: 'AE',
  jo: 'JO',
  jordan: 'JO',
  الأردن: 'JO',
  الاردن: 'JO',
  ps: 'PS',
  palestine: 'PS',
  فلسطين: 'PS',
  qa: 'QA',
  qatar: 'QA',
  قطر: 'QA',
  kw: 'KW',
  kuwait: 'KW',
  الكويت: 'KW',
  bh: 'BH',
  bahrain: 'BH',
  البحرين: 'BH',
  om: 'OM',
  oman: 'OM',
  عمان: 'OM',
  عُمان: 'OM',
  lb: 'LB',
  lebanon: 'LB',
  لبنان: 'LB',
  ma: 'MA',
  morocco: 'MA',
  المغرب: 'MA',
  tn: 'TN',
  tunisia: 'TN',
  تونس: 'TN',
  dz: 'DZ',
  algeria: 'DZ',
  الجزائر: 'DZ',
  iq: 'IQ',
  iraq: 'IQ',
  العراق: 'IQ',
  de: 'DE',
  germany: 'DE',
  deutschland: 'DE',
  ألمانيا: 'DE',
  المانيا: 'DE',
  gb: 'GB',
  uk: 'GB',
  britain: 'GB',
  'united kingdom': 'GB',
  بريطانيا: 'GB',
  us: 'US',
  usa: 'US',
  america: 'US',
  'united states': 'US',
  'united states of america': 'US',
  أمريكا: 'US',
  امريكا: 'US',
  ca: 'CA',
  canada: 'CA',
  كندا: 'CA',
  fr: 'FR',
  france: 'FR',
  فرنسا: 'FR',
  nl: 'NL',
  netherlands: 'NL',
  holland: 'NL',
  هولندا: 'NL',
  tr: 'TR',
  turkey: 'TR',
  türkiye: 'TR',
  تركيا: 'TR',
  au: 'AU',
  australia: 'AU',
  أستراليا: 'AU',
  استراليا: 'AU',
  es: 'ES',
  spain: 'ES',
  it: 'IT',
  italy: 'IT',
  pl: 'PL',
  poland: 'PL',
  ie: 'IE',
  ireland: 'IE',
  ch: 'CH',
  switzerland: 'CH',
  in: 'IN',
  india: 'IN',
  pk: 'PK',
  pakistan: 'PK',
  br: 'BR',
  brazil: 'BR',
};

const ARAB_CODES = new Set(TARGET_COUNTRY_OPTIONS.filter((c) => c.isArab).map((c) => c.code));

export function normalizeTargetCountry(input?: string | null): string | null {
  if (!input || !input.trim()) return null;
  const trimmed = input.trim();
  const mapped = COUNTRY_ALIAS_MAP[trimmed.toLowerCase()];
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

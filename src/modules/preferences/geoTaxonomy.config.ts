export const EXTENDED_COUNTRY_ALIASES: Readonly<Record<string, string>> = {
  eg: 'EG',
  egypt: 'EG',
  مصر: 'EG',
  sa: 'SA',
  ksa: 'SA',
  saudi: 'SA',
  'saudi arabia': 'SA',
  السعودية: 'SA',
  'المملكة العربية السعودية': 'SA',
  ae: 'AE',
  uae: 'AE',
  dubai: 'AE',
  'abu dhabi': 'AE',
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
  'u.k.': 'GB',
  britain: 'GB',
  'great britain': 'GB',
  england: 'GB',
  'united kingdom': 'GB',
  بريطانيا: 'GB',
  'المملكة المتحدة': 'GB',
  إنجلترا: 'GB',
  us: 'US',
  'u.s.': 'US',
  'u.s.a.': 'US',
  usa: 'US',
  america: 'US',
  'united states': 'US',
  'united states of america': 'US',
  أمريكا: 'US',
  امريكا: 'US',
  'الولايات المتحدة': 'US',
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
  nz: 'NZ',
  'new zealand': 'NZ',
  my: 'MY',
  malaysia: 'MY',
  ماليزيا: 'MY',
  cz: 'CZ',
  czechia: 'CZ',
  'czech republic': 'CZ',
  التشيك: 'CZ',
  at: 'AT',
  austria: 'AT',
  النمسا: 'AT',
  es: 'ES',
  spain: 'ES',
  إسبانيا: 'ES',
  اسبانيا: 'ES',
  it: 'IT',
  italy: 'IT',
  إيطاليا: 'IT',
  ايطاليا: 'IT',
  pl: 'PL',
  poland: 'PL',
  بولندا: 'PL',
  ie: 'IE',
  ireland: 'IE',
  أيرلندا: 'IE',
  ch: 'CH',
  switzerland: 'CH',
  سويسرا: 'CH',
  in: 'IN',
  india: 'IN',
  الهند: 'IN',
  pk: 'PK',
  pakistan: 'PK',
  باكستان: 'PK',
  br: 'BR',
  brazil: 'BR',
  البرازيل: 'BR',
  sg: 'SG',
  singapore: 'SG',
  jp: 'JP',
  japan: 'JP',
  ph: 'PH',
  philippines: 'PH',
  be: 'BE',
  belgium: 'BE',
  se: 'SE',
  sweden: 'SE',
  no: 'NO',
  norway: 'NO',
  dk: 'DK',
  denmark: 'DK',
  fi: 'FI',
  finland: 'FI',
  pt: 'PT',
  portugal: 'PT',
  mx: 'MX',
  mexico: 'MX',
  ar: 'AR',
  argentina: 'AR',
  co: 'CO',
  colombia: 'CO',
  ua: 'UA',
  ukraine: 'UA',
};

export const NON_MENA_REGION_REGEX =
  /\b(?:europe|european union|eu|north america|latin america|latam|apac|asia-pacific|oceania|southeast asia|nordics|nordic|benelux|americas|dach)\b|(?:أوروبا|اوروبا|أمريكا الشمالية)/i;

const NON_MENA_REGION_ASCII_TERMS = [
  'europe',
  'european union',
  'eu',
  'north america',
  'latin america',
  'latam',
  'apac',
  'asia-pacific',
  'oceania',
  'southeast asia',
  'nordics',
  'nordic',
  'benelux',
  'americas',
  'dach',
] as const;

const NON_MENA_REGION_ARABIC_TERMS = ['أوروبا', 'اوروبا', 'أمريكا الشمالية'] as const;

const EXTENDED_COUNTRY_ALIAS_MAP = new Map<string, string>(
  Object.entries(EXTENDED_COUNTRY_ALIASES),
);

const MULTI_WORD_COUNTRY_KEYS = Object.keys(EXTENDED_COUNTRY_ALIASES)
  .filter((k) => k.length > 2)
  .sort((a, b) => b.length - a.length);

function isAsciiWordChar(ch: string): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    ch === '_'
  );
}

function containsBoundedAsciiTerm(haystack: string, needle: string): boolean {
  let start = 0;
  while (start <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, start);
    if (idx === -1) {
      return false;
    }
    const prev = idx > 0 ? haystack.charAt(idx - 1) : '';
    const next = idx + needle.length < haystack.length ? haystack.charAt(idx + needle.length) : '';
    if (!isAsciiWordChar(prev) && !isAsciiWordChar(next)) {
      return true;
    }
    start = idx + 1;
  }
  return false;
}

export function hasNonMenaRegion(text?: string | null): boolean {
  if (!text || !text.trim()) {
    return false;
  }
  const normalized = text.toLowerCase().replace(/\s+/g, ' ').trim();
  if (NON_MENA_REGION_ASCII_TERMS.some((term) => containsBoundedAsciiTerm(normalized, term))) {
    return true;
  }
  return NON_MENA_REGION_ARABIC_TERMS.some((term) => normalized.includes(term));
}

/**
 * Extracts ISO-2 country codes mentioned in a raw location string (including multi-part labels like "Oceania, New Zealand").
 */
export function extractCountryCodesFromText(text?: string | null): string[] {
  if (!text || !text.trim()) {
    return [];
  }

  const lower = text.trim().toLowerCase();
  const found = new Set<string>();

  const direct = EXTENDED_COUNTRY_ALIAS_MAP.get(lower);
  if (direct) {
    found.add(direct);
    return Array.from(found);
  }

  const parts = lower
    .split(/[,/|;()]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const part of parts) {
    const code = EXTENDED_COUNTRY_ALIAS_MAP.get(part);
    if (code) {
      found.add(code);
    }
  }

  for (const key of MULTI_WORD_COUNTRY_KEYS) {
    if (containsBoundedAsciiTerm(lower, key)) {
      const mapped = EXTENDED_COUNTRY_ALIAS_MAP.get(key);
      if (mapped) {
        found.add(mapped);
      }
    }
  }

  return Array.from(found);
}

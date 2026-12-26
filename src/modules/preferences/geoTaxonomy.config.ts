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
  /\b(?:europe|european union|eu|north america|latin america|latam|apac|asia-pacific|oceania|southeast asia|nordics?|benelux|americas|dach)\b|(?:أوروبا|اوروبا|أمريكا\s+الشمالية)/i;

const MULTI_WORD_COUNTRY_KEYS = Object.keys(EXTENDED_COUNTRY_ALIASES)
  .filter((k) => k.length > 2)
  .sort((a, b) => b.length - a.length);

/**
 * Extracts ISO-2 country codes mentioned in a raw location string (including multi-part labels like "Oceania, New Zealand").
 */
export function extractCountryCodesFromText(text?: string | null): string[] {
  if (!text || !text.trim()) {
    return [];
  }

  const lower = text.trim().toLowerCase();
  const found = new Set<string>();

  const direct = EXTENDED_COUNTRY_ALIASES[lower];
  if (direct) {
    found.add(direct);
    return Array.from(found);
  }

  const parts = lower
    .split(/[,/|;()]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const part of parts) {
    const code = EXTENDED_COUNTRY_ALIASES[part];
    if (code) {
      found.add(code);
    }
  }

  for (const key of MULTI_WORD_COUNTRY_KEYS) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?:^|[^a-zA-Z0-9_])${escaped}(?:$|[^a-zA-Z0-9_])`, 'i').test(lower)) {
      found.add(EXTENDED_COUNTRY_ALIASES[key]);
    }
  }

  return Array.from(found);
}

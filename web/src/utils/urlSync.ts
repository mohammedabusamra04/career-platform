import type { PublicSortMode, PublicTimeWindow } from '../types/publicApi.js';

export interface JobFiltersState {
  q: string;
  spec: string;
  market: string;
  country: string;
  exp: string;
  work: string;
  window: PublicTimeWindow;
  sort: PublicSortMode;
  page: number;
}

const TIMEZONE_TO_COUNTRY: Readonly<Record<string, string>> = {
  // Palestine
  'Asia/Gaza': 'PS',
  'Asia/Hebron': 'PS',
  // Egypt
  'Africa/Cairo': 'EG',
  // Jordan
  'Asia/Amman': 'JO',
  // Gulf
  'Asia/Riyadh': 'SA',
  'Asia/Dubai': 'AE',
  'Asia/Qatar': 'QA',
  'Asia/Kuwait': 'KW',
  // Other Arab countries in COUNTRY_OPTIONS
  'Asia/Beirut': 'LB',
  'Africa/Casablanca': 'MA',
  'Africa/El_Aaiun': 'MA',
  'Africa/Tunis': 'TN',
  // Europe in COUNTRY_OPTIONS
  'Europe/Berlin': 'DE',
  'Europe/Busingen': 'DE',
  'Europe/London': 'GB',
  // USA
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Anchorage': 'US',
  'America/Detroit': 'US',
  'America/Adak': 'US',
  'Pacific/Honolulu': 'US',
  'US/Eastern': 'US',
  'US/Central': 'US',
  'US/Mountain': 'US',
  'US/Pacific': 'US',
  'US/Alaska': 'US',
  'US/Hawaii': 'US',
};

export function detectDefaultLocalCountry(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!tz) return 'PS';
    if (tz.startsWith('America/Indiana/') || tz.startsWith('America/Kentucky/')) {
      return 'US';
    }
    return TIMEZONE_TO_COUNTRY[tz] ?? 'PS';
  } catch {
    return 'PS';
  }
}

export const DEFAULT_LOCAL_COUNTRY = detectDefaultLocalCountry();

export const DEFAULT_FILTERS: JobFiltersState = {
  q: '',
  spec: '',
  market: '',
  country: '',
  exp: 'ALL',
  work: '',
  window: '7d',
  sort: 'latest',
  page: 1,
};

export function readFiltersFromUrl(search: string): JobFiltersState {
  const params = new URLSearchParams(search);
  const rawWindow = params.get('window');
  const windowVal: PublicTimeWindow =
    rawWindow === '24h' || rawWindow === '3d' || rawWindow === '7d' || rawWindow === '30d'
      ? rawWindow
      : '7d';
  const rawSort = params.get('sort');
  const sortVal: PublicSortMode = rawSort === 'best_match' ? 'best_match' : 'latest';
  const rawPage = Number(params.get('page') || '1');

  const market = params.get('market') ?? '';
  const rawCountry = params.get('country') ?? '';

  return {
    q: params.get('q') ?? '',
    spec: params.get('spec') ?? '',
    market,
    country: market === 'LOCAL' ? rawCountry || DEFAULT_LOCAL_COUNTRY : '',
    exp: params.get('exp') || 'ALL',
    work: params.get('work') ?? '',
    window: windowVal,
    sort: sortVal,
    page: Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1,
  };
}

export function writeFiltersToUrl(filters: JobFiltersState): void {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.spec) params.set('spec', filters.spec);
  if (filters.market) params.set('market', filters.market);
  if (filters.market === 'LOCAL') {
    params.set('country', filters.country || DEFAULT_LOCAL_COUNTRY);
  }
  if (filters.exp && filters.exp !== 'ALL') params.set('exp', filters.exp);
  if (filters.work) params.set('work', filters.work);
  if (filters.window !== '7d') params.set('window', filters.window);
  if (filters.sort !== 'latest') params.set('sort', filters.sort);
  if (filters.page > 1) params.set('page', String(filters.page));

  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}`;
  window.history.replaceState(null, '', nextUrl);
}

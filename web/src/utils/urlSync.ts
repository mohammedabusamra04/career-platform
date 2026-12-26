export interface JobFiltersState {
  q: string;
  spec: string;
  market: string;
  country: string;
  exp: string;
  work: string;
  window: '24h' | '3d' | '7d';
  page: number;
}

export const DEFAULT_FILTERS: JobFiltersState = {
  q: '',
  spec: '',
  market: '',
  country: '',
  exp: 'ALL',
  work: '',
  window: '7d',
  page: 1,
};

export function readFiltersFromUrl(search: string): JobFiltersState {
  const params = new URLSearchParams(search);
  const rawWindow = params.get('window');
  const windowVal =
    rawWindow === '24h' || rawWindow === '3d' || rawWindow === '7d' ? rawWindow : '7d';
  const rawPage = Number(params.get('page') || '1');

  return {
    q: params.get('q') ?? '',
    spec: params.get('spec') ?? '',
    market: params.get('market') ?? '',
    country: params.get('country') ?? '',
    exp: params.get('exp') || 'ALL',
    work: params.get('work') ?? '',
    window: windowVal,
    page: Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1,
  };
}

export function writeFiltersToUrl(filters: JobFiltersState): void {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.spec) params.set('spec', filters.spec);
  if (filters.market) params.set('market', filters.market);
  if (filters.market === 'LOCAL' && filters.country) params.set('country', filters.country);
  if (filters.exp && filters.exp !== 'ALL') params.set('exp', filters.exp);
  if (filters.work) params.set('work', filters.work);
  if (filters.window !== '7d') params.set('window', filters.window);
  if (filters.page > 1) params.set('page', String(filters.page));

  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}`;
  window.history.replaceState(null, '', nextUrl);
}

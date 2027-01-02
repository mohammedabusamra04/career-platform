export type PublicJobDateSource = 'PUBLISHED' | 'SCRAPED';

export interface PublicJobItem {
  id: string;
  title: string;
  company: string;
  source: string;
  location: string | null;
  country: string | null;
  remoteScope: string;
  primarySpecialization: string | null;
  secondarySpecialization: string | null;
  experienceLevel: string;
  workType: string;
  description: string;
  skills: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  publishedAt: string;
  dateSource?: PublicJobDateSource;
  applyPath: string;
  slugPath?: string;
}

export type PublicTimeWindow = '24h' | '3d' | '7d' | '30d';
export type PublicSortMode = 'latest' | 'best_match';

export interface PublicJobsData {
  jobs: PublicJobItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  window: PublicTimeWindow;
  canonicalQuery: string;
}

export interface TrendingStackItem {
  id: string;
  slug: string;
  labelEn: string;
  labelAr: string;
  count: number;
}

export interface PublicStatsData {
  totalActive: number;
  added24h: number;
  added7d: number;
  byWorkMode: {
    remote: number;
    hybrid: number;
    onsite: number;
  };
  trendingStacks: TrendingStackItem[];
  generatedAt: string;
}

export interface ReportBrokenLinkResult {
  accepted: boolean;
  duplicate: boolean;
  reportCount: number;
  verifiedExpired: boolean;
}

export interface PublicJobItem {
  id: string;
  title: string;
  company: string;
  source: string;
  location: string | null;
  country: string | null;
  remoteScope: string;
  primarySpecialization: string;
  secondarySpecialization: string | null;
  experienceLevel: string;
  workType: string;
  description: string;
  skills: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  publishedAt: string;
  applyPath: string;
}

export interface PublicJobsData {
  jobs: PublicJobItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  window: '24h' | '3d' | '7d';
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


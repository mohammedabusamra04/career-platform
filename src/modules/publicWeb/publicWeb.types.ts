import ms from 'ms';
import { z } from 'zod';
import { MarketScope, Specialization, WorkType } from '../../shared/types/domain.types.js';
import type { IKeyedRateLimiter } from '../delivery/tokenBucket.rateLimiter.js';
import type { JobDateSource } from '../jobs/repositories/job.repository.interface.js';

export const PUBLIC_WINDOWS = ['24h', '3d', '7d', '30d'] as const;
export type PublicTimeWindow = (typeof PUBLIC_WINDOWS)[number];

export const PUBLIC_SORT_MODES = ['latest', 'best_match'] as const;
export type PublicSortMode = (typeof PUBLIC_SORT_MODES)[number];

export const PUBLIC_WINDOW_DURATION_MS: Readonly<Record<PublicTimeWindow, number>> = {
  '24h': ms('24h'),
  '3d': ms('3d'),
  '7d': ms('7d'),
  '30d': ms('30d'),
};

export function resolvePublicWindowCutoff(
  window: PublicTimeWindow,
  nowMs: number = Date.now(),
): Date {
  return new Date(nowMs - PUBLIC_WINDOW_DURATION_MS[window]);
}

export function resolveEffectivePublicDate(
  publishedAt: Date | null | undefined,
  scrapedAt: Date,
): Date {
  return publishedAt ?? scrapedAt;
}

export function isPublicJobEligible(
  job: {
    status?: string | null;
    analysisStatus?: string | null;
    publishedAt?: Date | null;
    scrapedAt: Date;
  },
  cutoff: Date,
): boolean {
  if (job.status && job.status !== 'ACTIVE') {
    return false;
  }
  if (job.analysisStatus && job.analysisStatus !== 'READY') {
    return false;
  }
  return resolveEffectivePublicDate(job.publishedAt, job.scrapedAt).getTime() >= cutoff.getTime();
}

const PUBLIC_EXPERIENCES = ['INTERN', 'JUNIOR', 'MID', 'SENIOR', 'ALL'] as const;
const PUBLIC_WORK_TYPES = [
  WorkType.FULL_TIME,
  WorkType.PART_TIME,
  WorkType.CONTRACT,
  WorkType.INTERNSHIP,
] as const;

export const publicJobsQuerySchema = z.object({
  q: z.string().trim().max(120).optional().default(''),
  specialization: z.string().trim().optional().default(''),
  marketScope: z.string().trim().optional().default(''),
  country: z.string().trim().max(64).optional().default(''),
  experience: z.string().trim().optional().default('ALL'),
  workType: z.string().trim().optional().default(''),
  window: z.enum(PUBLIC_WINDOWS).optional().default('7d'),
  sort: z.enum(PUBLIC_SORT_MODES).optional().default('latest'),
  page: z.coerce
    .number({ message: 'page must be an integer >= 1' })
    .int({ message: 'page must be an integer >= 1' })
    .min(1, { message: 'page must be an integer >= 1' })
    .optional()
    .default(1),
  pageSize: z.coerce
    .number({ message: 'pageSize must be an integer between 1 and 50' })
    .int({ message: 'pageSize must be an integer between 1 and 50' })
    .min(1, { message: 'pageSize must be an integer between 1 and 50' })
    .max(50, { message: 'pageSize must be an integer between 1 and 50' })
    .optional()
    .default(12),
});

export type PublicJobsQueryInput = z.input<typeof publicJobsQuerySchema>;
export type ParsedPublicJobsQuery = z.infer<typeof publicJobsQuerySchema>;

export const APPROVED_PUBLIC_SPECS = new Set<string>(Object.values(Specialization));
export const APPROVED_PUBLIC_MARKETS = new Set<string>(Object.values(MarketScope));
export const APPROVED_PUBLIC_EXPERIENCES = new Set<string>(PUBLIC_EXPERIENCES);
export const APPROVED_PUBLIC_WORK_TYPES = new Set<string>(PUBLIC_WORK_TYPES);

export interface PublicJobDto {
  id: string;
  title: string;
  company: string;
  source: string;
  location: string | null;
  country: string | null;
  remoteScope: string;
  primarySpecialization: Specialization | null;
  secondarySpecialization: Specialization | null;
  experienceLevel: string;
  workType: string;
  description: string;
  skills: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  publishedAt: string;
  dateSource: JobDateSource;
  applyPath: string;
  slugPath: string;
}

export interface PublicJobsMeta {
  excludedUnknownExperienceCount: number;
  activeMarket?: 'MENA_WORLDWIDE' | MarketScope;
}

export interface PublicJobsResponse {
  jobs: PublicJobDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  window: PublicTimeWindow;
  canonicalQuery: string;
  meta?: PublicJobsMeta;
}

export interface TrendingStackStat {
  id: string;
  slug: string;
  labelEn: string;
  labelAr: string;
  count: number;
}

export interface PublicStatsResponse {
  totalActive: number;
  added24h: number;
  added7d: number;
  byWorkMode: {
    remote: number;
    hybrid: number;
    onsite: number;
  };
  trendingStacks: TrendingStackStat[];
  generatedAt: string;
}

export interface ReportBrokenLinkResponse {
  accepted: boolean;
  duplicate: boolean;
  reportCount: number;
  verifiedExpired: boolean;
}

export const reportBrokenLinkBodySchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

export interface PublicWebRateLimiters {
  jobs?: IKeyedRateLimiter;
  stats?: IKeyedRateLimiter;
  report?: IKeyedRateLimiter;
}

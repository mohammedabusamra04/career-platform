import type {
  FrameworkFilterMode,
  MarketScope,
  RegionPreference,
  Specialization,
} from '../../preferences/preference.taxonomy.js';
import type { Cache } from '../../../cache/cache.interface.js';
import type { ISentJobRepository } from '../../notifications/repositories/sentJob.repository.interface.js';
import type { IUserPreferenceRepository } from '../../preferences/repositories/userPreference.repository.interface.js';
import type { IJobRepository } from '../repositories/job.repository.interface.js';

export type JobSortOrder = 'BEST_MATCH' | 'LATEST';

export interface KeysetCursor {
  sortKey: number | string;
  jobId: string;
}

export interface JobExplorerOptions {
  page?: number;
  pageSize?: number;
  sort?: JobSortOrder;
  cursor?: string;
  excludeSentJobs?: boolean;
  bypassCache?: boolean;
  preferences?: {
    specializations: Specialization[];
    regionPreference: RegionPreference;
    targetMarkets?: MarketScope[];
    targetCountry?: string | null;
    frameworks?: string[];
    frameworkFilterMode?: FrameworkFilterMode;
    experienceLevel?: string | null;
    workType?: string | null;
    preferenceHash?: string;
  };
}

export interface IJobExplorerService {
  getJobsForUser(userId: string, options?: JobExplorerOptions): Promise<JobExplorerResult>;
}

export interface ExplorerJobItem {
  id: string;
  title: string;
  company: string;
  source?: string | null;
  url: string;
  applicationUrl?: string | null;
  location?: string | null;
  country?: string | null;
  remoteScope?: string | null;
  experienceLevel?: string | null;
  score?: number | null;
  frameworkScore?: number;
  publishedAt?: Date | null;
  primarySpecialization?: Specialization | null;
  secondarySpecialization?: Specialization | null;
}

export interface JobExplorerResult {
  hasMatches: boolean;
  totalMatches: number;
  currentPage: number;
  totalPages: number;
  pageSize: number;
  sort: JobSortOrder;
  jobs: ExplorerJobItem[];
  nextCursor?: string | null;
  prevCursor?: string | null;
  executionTimeMs: number;
}

export interface RegionQueryFilter {
  OR?: Array<Record<string, unknown>>;
}

export interface JobExplorerServiceDependencies {
  jobRepository?: IJobRepository;
  preferenceRepository?: IUserPreferenceRepository;
  sentJobRepository?: ISentJobRepository;
  cache?: Cache;
}

import type {
  JobStatus,
  JobAnalysisStatus,
  RemoteScope,
  RegionPreference,
  MarketScope,
  Specialization,
  ExperienceLevel,
  WorkType,
} from '../../../shared/types/domain.types.js';

export type JobDateSource = 'PUBLISHED' | 'SCRAPED';
export type JobLinkStatus = 'LIVE' | 'DEAD' | 'UNVERIFIED';

export interface LinkVerificationUpdateInput {
  jobId: string;
  linkStatus: JobLinkStatus;
  checkedAt: Date;
}

export interface JobEntity {
  id: string;
  deduplicationKey: string;
  semanticKey: string;
  title: string;
  company: string;
  source: string;
  url: string;
  applicationUrl: string | null;
  location: string | null;
  country: string | null;
  remoteScope: RemoteScope;
  primarySpecialization: Specialization | null;
  secondarySpecialization: Specialization | null;
  experienceLevel: ExperienceLevel;
  workType: WorkType;
  description: string;
  skills: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  publishedAt: Date;
  scrapedAt: Date;
  dateSource?: JobDateSource;
  lastSeenAt: Date;
  status: JobStatus;
  linkStatus?: JobLinkStatus;
  linkCheckedAt?: Date | null;
  analysisStatus?: JobAnalysisStatus;
  analysisAttempts?: number;
  lastAnalysisError?: string | null;
  enrichedAt?: Date | null;
  createdAt?: Date;
  sourcesSeen?: string[];
}

export interface NormalizedJobInput {
  deduplicationKey: string;
  semanticKey: string;
  title: string;
  company: string;
  source: string;
  url: string;
  applicationUrl?: string | null;
  location?: string | null;
  country?: string | null;
  remoteScope?: RemoteScope;
  primarySpecialization: Specialization | null;
  secondarySpecialization?: Specialization | null;
  experienceLevel?: ExperienceLevel;
  workType?: WorkType;
  description: string;
  skills?: string[];
  salaryMin?: number | null;
  salaryMax?: number | null;
  currency?: string | null;
  publishedAt: Date;
  scrapedAt?: Date;
  dateSource?: JobDateSource;
  lastSeenAt?: Date;
  status?: JobStatus;
  analysisStatus?: JobAnalysisStatus;
  analysisAttempts?: number;
  lastAnalysisError?: string | null;
  enrichedAt?: Date | null;
  sourcesSeen?: string[];
}

export interface JobFilter {
  specialization?: Specialization;
  primarySpecialization?: Specialization;
  secondarySpecialization?: Specialization;
  remoteScope?: RemoteScope;
  experienceLevel?: ExperienceLevel;
  workType?: WorkType;
  analysisStatus?: JobAnalysisStatus;
  publishedSince?: Date;
  limit?: number;
  offset?: number;
}

export interface ExplorerJobQuery {
  specializations: Specialization[];
  regionPreference?: RegionPreference;
  targetMarkets?: MarketScope[];
  targetCountry?: string | null;
  includeFrameworkFields?: boolean;
  publishedSince?: Date;
  excludedTitles?: string[];
  limit?: number;
}

export interface UpsertResult {
  job: JobEntity;
  isNew: boolean;
}

export interface ExistingDeduplicationMatch {
  id: string;
  deduplicationKey: string;
  semanticKey: string;
  analysisStatus: JobAnalysisStatus;
  status: JobStatus;
  primarySpecialization: Specialization | null;
  secondarySpecialization: Specialization | null;
  remoteScope: RemoteScope;
  country: string | null;
  experienceLevel: ExperienceLevel;
  workType: WorkType;
  enrichedAt: Date | null;
}

export interface JobEnrichmentCompletionInput {
  description: string;
  primarySpecialization: Specialization | null;
  secondarySpecialization: Specialization | null;
  remoteScope: RemoteScope;
  country: string | null;
  experienceLevel: ExperienceLevel;
  workType: WorkType;
  enrichedAt?: Date;
}

export interface AnalysisQueueMetrics {
  pending: number;
  processing: number;
  ready: number;
  failed: number;
}

export interface PublicJobsCursor {
  publishedAt: Date;
  id: string;
}

export interface PublicJobsRepoQuery {
  since: Date;
  specializations?: Specialization[];
  workType?: WorkType;
  limit?: number;
  pageSize?: number;
  cursor?: PublicJobsCursor;
}

export interface PublicStatsCandidateRow {
  id?: string;
  workType: WorkType;
  remoteScope: RemoteScope;
  primarySpecialization: Specialization | null;
  title: string;
  skills: string[];
  publishedAt: Date;
  scrapedAt: Date;
  status?: JobStatus;
  analysisStatus?: JobAnalysisStatus;
}

export interface SitemapJobRow {
  id: string;
  title: string;
  lastSeenAt: Date;
  enrichedAt: Date | null;
  publishedAt: Date;
}

export interface IJobRepository {
  upsertJob(jobData: NormalizedJobInput): Promise<JobEntity>;
  upsertJobWithResult(jobData: NormalizedJobInput): Promise<UpsertResult>;
  findById(id: string): Promise<JobEntity | null>;
  findByDeduplicationKey(deduplicationKey: string): Promise<JobEntity | null>;
  findBySemanticKey(semanticKey: string): Promise<JobEntity | null>;
  findExistingByKeys?(
    deduplicationKeys: string[],
    semanticKeys: string[],
  ): Promise<ExistingDeduplicationMatch[]>;
  claimPendingJobsForEnrichment?(
    limit: number,
    options?: { jobIds?: string[]; excludeJobIds?: string[]; maxAttempts?: number },
  ): Promise<JobEntity[]>;
  markJobAnalysisReady?(id: string, update: JobEnrichmentCompletionInput): Promise<JobEntity>;
  markJobAnalysisRetryOrFailed?(
    id: string,
    errorMessage: string,
    maxAttempts: number,
    options?: { markClosed?: boolean; markTerminal?: boolean },
  ): Promise<JobEntity>;
  requeueFailedAnalyses?(batchSize?: number): Promise<number>;
  getAnalysisQueueMetrics?(): Promise<AnalysisQueueMetrics>;
  count(status?: JobStatus): Promise<number>;
  findActiveJobs(filter?: JobFilter): Promise<JobEntity[]>;
  findExplorerCandidates(query: ExplorerJobQuery): Promise<JobEntity[]>;
  findActiveJobsForSpecializations?(
    specializations: Specialization[],
    limit?: number,
    options?: { includeFrameworkFields?: boolean },
  ): Promise<JobEntity[]>;
  findPublicJobsCandidates?(query: PublicJobsRepoQuery): Promise<JobEntity[]>;
  findPublicJobsCandidatesPage?(query: PublicJobsRepoQuery): Promise<JobEntity[]>;
  findPublicStatsCandidates?(since: Date): Promise<PublicStatsCandidateRow[]>;
  findPublicJobByIdOrPrefix?(token: string): Promise<JobEntity | null>;
  findActiveJobsForSitemap?(limit?: number): Promise<SitemapJobRow[]>;
  existsAny?(): Promise<boolean>;
  expireStaleJobs(retentionDays?: number, now?: Date): Promise<number>;
  markJobAsClosed(idOrDeduplicationKey: string, reason?: string): Promise<JobEntity>;
  reassignSentJobs?(fromJobIds: string[], toJobId: string): Promise<number>;
  findActiveJobIdentities?(): Promise<
    Pick<
      JobEntity,
      'id' | 'title' | 'company' | 'url' | 'applicationUrl' | 'publishedAt' | 'createdAt'
    >[]
  >;
  findActiveJobsForLinkSweep?(options: {
    since: Date;
    staleBefore?: Date;
    limit: number;
  }): Promise<JobEntity[]>;
  recordLinkVerificationResults?(
    verdicts: readonly LinkVerificationUpdateInput[],
  ): Promise<{ updated: number; expired: number }>;
  findJobsPage?(options: {
    cursorId?: string;
    limit: number;
    status?: JobStatus;
  }): Promise<JobEntity[]>;
  updateJobFingerprints?(
    updates: readonly { id: string; deduplicationKey: string; semanticKey: string }[],
  ): Promise<number>;
  markJobsClosedWithReason?(
    updates: readonly { id: string; reason: string; archivedDeduplicationKey?: string }[],
  ): Promise<number>;
  flagNonTechJobs?(flags: readonly { id: string; reasonCode: string }[]): Promise<number>;
  deleteJobsByIds?(ids: readonly string[]): Promise<number>;
  updateJobTagging?(
    updates: readonly { id: string; experienceLevel: ExperienceLevel; workType: WorkType }[],
  ): Promise<number>;
  updateStatus(id: string, status: JobStatus): Promise<JobEntity>;
}

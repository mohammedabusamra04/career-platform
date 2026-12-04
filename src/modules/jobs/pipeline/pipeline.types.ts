import type { Job, JobSearchQuery } from '../job.types.js';
import type { MatchedJob } from '../../matching/matching.service.js';
import type { JobAnalysis } from '../../matching/matching.types.js';
import type { UserPreferences } from '../../preferences/preference.types.js';

export interface JobCollector {
  collectJobs(query: JobSearchQuery): Promise<Job[]>;
}

export interface JobDeduplicator {
  deduplicate(jobs: Job[]): Promise<{
    uniqueJobs: Job[];
    duplicateJobs: Job[];
  }>;
}

export interface JobFingerprinter {
  generate(job: Job): string;
}

export interface SubscriptionReader {
  getSubscribedUsers(): Promise<number[]>;
  isSubscribed(userId: number): Promise<boolean>;
}

export interface PreferenceReader {
  getPreferences(userId: number): Promise<UserPreferences | null>;
}

export interface JobMatcher {
  analyzeJobs(jobs: Job[]): Promise<Map<string, JobAnalysis>>;
  matchJobs(
    jobs: Job[],
    preferences: UserPreferences,
    analyses: Map<string, JobAnalysis>,
  ): Promise<MatchedJob[]>;
}

export interface JobNotifier {
  sendJobs(chatId: number, matchedJobs: MatchedJob[]): Promise<void>;
}

export interface PipelineRunResult {
  subscribers: number;
  processed: number;
  notifiedWithJobs: number;
  notifiedNoMatch: number;
  skippedNoPreferences: number;
  errors: number;
  totalJobsCollected: number;
  executed?: boolean;
  skippedReason?: string;
}

export interface LastPipelineStats {
  lastRunAt: Date;
  subscribers: number;
  notifiedWithJobs: number;
  notifiedNoMatch: number;
  skippedNoPreferences: number;
  errors: number;
  totalJobsCollected: number;
}

export type UserOutcome = 'sent_jobs' | 'no_match' | 'skipped_no_preferences' | 'skipped' | 'error';

export type UserCollectionOutcome =
  | { status: 'unsubscribed' }
  | { status: 'no_preferences' }
  | { status: 'collected'; preferences: UserPreferences; liveJobs: Job[]; rawCount: number };

export interface BatchCollectionResult {
  userPreferences: Map<number, UserPreferences>;
  userJobs: Map<number, Job[]>;
  uniqueJobs: Job[];
  skippedNoPreferences: number;
  errors: number;
  totalJobsCollected: number;
}

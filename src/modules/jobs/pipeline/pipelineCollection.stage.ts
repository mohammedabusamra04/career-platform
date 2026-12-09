import type { Cache } from '../../../cache/cache.interface.js';
import logger from '../../../shared/utils/logger.js';
import type { Job } from '../job.types.js';
import type { IJobLinkVerifier } from '../job.linkVerifier.js';
import type {
  BatchCollectionResult,
  JobCollector,
  JobDeduplicator,
  JobFingerprinter,
  PreferenceReader,
  SubscriptionReader,
  UserCollectionOutcome,
} from './pipeline.types.js';

/**
 * Collects, deduplicates, and link-verifies candidate jobs per user and across subscribers.
 */
export class PipelineCollectionStage {
  constructor(
    private readonly jobCollector: JobCollector,
    private readonly deduplicator: JobDeduplicator,
    private readonly fingerprinter: JobFingerprinter,
    private readonly subscriptions: SubscriptionReader,
    private readonly preferences: PreferenceReader,
    private readonly linkVerifier: IJobLinkVerifier,
    private readonly cache: Cache,
  ) {}

  /**
   * Runs subscription check, preference lookup, collection, deduplication, and liveness check for one user.
   */
  public async collectForUser(userId: number): Promise<UserCollectionOutcome> {
    const isSubscribed = await this.subscriptions.isSubscribed(userId);
    if (!isSubscribed) {
      logger.info(`User ${userId} is not subscribed. Skipping.`);
      return { status: 'unsubscribed' };
    }

    const userPrefs = await this.preferences.getPreferences(userId);
    if (!userPrefs) {
      logger.info(`User ${userId} has no saved preferences. Skipping.`);
      return { status: 'no_preferences' };
    }

    const jobs = await this.jobCollector.collectJobs({
      jobTitle: userPrefs.jobTitle,
      workType: userPrefs.workType,
      experienceLevel: userPrefs.experienceLevel,
      location: userPrefs.location,
      skills: userPrefs.skills,
    });

    if (jobs.length === 0) {
      logger.info(`No jobs collected for user ${userId}.`);
      return { status: 'collected', preferences: userPrefs, liveJobs: [], rawCount: 0 };
    }

    const { uniqueJobs } = await this.deduplicator.deduplicate(jobs);
    if (uniqueJobs.length === 0) {
      return { status: 'collected', preferences: userPrefs, liveJobs: [], rawCount: jobs.length };
    }

    const liveJobs = await this.linkVerifier.filterLiveJobs(uniqueJobs, this.cache);
    return {
      status: 'collected',
      preferences: userPrefs,
      liveJobs,
      rawCount: jobs.length,
    };
  }

  /**
   * Collects candidate jobs across all subscribers and builds a globally deduplicated job pool.
   */
  public async collectForSubscribers(subscribers: number[]): Promise<BatchCollectionResult> {
    const userPreferences = new Map<
      number,
      import('../../preferences/preference.types.js').UserPreferences
    >();
    const userJobs = new Map<number, Job[]>();
    const uniqueJobsMap = new Map<string, Job>();
    let skippedNoPreferences = 0;
    let errors = 0;
    let totalJobsCollected = 0;

    for (const userId of subscribers) {
      try {
        const outcome = await this.collectForUser(userId);
        if (outcome.status === 'unsubscribed') continue;

        if (outcome.status === 'no_preferences') {
          skippedNoPreferences += 1;
          continue;
        }

        totalJobsCollected += outcome.rawCount;
        userPreferences.set(userId, outcome.preferences);
        userJobs.set(userId, outcome.liveJobs);

        for (const job of outcome.liveJobs) {
          const fingerprint = this.fingerprinter.generate(job);
          if (!uniqueJobsMap.has(fingerprint)) {
            uniqueJobsMap.set(fingerprint, job);
          }
        }
      } catch (error) {
        errors += 1;
        logger.error(
          `Failed to collect jobs for user ${userId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    return {
      userPreferences,
      userJobs,
      uniqueJobs: Array.from(uniqueJobsMap.values()),
      skippedNoPreferences,
      errors,
      totalJobsCollected,
    };
  }
}

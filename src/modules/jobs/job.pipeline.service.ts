import type { Cache } from '../../cache/cache.interface.js';
import logger from '../../shared/utils/logger.js';
import {
  JOB_PIPELINE_ADVISORY_LOCK_ID,
  type IAdvisoryLockService,
} from '../../shared/database/advisoryLock.service.js';
import type { Job } from './job.types.js';
import { type IJobLinkVerifier, jobLinkVerifier } from './job.linkVerifier.js';
import type { JobAnalysis } from '../matching/matching.types.js';
import type { UserPreferences } from '../preferences/preference.types.js';
import {
  type JobCollector,
  type JobDeduplicator,
  type JobFingerprinter,
  type JobMatcher,
  type JobNotifier,
  type LastPipelineStats,
  type PipelineRunResult,
  type PreferenceReader,
  type SubscriptionReader,
  type UserOutcome,
} from './pipeline/pipeline.types.js';
import { PipelineCollectionStage } from './pipeline/pipelineCollection.stage.js';
import { PipelineCacheStage } from './pipeline/pipelineCache.stage.js';
import { PipelineMatchStage } from './pipeline/pipelineMatch.stage.js';
import {
  PipelineDispatchStage,
  balanceMatchesBySource,
} from './pipeline/pipelineDispatch.stage.js';

export { balanceMatchesBySource };
export type { LastPipelineStats, PipelineRunResult, UserOutcome };

/**
 * Orchestrates the Collect -> Cache -> Match -> Dispatch job pipeline across subscribers or per user.
 */
export class JobPipelineService {
  private lastStats: LastPipelineStats | null = null;
  private readonly collectionStage: PipelineCollectionStage;
  private readonly cacheStage: PipelineCacheStage;
  private readonly matchStage: PipelineMatchStage;
  private readonly dispatchStage: PipelineDispatchStage;

  constructor(
    jobCollectionService: JobCollector,
    deduplicationService: JobDeduplicator,
    fingerprintService: JobFingerprinter,
    cache: Cache,
    private readonly subscriptionService: SubscriptionReader,
    preferenceService: PreferenceReader,
    matchingService: JobMatcher,
    notificationService: JobNotifier,
    private readonly advisoryLock?: IAdvisoryLockService,
    linkVerifier: IJobLinkVerifier = jobLinkVerifier,
  ) {
    this.collectionStage = new PipelineCollectionStage(
      jobCollectionService,
      deduplicationService,
      fingerprintService,
      subscriptionService,
      preferenceService,
      linkVerifier,
      cache,
    );
    this.cacheStage = new PipelineCacheStage(cache, fingerprintService);
    this.matchStage = new PipelineMatchStage(matchingService);
    this.dispatchStage = new PipelineDispatchStage(this.cacheStage, notificationService);
  }

  public getLastStats(): LastPipelineStats | null {
    return this.lastStats;
  }

  /**
   * Executes the full scheduled pipeline across all subscribed users under an advisory lock.
   */
  public async run(options?: { force?: boolean }): Promise<PipelineRunResult> {
    let acquired = false;
    if (this.advisoryLock) {
      acquired = await this.advisoryLock.tryAcquire(JOB_PIPELINE_ADVISORY_LOCK_ID);
      if (!acquired && !options?.force) {
        logger.warn('Pipeline already running in another process');
        return {
          subscribers: 0,
          processed: 0,
          notifiedWithJobs: 0,
          notifiedNoMatch: 0,
          skippedNoPreferences: 0,
          errors: 0,
          totalJobsCollected: 0,
          executed: false,
          skippedReason: 'Pipeline already running in another process',
        };
      }
    }

    try {
      const subscribers = await this.subscriptionService.getSubscribedUsers();
      logger.info(`Job pipeline started. Found ${subscribers.length} subscribed users.`);

      const collection = await this.collectionStage.collectForSubscribers(subscribers);
      logger.info(
        `Collected ${collection.totalJobsCollected} jobs. Found ${collection.uniqueJobs.length} unique jobs across all users.`,
      );

      await this.cacheStage.cacheJobs(collection.uniqueJobs);
      const analyses = await this.matchStage.analyzeUniqueJobs(collection.uniqueJobs);
      logger.info(
        `AI analysis completed. ${analyses.size}/${collection.uniqueJobs.length} jobs have analysis data.`,
      );

      const result: PipelineRunResult = {
        subscribers: subscribers.length,
        processed: subscribers.length,
        notifiedWithJobs: 0,
        notifiedNoMatch: 0,
        skippedNoPreferences: collection.skippedNoPreferences,
        errors: collection.errors,
        totalJobsCollected: collection.totalJobsCollected,
        executed: true,
      };

      for (const userId of subscribers) {
        const preferences = collection.userPreferences.get(userId);
        if (!preferences) continue;

        try {
          const jobs = collection.userJobs.get(userId) ?? [];
          const outcome = await this.matchAndDispatchUser(userId, jobs, preferences, analyses, {
            balanceSource: true,
          });
          if (outcome === 'sent_jobs') {
            result.notifiedWithJobs += 1;
          } else {
            result.notifiedNoMatch += 1;
          }
        } catch (error) {
          result.errors += 1;
          logger.error(
            `Failed to process user ${userId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }

      this.lastStats = {
        lastRunAt: new Date(),
        subscribers: result.subscribers,
        notifiedWithJobs: result.notifiedWithJobs,
        notifiedNoMatch: result.notifiedNoMatch,
        skippedNoPreferences: result.skippedNoPreferences,
        errors: result.errors,
        totalJobsCollected: result.totalJobsCollected,
      };

      logger.info(
        `Job pipeline finished. subscribers=${result.subscribers}, processed=${result.processed}, notifiedWithJobs=${result.notifiedWithJobs}, notifiedNoMatch=${result.notifiedNoMatch}, skippedNoPrefs=${result.skippedNoPreferences}, errors=${result.errors}, totalJobsCollected=${result.totalJobsCollected}`,
      );

      return result;
    } finally {
      if (acquired && this.advisoryLock) {
        await this.advisoryLock.release(JOB_PIPELINE_ADVISORY_LOCK_ID);
      }
    }
  }

  /**
   * Executes the unified Collect -> Cache -> Match -> Dispatch flow for a single user.
   */
  public async runForUser(userId: number): Promise<UserOutcome> {
    try {
      const outcome = await this.collectionStage.collectForUser(userId);
      if (outcome.status === 'unsubscribed') return 'skipped';
      if (outcome.status === 'no_preferences') return 'skipped_no_preferences';

      if (outcome.liveJobs.length === 0) {
        await this.dispatchStage.notifyNoMatch(userId);
        return 'no_match';
      }

      await this.cacheStage.cacheJobs(outcome.liveJobs);
      const analyses = await this.matchStage.analyzeUniqueJobs(outcome.liveJobs);

      return await this.matchAndDispatchUser(
        userId,
        outcome.liveJobs,
        outcome.preferences,
        analyses,
        { balanceSource: false },
      );
    } catch (error) {
      logger.error(
        `Failed to process job pipeline for user ${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return 'error';
    }
  }

  private async matchAndDispatchUser(
    userId: number,
    jobs: Job[],
    preferences: UserPreferences,
    analyses: Map<string, JobAnalysis>,
    options: { balanceSource: boolean },
  ): Promise<'sent_jobs' | 'no_match'> {
    if (jobs.length === 0) {
      logger.info(`No jobs available for user ${userId}. Sending no-match notification.`);
      await this.dispatchStage.notifyNoMatch(userId);
      return 'no_match';
    }

    const qualityMatches = await this.matchStage.matchQualityJobs(jobs, preferences, analyses);
    return this.dispatchStage.deliverMatches(userId, qualityMatches, options);
  }
}

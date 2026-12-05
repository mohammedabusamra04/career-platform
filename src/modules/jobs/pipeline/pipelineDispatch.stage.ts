import logger from '../../../shared/utils/logger.js';
import type { MatchedJob } from '../../matching/matching.service.js';
import { MAX_DIGEST_TOTAL_JOBS } from '../../notifications/telegram/digestCard.formatter.js';
import type { UserPreferences } from '../../preferences/preference.types.js';
import type { Job } from '../job.types.js';
import type { PipelineCacheStage, UserMatchBatch } from './pipelineCache.stage.js';
import type { JobNotifier } from './pipeline.types.js';

const DEFAULT_DISPATCH_CHUNK_SIZE = 50;

export interface BatchDispatchTotals {
  notifiedWithJobs: number;
  notifiedNoMatch: number;
  errors: number;
}

/**
 * Enforces fair source diversity so that no single source (e.g. Jooble or Adzuna)
 * monopolizes the digest, ensuring balanced representation across all platforms.
 */
export function balanceMatchesBySource(
  matches: MatchedJob[],
  maxTotal: number = MAX_DIGEST_TOTAL_JOBS,
  maxPerSource: number = 4,
): MatchedJob[] {
  const selected: MatchedJob[] = [];
  const sourceCount = new Map<string, number>();
  const remaining: MatchedJob[] = [];

  for (const match of matches) {
    const source = match.job.source || 'other';
    const count = sourceCount.get(source) || 0;
    if (count < maxPerSource && selected.length < maxTotal) {
      selected.push(match);
      sourceCount.set(source, count + 1);
    } else {
      remaining.push(match);
    }
  }

  while (selected.length < maxTotal && remaining.length > 0) {
    selected.push(remaining.shift()!);
  }

  return selected;
}

/**
 * Handles deduplicated notification dispatch and batched sent-state recording.
 */
export class PipelineDispatchStage {
  constructor(
    private readonly cacheStage: PipelineCacheStage,
    private readonly notifier: JobNotifier,
  ) {}

  /**
   * Sends an empty-match notification when no candidate jobs are available.
   */
  public async notifyNoMatch(userId: number): Promise<void> {
    await this.notifier.sendJobs(userId, []);
  }

  /**
   * Filters previously sent matches, optionally balances sources, notifies a single user, and caches sent items.
   */
  public async deliverMatches(
    userId: number,
    qualityMatches: MatchedJob[],
    options?: { balanceSource?: boolean },
  ): Promise<'sent_jobs' | 'no_match'> {
    if (qualityMatches.length === 0) {
      await this.notifyNoMatch(userId);
      return 'no_match';
    }

    const unsentMatches = await this.cacheStage.filterUnsentMatches(userId, qualityMatches);
    if (unsentMatches.length === 0) {
      logger.info(
        `All ${qualityMatches.length} matching jobs were already sent to user ${userId} previously.`,
      );
      return 'no_match';
    }

    const jobsToNotify = options?.balanceSource
      ? balanceMatchesBySource(unsentMatches, MAX_DIGEST_TOTAL_JOBS, 4)
      : unsentMatches.slice(0, MAX_DIGEST_TOTAL_JOBS);

    logger.info(
      `Sending ${jobsToNotify.length} of ${unsentMatches.length} new matched jobs to user ${userId}.`,
    );

    await this.notifier.sendJobs(userId, jobsToNotify);
    await this.cacheStage.recordSentMatches(userId, jobsToNotify);

    return 'sent_jobs';
  }

  /**
   * Processes subscribed users in chunks, batching Redis sent-job reads (MGET) and writes (pipeline MSET).
   */
  public async deliverSubscribersChunked(
    subscribers: number[],
    userPreferences: Map<number, UserPreferences>,
    userJobs: Map<number, Job[]>,
    matchQualityJobs: (jobs: Job[], preferences: UserPreferences) => Promise<MatchedJob[]>,
    chunkSize: number = DEFAULT_DISPATCH_CHUNK_SIZE,
  ): Promise<BatchDispatchTotals> {
    const totals: BatchDispatchTotals = { notifiedWithJobs: 0, notifiedNoMatch: 0, errors: 0 };

    for (let i = 0; i < subscribers.length; i += chunkSize) {
      const chunkUserIds = subscribers.slice(i, i + chunkSize);
      const candidates: UserMatchBatch[] = [];

      for (const userId of chunkUserIds) {
        const preferences = userPreferences.get(userId);
        if (!preferences) continue;

        try {
          const jobs = userJobs.get(userId) ?? [];
          if (jobs.length === 0) {
            logger.info(`No jobs available for user ${userId}. Sending no-match notification.`);
            await this.notifyNoMatch(userId);
            totals.notifiedNoMatch += 1;
            continue;
          }

          const qualityMatches = await matchQualityJobs(jobs, preferences);
          if (qualityMatches.length === 0) {
            await this.notifyNoMatch(userId);
            totals.notifiedNoMatch += 1;
            continue;
          }

          candidates.push({ userId, matches: qualityMatches });
        } catch (error) {
          totals.errors += 1;
          logger.error(
            `Failed to process user ${userId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }

      if (candidates.length === 0) continue;

      const unsentByUser = await this.cacheStage.filterUnsentMatchesBatch(candidates);
      const deliveredInChunk: UserMatchBatch[] = [];

      for (const { userId, matches } of candidates) {
        try {
          const unsentMatches = unsentByUser.get(userId) ?? [];
          if (unsentMatches.length === 0) {
            logger.info(
              `All ${matches.length} matching jobs were already sent to user ${userId} previously.`,
            );
            totals.notifiedNoMatch += 1;
            continue;
          }

          const jobsToNotify = balanceMatchesBySource(unsentMatches, MAX_DIGEST_TOTAL_JOBS, 4);
          logger.info(
            `Sending ${jobsToNotify.length} of ${unsentMatches.length} new matched jobs to user ${userId}.`,
          );

          await this.notifier.sendJobs(userId, jobsToNotify);
          deliveredInChunk.push({ userId, matches: jobsToNotify });
          totals.notifiedWithJobs += 1;
        } catch (error) {
          totals.errors += 1;
          logger.error(
            `Failed to process user ${userId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }

      if (deliveredInChunk.length > 0) {
        await this.cacheStage.recordSentMatchesBatch(deliveredInChunk);
      }
    }

    return totals;
  }
}

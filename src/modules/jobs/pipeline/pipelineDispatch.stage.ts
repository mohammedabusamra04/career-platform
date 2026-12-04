import logger from '../../../shared/utils/logger.js';
import type { MatchedJob } from '../../matching/matching.service.js';
import { MAX_DIGEST_TOTAL_JOBS } from '../../notifications/telegram/digestCard.formatter.js';
import type { PipelineCacheStage } from './pipelineCache.stage.js';
import type { JobNotifier } from './pipeline.types.js';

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
 * Handles deduplicated notification dispatch and sent-state recording per user.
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
   * Filters previously sent matches, optionally balances sources, notifies the user, and caches sent items.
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
}

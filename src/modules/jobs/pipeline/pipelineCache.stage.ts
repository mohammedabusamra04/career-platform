import type { Cache } from '../../../cache/cache.interface.js';
import { cacheKeys } from '../../../cache/cache.keys.js';
import { CACHE_TTL } from '../../../cache/cache.ttl.js';
import type { MatchedJob } from '../../matching/matching.service.js';
import type { Job } from '../job.types.js';
import type { JobFingerprinter } from './pipeline.types.js';

/**
 * Handles caching collected jobs and tracking per-user sent job fingerprints.
 */
export class PipelineCacheStage {
  constructor(
    private readonly cache: Cache,
    private readonly fingerprinter: JobFingerprinter,
  ) {}

  /**
   * Stores unique job entries in cache keyed by their fingerprint.
   */
  public async cacheJobs(jobs: Job[]): Promise<void> {
    if (jobs.length === 0) {
      return;
    }

    await Promise.all(
      jobs.map(async (job) => {
        const fingerprint = this.fingerprinter.generate(job);
        await this.cache.set(cacheKeys.job(fingerprint), job, CACHE_TTL.JOB);
      }),
    );
  }

  /**
   * Filters out matches that have already been delivered to the given user.
   */
  public async filterUnsentMatches(userId: number, matches: MatchedJob[]): Promise<MatchedJob[]> {
    const checks = await Promise.all(
      matches.map(async (match) => {
        const fingerprint = this.fingerprinter.generate(match.job);
        const sentKey = cacheKeys.userSentJob(userId, fingerprint);
        const alreadySent = await this.cache.get(sentKey);

        return {
          match,
          alreadySent: alreadySent !== null && alreadySent !== undefined,
        };
      }),
    );

    return checks.filter((item) => !item.alreadySent).map((item) => item.match);
  }

  /**
   * Marks delivered matches in cache to prevent duplicate future notifications.
   */
  public async recordSentMatches(userId: number, matches: MatchedJob[]): Promise<void> {
    await Promise.all(
      matches.map(async (match) => {
        const fingerprint = this.fingerprinter.generate(match.job);
        const sentKey = cacheKeys.userSentJob(userId, fingerprint);

        await this.cache.set(
          sentKey,
          {
            sentAt: new Date().toISOString(),
            jobTitle: match.job.title,
            company: match.job.company,
          },
          CACHE_TTL.SENT_JOB,
        );
      }),
    );
  }
}

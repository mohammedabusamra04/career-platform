import type { Cache, CacheSetEntry } from '../../../cache/cache.interface.js';
import { cacheKeys } from '../../../cache/cache.keys.js';
import { CACHE_TTL } from '../../../cache/cache.ttl.js';
import type { MatchedJob } from '../../matching/matching.service.js';
import type { Job } from '../job.types.js';
import type { JobFingerprinter } from './pipeline.types.js';

export interface UserMatchBatch {
  userId: number;
  matches: MatchedJob[];
}

interface SentJobRecord {
  sentAt: string;
  jobTitle: string;
  company: string;
}

/**
 * Handles batched caching of collected jobs and per-user sent job fingerprints.
 */
export class PipelineCacheStage {
  constructor(
    private readonly cache: Cache,
    private readonly fingerprinter: JobFingerprinter,
  ) {}

  /**
   * Stores unique job entries in cache using a single batched mset pipeline call.
   */
  public async cacheJobs(jobs: Job[]): Promise<void> {
    if (jobs.length === 0) {
      return;
    }

    const entries: CacheSetEntry<Job>[] = jobs.map((job) => ({
      key: cacheKeys.job(this.fingerprinter.generate(job)),
      value: job,
      ttl: CACHE_TTL.JOB,
    }));

    await this.cache.mset(entries);
  }

  /**
   * Filters out matches that have already been delivered to a single user via batched mget.
   */
  public async filterUnsentMatches(userId: number, matches: MatchedJob[]): Promise<MatchedJob[]> {
    if (matches.length === 0) {
      return [];
    }

    const filtered = await this.filterUnsentMatchesBatch([{ userId, matches }]);
    return filtered.get(userId) ?? [];
  }

  /**
   * Filters unsent matches across a chunk of users using a single batched cache.mget call.
   */
  public async filterUnsentMatchesBatch(
    userBatches: ReadonlyArray<UserMatchBatch>,
  ): Promise<Map<number, MatchedJob[]>> {
    const result = new Map<number, MatchedJob[]>();
    const flatItems: Array<{ userId: number; match: MatchedJob; key: string }> = [];

    for (const batch of userBatches) {
      result.set(batch.userId, []);
      for (const match of batch.matches) {
        const fingerprint = this.fingerprinter.generate(match.job);
        flatItems.push({
          userId: batch.userId,
          match,
          key: cacheKeys.userSentJob(batch.userId, fingerprint),
        });
      }
    }

    if (flatItems.length === 0) {
      return result;
    }

    const cachedValues = await this.cache.mget<unknown>(flatItems.map((item) => item.key));

    for (let i = 0; i < flatItems.length; i++) {
      const cached = cachedValues[i];
      if (cached === null || cached === undefined) {
        result.get(flatItems[i].userId)!.push(flatItems[i].match);
      }
    }

    return result;
  }

  /**
   * Marks delivered matches in cache for a single user via batched mset.
   */
  public async recordSentMatches(userId: number, matches: MatchedJob[]): Promise<void> {
    if (matches.length === 0) {
      return;
    }

    await this.recordSentMatchesBatch([{ userId, matches }]);
  }

  /**
   * Marks delivered matches across a chunk of users using a single batched cache.mset call.
   */
  public async recordSentMatchesBatch(userBatches: ReadonlyArray<UserMatchBatch>): Promise<void> {
    const sentAt = new Date().toISOString();
    const entries: CacheSetEntry<SentJobRecord>[] = [];

    for (const batch of userBatches) {
      for (const match of batch.matches) {
        const fingerprint = this.fingerprinter.generate(match.job);
        entries.push({
          key: cacheKeys.userSentJob(batch.userId, fingerprint),
          value: {
            sentAt,
            jobTitle: match.job.title,
            company: match.job.company,
          },
          ttl: CACHE_TTL.SENT_JOB,
        });
      }
    }

    if (entries.length === 0) {
      return;
    }

    await this.cache.mset(entries);
  }
}

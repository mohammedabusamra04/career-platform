import { cacheKeys } from '../../../cache/cache.keys.js';
import logger from '../../../shared/utils/logger.js';

export interface RedisEnrichmentQueueClient {
  isOpen?: boolean;
  rPush(key: string, element: string | string[]): Promise<number>;
  lPop(key: string): Promise<string | null>;
  sAdd(key: string, members: string | string[]): Promise<number>;
  sRem(key: string, members: string | string[]): Promise<number>;
  lLen(key: string): Promise<number>;
}

export interface IJobEnrichmentQueue {
  enqueue(jobIds: string[]): Promise<number>;
  dequeueBatch(limit: number, excludeJobIds?: Set<string>): Promise<string[]>;
  size(): Promise<number>;
}

/**
 * Dual-mode job enrichment queue backed by Redis lists/sets when Redis is connected,
 * with automatic graceful fallback to in-memory/PostgreSQL PENDING polling when offline.
 */
export class JobEnrichmentQueue implements IJobEnrichmentQueue {
  private readonly listKey = cacheKeys.enrichmentQueueList();
  private readonly setKey = cacheKeys.enrichmentQueueSet();
  private readonly memoryQueue: string[] = [];
  private readonly memoryQueuedSet = new Set<string>();

  constructor(private readonly redis?: RedisEnrichmentQueueClient | null) {}

  private isRedisReady(): boolean {
    return Boolean(this.redis && this.redis.isOpen !== false);
  }

  public async enqueue(jobIds: string[]): Promise<number> {
    const cleanIds = jobIds.map((id) => id.trim()).filter(Boolean);
    if (cleanIds.length === 0) {
      return 0;
    }

    if (this.isRedisReady() && this.redis) {
      try {
        let added = 0;
        for (const id of cleanIds) {
          const inserted = await this.redis.sAdd(this.setKey, id);
          if (inserted > 0) {
            await this.redis.rPush(this.listKey, id);
            added++;
          }
        }
        return added;
      } catch (err: unknown) {
        logger.debug(
          `[JobEnrichmentQueue] Redis enqueue fallback to memory: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    let added = 0;
    for (const id of cleanIds) {
      if (!this.memoryQueuedSet.has(id)) {
        this.memoryQueuedSet.add(id);
        this.memoryQueue.push(id);
        added++;
      }
    }
    return added;
  }

  public async dequeueBatch(limit: number, excludeJobIds?: Set<string>): Promise<string[]> {
    if (limit <= 0) {
      return [];
    }

    if (this.isRedisReady() && this.redis) {
      try {
        const picked: string[] = [];
        const skipped: string[] = [];
        const maxPop = limit * 3;

        for (let i = 0; i < maxPop && picked.length < limit; i++) {
          const id = await this.redis.lPop(this.listKey);
          if (!id) break;
          if (excludeJobIds?.has(id)) {
            skipped.push(id);
            continue;
          }
          await this.redis.sRem(this.setKey, id);
          picked.push(id);
        }

        if (skipped.length > 0) {
          await this.redis.rPush(this.listKey, skipped);
        }

        if (picked.length > 0) {
          return picked;
        }
      } catch (err: unknown) {
        logger.debug(
          `[JobEnrichmentQueue] Redis dequeue fallback to memory/DB: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    const picked: string[] = [];
    const deferred: string[] = [];
    while (this.memoryQueue.length > 0 && picked.length < limit) {
      const id = this.memoryQueue.shift()!;
      if (excludeJobIds?.has(id)) {
        deferred.push(id);
        continue;
      }
      this.memoryQueuedSet.delete(id);
      picked.push(id);
    }
    if (deferred.length > 0) {
      this.memoryQueue.push(...deferred);
    }

    return picked;
  }

  public async size(): Promise<number> {
    if (this.isRedisReady() && this.redis) {
      try {
        return await this.redis.lLen(this.listKey);
      } catch (err: unknown) {
        logger.debug(
          `[JobEnrichmentQueue] Redis lLen fallback: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
    return this.memoryQueue.length;
  }
}

import type { RedisClientType } from 'redis';

import type { Cache, CacheSetEntry } from './cache.interface.js';
import { InMemoryCache } from './inMemory.cache.js';

import logger from '../shared/utils/logger.js';

const DEFAULT_BATCH_CHUNK_SIZE = 500;

interface PipelineLike {
  set(key: string, value: string, options?: { EX?: number }): unknown;
  execAsPipeline?: () => Promise<unknown>;
  exec: () => Promise<unknown>;
}

export class RedisAdapter implements Cache {
  constructor(
    private readonly client: RedisClientType,
    private readonly fallbackCache: Cache = new InMemoryCache(),
    private readonly batchChunkSize: number = DEFAULT_BATCH_CHUNK_SIZE,
  ) {}

  async set<T>(key: string, value: T, ttl?: number): Promise<void> {
    await this.withFallback(
      `SET for key "${key}"`,
      async () => {
        const data = JSON.stringify(value);
        if (ttl !== undefined) {
          await this.client.set(key, data, { EX: ttl });
          return;
        }
        await this.client.set(key, data);
      },
      () => this.fallbackCache.set(key, value, ttl),
    );
  }

  async get<T>(key: string): Promise<T | null> {
    return this.withFallback(
      `GET for key "${key}"`,
      async () => {
        const data = await this.client.get(key);
        return data ? (JSON.parse(data) as T) : null;
      },
      () => this.fallbackCache.get<T>(key),
    );
  }

  async setIfNotExists<T>(key: string, value: T, ttl?: number): Promise<boolean> {
    return this.withFallback(
      `SET NX for key "${key}"`,
      async () => {
        const data = JSON.stringify(value);
        const options = ttl !== undefined ? { NX: true, EX: ttl } : { NX: true };
        const result = await this.client.set(key, data, options);
        return result === 'OK';
      },
      () => this.fallbackCache.setIfNotExists(key, value, ttl),
    );
  }

  async delete(key: string): Promise<void> {
    await this.withFallback(
      `DELETE for key "${key}"`,
      async () => {
        await this.client.del(key);
      },
      () => this.fallbackCache.delete(key),
    );
  }

  async mget<T>(keys: string[]): Promise<(T | null)[]> {
    if (keys.length === 0) {
      return [];
    }

    return this.withFallback(
      `MGET for ${keys.length} keys`,
      async () => {
        const results: (T | null)[] = [];

        for (let i = 0; i < keys.length; i += this.batchChunkSize) {
          const chunk = keys.slice(i, i + this.batchChunkSize);
          const rawValues = await this.client.mGet(chunk);

          for (let idx = 0; idx < chunk.length; idx++) {
            results.push(this.parseJsonEntry<T>(chunk[idx], rawValues[idx]));
          }
        }

        return results;
      },
      () => this.fallbackCache.mget<T>(keys),
    );
  }

  async mset<T>(entries: ReadonlyArray<CacheSetEntry<T>>): Promise<void> {
    if (entries.length === 0) {
      return;
    }

    await this.withFallback(
      `MSET pipeline for ${entries.length} keys`,
      async () => {
        for (let i = 0; i < entries.length; i += this.batchChunkSize) {
          const chunk = entries.slice(i, i + this.batchChunkSize);
          const pipeline = this.client.multi() as unknown as PipelineLike;

          for (const entry of chunk) {
            const data = JSON.stringify(entry.value);
            if (entry.ttl !== undefined) {
              pipeline.set(entry.key, data, { EX: entry.ttl });
            } else {
              pipeline.set(entry.key, data);
            }
          }

          if (typeof pipeline.execAsPipeline === 'function') {
            await pipeline.execAsPipeline();
          } else {
            await pipeline.exec();
          }
        }
      },
      () => this.fallbackCache.mset(entries),
    );
  }

  private async withFallback<R>(
    operation: string,
    redisAction: () => Promise<R>,
    fallbackAction: () => Promise<R>,
  ): Promise<R> {
    if (this.client.isReady === false) {
      return fallbackAction();
    }

    try {
      return await redisAction();
    } catch (error) {
      logger.warn(
        `⚠️ Redis ${operation} degraded: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
      return fallbackAction();
    }
  }

  private parseJsonEntry<T>(key: string, raw: string | null | undefined): T | null {
    if (!raw) {
      return null;
    }

    try {
      return JSON.parse(raw) as T;
    } catch (error) {
      logger.warn(
        `⚠️ Redis MGET JSON parse failed for key "${key}": ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
      return null;
    }
  }
}

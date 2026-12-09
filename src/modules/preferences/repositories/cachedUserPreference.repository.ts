import type { Cache } from '../../../cache/cache.interface.js';
import { cacheKeys } from '../../../cache/cache.keys.js';
import { CACHE_TTL } from '../../../cache/cache.ttl.js';
import { RedisAdapter } from '../../../cache/redis.adapter.js';
import redisClient from '../../../config/redis.js';
import type { UserPreferenceInput } from '../preference.schema.js';
import {
  PrismaUserPreferenceRepository,
  userPreferenceRepository,
} from './prismaUserPreference.repository.js';
import type {
  IUserPreferenceRepository,
  UserPreferenceEntity,
  UserPreferenceGroup,
} from './userPreference.repository.interface.js';

/**
 * Caching decorator over IUserPreferenceRepository.
 * Caches per-user preference lookups in Redis with a short TTL and invalidates on updates/deletes.
 */
export class CachedUserPreferenceRepository implements IUserPreferenceRepository {
  constructor(
    private readonly inner: IUserPreferenceRepository = new PrismaUserPreferenceRepository(),
    private readonly cache: Cache = new RedisAdapter(redisClient),
    private readonly ttlSeconds: number = CACHE_TTL.USER_PREFERENCE,
  ) {}

  public async savePreferences(
    userId: string,
    data: UserPreferenceInput,
  ): Promise<UserPreferenceEntity> {
    const saved = await this.inner.savePreferences(userId, data);
    await this.cache.delete(cacheKeys.userPreference(userId));
    return saved;
  }

  public async findByUserId(userId: string): Promise<UserPreferenceEntity | null> {
    const cacheKey = cacheKeys.userPreference(userId);
    const cached = await this.cache.get<UserPreferenceEntity>(cacheKey);

    if (cached) {
      return {
        ...cached,
        updatedAt: new Date(cached.updatedAt),
      };
    }

    const entity = await this.inner.findByUserId(userId);
    if (entity) {
      await this.cache.set(cacheKey, entity, this.ttlSeconds);
    }

    return entity;
  }

  public async findByPreferenceHash(preferenceHash: string): Promise<UserPreferenceEntity[]> {
    return this.inner.findByPreferenceHash(preferenceHash);
  }

  public async findEquivalenceGroups(options?: {
    eligibleOnly?: boolean;
    now?: Date;
  }): Promise<Map<string, UserPreferenceGroup>> {
    return this.inner.findEquivalenceGroups(options);
  }

  public async deleteByUserId(userId: string): Promise<void> {
    await this.inner.deleteByUserId(userId);
    await this.cache.delete(cacheKeys.userPreference(userId));
  }

  public async count(): Promise<number> {
    if (typeof this.inner.count === 'function') {
      return this.inner.count();
    }
    return 0;
  }

  public async existsAny(): Promise<boolean> {
    if (typeof this.inner.existsAny === 'function') {
      return this.inner.existsAny();
    }
    return false;
  }
}

export const cachedUserPreferenceRepository = new CachedUserPreferenceRepository(
  userPreferenceRepository,
  new RedisAdapter(redisClient),
);

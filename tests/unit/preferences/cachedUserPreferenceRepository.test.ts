import { describe, it, expect, vi, beforeEach } from 'vitest';
import ms from 'ms';
import type { Cache } from '../../../src/cache/cache.interface.js';
import { cacheKeys } from '../../../src/cache/cache.keys.js';
import { CACHE_TTL } from '../../../src/cache/cache.ttl.js';
import { CachedUserPreferenceRepository } from '../../../src/modules/preferences/repositories/cachedUserPreference.repository.js';
import type {
  IUserPreferenceRepository,
  UserPreferenceEntity,
} from '../../../src/modules/preferences/repositories/userPreference.repository.interface.js';
import {
  Specialization,
  RegionPreference,
} from '../../../src/modules/preferences/preference.taxonomy.js';

describe('CachedUserPreferenceRepository (TASK-52)', () => {
  let innerRepo: IUserPreferenceRepository;
  let mockCache: Cache;
  let cachedRepo: CachedUserPreferenceRepository;
  let backingStore: Map<string, string>;

  const sampleEntity: UserPreferenceEntity = {
    id: 'pref-1',
    userId: 'user-1',
    specializations: [Specialization.BACKEND],
    regionPreference: RegionPreference.BOTH,
    experienceLevel: 'SENIOR',
    workType: 'FULL_TIME',
    preferenceHash: 'hash-abc',
    updatedAt: new Date('2026-12-01T10:00:00Z'),
  };

  beforeEach(() => {
    backingStore = new Map<string, string>();
    innerRepo = {
      savePreferences: vi.fn().mockResolvedValue(sampleEntity),
      findByUserId: vi.fn().mockResolvedValue(sampleEntity),
      findByPreferenceHash: vi.fn().mockResolvedValue([sampleEntity]),
      findEquivalenceGroups: vi.fn().mockResolvedValue(new Map()),
      deleteByUserId: vi.fn().mockResolvedValue(undefined),
    };

    mockCache = {
      set: vi.fn(async (key, val) => {
        backingStore.set(key, JSON.stringify(val));
      }),
      setIfNotExists: vi.fn().mockResolvedValue(true),
      get: vi.fn(async (key) => {
        const raw = backingStore.get(key);
        return raw ? JSON.parse(raw) : null;
      }),
      delete: vi.fn(async (key) => {
        backingStore.delete(key);
      }),
      mget: vi.fn(async (keys: string[]) =>
        keys.map((key) => {
          const raw = backingStore.get(key);
          return raw ? JSON.parse(raw) : null;
        }),
      ),
      mset: vi.fn(async (entries) => {
        for (const entry of entries) {
          backingStore.set(entry.key, JSON.stringify(entry.value));
        }
      }),
    };

    cachedRepo = new CachedUserPreferenceRepository(innerRepo, mockCache);
  });

  it('caches findByUserId on miss with 10m TTL and serves subsequent hits without hitting inner repo', async () => {
    const first = await cachedRepo.findByUserId('user-1');
    expect(first?.userId).toBe('user-1');
    expect(innerRepo.findByUserId).toHaveBeenCalledTimes(1);
    expect(mockCache.set).toHaveBeenCalledWith(
      cacheKeys.userPreference('user-1'),
      sampleEntity,
      ms('10m') / 1000,
    );
    expect(CACHE_TTL.USER_PREFERENCE).toBe(ms('10m') / 1000);

    const second = await cachedRepo.findByUserId('user-1');
    expect(second?.userId).toBe('user-1');
    expect(second?.updatedAt).toBeInstanceOf(Date);
    expect(innerRepo.findByUserId).toHaveBeenCalledTimes(1);
  });

  it('does not cache null preferences', async () => {
    (innerRepo.findByUserId as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);

    const result = await cachedRepo.findByUserId('missing-user');
    expect(result).toBeNull();
    expect(mockCache.set).not.toHaveBeenCalled();
  });

  it('invalidates cached preference on savePreferences and deleteByUserId', async () => {
    await cachedRepo.findByUserId('user-1');
    expect(backingStore.has(cacheKeys.userPreference('user-1'))).toBe(true);

    await cachedRepo.savePreferences('user-1', {
      specializations: [Specialization.DATA],
      regionPreference: RegionPreference.ARAB,
    });
    expect(mockCache.delete).toHaveBeenCalledWith(cacheKeys.userPreference('user-1'));
    expect(backingStore.has(cacheKeys.userPreference('user-1'))).toBe(false);

    await cachedRepo.findByUserId('user-1');
    expect(backingStore.has(cacheKeys.userPreference('user-1'))).toBe(true);

    await cachedRepo.deleteByUserId('user-1');
    expect(mockCache.delete).toHaveBeenCalledTimes(2);
    expect(backingStore.has(cacheKeys.userPreference('user-1'))).toBe(false);
  });
});

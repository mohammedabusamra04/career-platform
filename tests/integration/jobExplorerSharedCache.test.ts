import { describe, it, expect, vi, beforeEach } from 'vitest';
import ms from 'ms';
import type { Bot } from 'grammy';
import type { Cache } from '../../src/cache/cache.interface.js';
import { cacheKeys } from '../../src/cache/cache.keys.js';
import { CACHE_TTL } from '../../src/cache/cache.ttl.js';
import { JobExplorerService } from '../../src/modules/jobs/jobExplorer.service.js';
import type { IJobRepository } from '../../src/modules/jobs/repositories/job.repository.interface.js';
import type {
  IUserPreferenceRepository,
  UserPreferenceEntity,
} from '../../src/modules/preferences/repositories/userPreference.repository.interface.js';
import type { ISentJobRepository } from '../../src/modules/notifications/repositories/sentJob.repository.interface.js';
import type { IUserRepository } from '../../src/modules/users/repositories/user.repository.interface.js';
import { CachedUserPreferenceRepository } from '../../src/modules/preferences/repositories/cachedUserPreference.repository.js';
import { computePreferenceHash } from '../../src/modules/preferences/preference.hasher.js';
import {
  Specialization,
  RegionPreference,
} from '../../src/modules/preferences/preference.taxonomy.js';
import { UserStatus } from '../../src/modules/users/user.types.js';
import { registerSettingsHandler } from '../../src/bot/handlers/settings.handler.js';
import { registerConfirmationHandler } from '../../src/bot/handlers/confirmation.handler.js';
import type { BotContext } from '../../src/bot/context.js';
import type { FirstDigestService } from '../../src/modules/delivery/firstDigest.service.js';

function createInMemoryJsonCache(): Cache & {
  store: Map<string, { value: string; ttl?: number }>;
  setCalls: Array<{ key: string; ttl?: number }>;
  deleteCalls: string[];
} {
  const store = new Map<string, { value: string; ttl?: number }>();
  const setCalls: Array<{ key: string; ttl?: number }> = [];
  const deleteCalls: string[] = [];

  return {
    store,
    setCalls,
    deleteCalls,
    async set<T>(key: string, value: T, ttl?: number): Promise<void> {
      setCalls.push({ key, ttl });
      store.set(key, { value: JSON.stringify(value), ttl });
    },
    async setIfNotExists<T>(key: string, value: T, ttl?: number): Promise<boolean> {
      if (store.has(key)) return false;
      store.set(key, { value: JSON.stringify(value), ttl });
      return true;
    },
    async get<T>(key: string): Promise<T | null> {
      const entry = store.get(key);
      if (!entry) return null;
      return JSON.parse(entry.value) as T;
    },
    async delete(key: string): Promise<void> {
      deleteCalls.push(key);
      store.delete(key);
    },
    async mget<T>(keys: string[]): Promise<(T | null)[]> {
      return keys.map((key) => {
        const entry = store.get(key);
        return entry ? (JSON.parse(entry.value) as T) : null;
      });
    },
    async mset<T>(entries: ReadonlyArray<{ key: string; value: T; ttl?: number }>): Promise<void> {
      for (const entry of entries) {
        setCalls.push({ key: entry.key, ttl: entry.ttl });
        store.set(entry.key, { value: JSON.stringify(entry.value), ttl: entry.ttl });
      }
    },
  };
}

describe('TASK-52: Shared Specialty Cache & UserPreference Caching in /jobs', () => {
  let cache: ReturnType<typeof createInMemoryJsonCache>;
  let prefStore: Map<string, UserPreferenceEntity>;
  let mockJobRepo: { findExplorerCandidates: ReturnType<typeof vi.fn> };
  let mockPrefRepo: IUserPreferenceRepository;
  let mockSentJobRepo: { getSentJobIdsForUser: ReturnType<typeof vi.fn> };
  let explorer: JobExplorerService;

  const sharedHash = computePreferenceHash({
    specializations: [Specialization.BACKEND],
    regionPreference: RegionPreference.BOTH,
    experienceLevel: 'SENIOR',
    workType: 'FULL_TIME',
  });

  const sampleJobs = [
    {
      id: 'job-1',
      title: 'Senior Backend Engineer 1',
      company: 'AlphaTech',
      source: 'greenhouse',
      url: 'https://example.com/jobs/1',
      applicationUrl: 'https://apply.example.com/1',
      location: 'Remote',
      country: null,
      remoteScope: 'WORLDWIDE',
      primarySpecialization: Specialization.BACKEND,
      secondarySpecialization: null,
      experienceLevel: 'SENIOR',
      workType: 'FULL_TIME',
      publishedAt: new Date(Date.now() - ms('1h')),
      scrapedAt: new Date(),
      lastSeenAt: new Date(),
      status: 'ACTIVE',
    },
    {
      id: 'job-2',
      title: 'Senior Backend Engineer 2',
      company: 'BetaTech',
      source: 'lever',
      url: 'https://example.com/jobs/2',
      applicationUrl: 'https://apply.example.com/2',
      location: 'Dubai, UAE',
      country: 'AE',
      remoteScope: 'WORLDWIDE',
      primarySpecialization: Specialization.BACKEND,
      secondarySpecialization: null,
      experienceLevel: 'SENIOR',
      workType: 'FULL_TIME',
      publishedAt: new Date(Date.now() - ms('2h')),
      scrapedAt: new Date(),
      lastSeenAt: new Date(),
      status: 'ACTIVE',
    },
    {
      id: 'job-3',
      title: 'Senior Backend Engineer 3',
      company: 'GammaTech',
      source: 'workable',
      url: 'https://example.com/jobs/3',
      applicationUrl: 'https://apply.example.com/3',
      location: 'Riyadh, Saudi Arabia',
      country: 'SA',
      remoteScope: 'WORLDWIDE',
      primarySpecialization: Specialization.BACKEND,
      secondarySpecialization: null,
      experienceLevel: 'SENIOR',
      workType: 'FULL_TIME',
      publishedAt: new Date(Date.now() - ms('3h')),
      scrapedAt: new Date(),
      lastSeenAt: new Date(),
      status: 'ACTIVE',
    },
  ];

  beforeEach(() => {
    cache = createInMemoryJsonCache();
    prefStore = new Map<string, UserPreferenceEntity>([
      [
        'user-1',
        {
          id: 'pref-1',
          userId: 'user-1',
          specializations: [Specialization.BACKEND],
          regionPreference: RegionPreference.BOTH,
          experienceLevel: 'SENIOR',
          workType: 'FULL_TIME',
          preferenceHash: sharedHash,
          updatedAt: new Date(),
        },
      ],
      [
        'user-2',
        {
          id: 'pref-2',
          userId: 'user-2',
          specializations: [Specialization.BACKEND],
          regionPreference: RegionPreference.BOTH,
          experienceLevel: 'SENIOR',
          workType: 'FULL_TIME',
          preferenceHash: sharedHash,
          updatedAt: new Date(),
        },
      ],
    ]);

    mockJobRepo = {
      findExplorerCandidates: vi.fn().mockResolvedValue(sampleJobs),
    };

    mockPrefRepo = {
      savePreferences: vi.fn(async (userId, data) => {
        const nextPref: UserPreferenceEntity = {
          id: `pref-${userId}`,
          userId,
          specializations: data.specializations,
          regionPreference: data.regionPreference,
          experienceLevel: data.experienceLevel ?? null,
          workType: data.workType ?? null,
          preferenceHash: computePreferenceHash({
            specializations: data.specializations,
            regionPreference: data.regionPreference,
            experienceLevel: data.experienceLevel ?? null,
            workType: data.workType ?? null,
          }),
          updatedAt: new Date(),
        };
        prefStore.set(userId, nextPref);
        return nextPref;
      }),
      findByUserId: vi.fn(async (userId) => prefStore.get(userId) ?? null),
      findByPreferenceHash: vi.fn().mockResolvedValue([]),
      findEquivalenceGroups: vi.fn().mockResolvedValue(new Map()),
      deleteByUserId: vi.fn(async (userId) => {
        prefStore.delete(userId);
      }),
    };

    mockSentJobRepo = {
      getSentJobIdsForUser: vi.fn(async (userId: string) => {
        if (userId === 'user-1') return new Set(['job-1']);
        if (userId === 'user-2') return new Set(['job-2']);
        return new Set<string>();
      }),
    };

    explorer = new JobExplorerService({
      jobRepository: mockJobRepo as unknown as IJobRepository,
      preferenceRepository: mockPrefRepo,
      sentJobRepository: mockSentJobRepo as unknown as ISentJobRepository,
      cache,
    });
  });

  it('hits shared specialty cache for two users with identical preferences (1 DB miss, 0 DB job queries on second user) while excluding each user sentJobs', async () => {
    const res1 = await explorer.getJobsForUser('user-1', { page: 1, pageSize: 5 });

    // First user: 1 DB job query (cache miss), job-1 excluded for user-1
    expect(mockJobRepo.findExplorerCandidates).toHaveBeenCalledTimes(1);
    expect(res1.totalMatches).toBe(2);
    expect(res1.jobs.map((j) => j.id)).toEqual(['job-2', 'job-3']);

    // Shared cache key uses preferenceHash without userId
    expect(cache.store.has(cacheKeys.explorerSharedJobs(sharedHash))).toBe(true);
    expect(Array.from(cache.store.keys()).some((k) => k.includes(`${sharedHash}-user-1`))).toBe(
      false,
    );

    // Second user with identical preferences: 0 DB job queries (shared cache hit!)
    const res2 = await explorer.getJobsForUser('user-2', { page: 1, pageSize: 5 });

    expect(mockJobRepo.findExplorerCandidates).toHaveBeenCalledTimes(1);
    expect(res2.totalMatches).toBe(2);
    // job-2 excluded for user-2, while job-1 (seen only by user-1) IS included for user-2
    expect(res2.jobs.map((j) => j.id)).toEqual(['job-1', 'job-3']);
    // Ensure Date objects survived JSON cache serialization for LATEST sort
    const res2Latest = await explorer.getJobsForUser('user-2', {
      page: 1,
      pageSize: 5,
      sort: 'LATEST',
    });
    expect(mockJobRepo.findExplorerCandidates).toHaveBeenCalledTimes(1);
    expect(res2Latest.jobs[0].id).toBe('job-1');
  });

  it('caches userPreference lookups in Redis with 10m TTL and invalidates on /settings updates', async () => {
    // Repeat /jobs lookup for user-1 -> DB preference queried only once
    await explorer.getJobsForUser('user-1', { page: 1, pageSize: 5 });
    await explorer.getJobsForUser('user-1', { page: 2, pageSize: 5 });

    expect(mockPrefRepo.findByUserId).toHaveBeenCalledTimes(1);
    expect(cache.setCalls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: cacheKeys.userPreference('user-1'),
          ttl: CACHE_TTL.USER_PREFERENCE,
        }),
      ]),
    );
    expect(CACHE_TTL.USER_PREFERENCE).toBe(ms('10m') / 1000);

    // Now simulate /settings experience update via settings.handler.ts using CachedUserPreferenceRepository
    const cachedPrefRepo = new CachedUserPreferenceRepository(mockPrefRepo, cache);
    const mockUserRepo: IUserRepository = {
      findByTelegramId: vi.fn().mockResolvedValue({
        id: 'user-1',
        telegramId: 1001,
        status: UserStatus.ACTIVE,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      findById: vi.fn(),
      create: vi.fn(),
      updateStatus: vi.fn(),
      markAsDeleted: vi.fn(),
      findActiveRecipients: vi.fn(),
    };

    const callbackHandlers: Array<{
      pattern: RegExp | string;
      handler: (ctx: BotContext) => Promise<void>;
    }> = [];
    const mockBot = {
      command: vi.fn(),
      callbackQuery: vi.fn(
        (pattern: RegExp | string, handler: (ctx: BotContext) => Promise<void>) => {
          callbackHandlers.push({ pattern, handler });
        },
      ),
    };

    registerSettingsHandler(mockBot as unknown as Bot<BotContext>, {
      userRepository: mockUserRepo,
      preferenceRepository: cachedPrefRepo,
    });

    const expCallback = callbackHandlers.find(
      (entry) => entry.pattern instanceof RegExp && 'settings_exp:JUNIOR'.match(entry.pattern),
    );
    expect(expCallback).toBeDefined();

    await expCallback!.handler({
      match: ['settings_exp:JUNIOR', 'JUNIOR'],
      from: { id: 1001 },
      session: {
        language: 'ar',
        selectedSpecializations: [Specialization.BACKEND],
        preferences: {},
      },
      answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
      editMessageText: vi.fn().mockResolvedValue(undefined),
    } as unknown as BotContext);

    expect(cache.deleteCalls).toContain(cacheKeys.userPreference('user-1'));
    expect(cache.store.has(cacheKeys.userPreference('user-1'))).toBe(false);

    // Next /jobs query must reload updated preference from DB
    await explorer.getJobsForUser('user-1', { page: 1, pageSize: 5 });
    expect(mockPrefRepo.findByUserId).toHaveBeenCalledTimes(2);
  });

  it('invalidates cached userPreference when /settings stack/region confirmation saves via pref_confirm', async () => {
    await explorer.getJobsForUser('user-1', { page: 1, pageSize: 5 });
    expect(cache.store.has(cacheKeys.userPreference('user-1'))).toBe(true);

    const cachedPrefRepo = new CachedUserPreferenceRepository(mockPrefRepo, cache);
    const mockUserRepo: IUserRepository = {
      findByTelegramId: vi.fn().mockResolvedValue({
        id: 'user-1',
        telegramId: 1001,
        status: UserStatus.ACTIVE,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      findById: vi.fn(),
      create: vi.fn(),
      updateStatus: vi.fn(),
      markAsDeleted: vi.fn(),
      findActiveRecipients: vi.fn(),
    };
    const mockDigestService = {
      generateAndDeliverFirstDigest: vi.fn().mockResolvedValue({
        hasMatches: false,
        totalMatches: 0,
        page: 1,
        totalPages: 0,
        jobs: [],
        deliveredJobIds: [],
      }),
      formatDigestMessage: vi.fn().mockReturnValue('No matches'),
      buildEmptyStateKeyboard: vi.fn().mockReturnValue({}),
      recordDeliveredJobs: vi.fn(),
    } as unknown as FirstDigestService;

    const callbacks = new Map<string, (ctx: BotContext) => Promise<void>>();
    const mockBot = {
      callbackQuery: vi.fn((pattern: string, handler: (ctx: BotContext) => Promise<void>) => {
        if (typeof pattern === 'string') callbacks.set(pattern, handler);
      }),
    };

    registerConfirmationHandler(mockBot as unknown as Bot<BotContext>, {
      userRepository: mockUserRepo,
      preferenceRepository: cachedPrefRepo,
      firstDigestService: mockDigestService,
    });

    const confirmHandler = callbacks.get('pref_confirm');
    expect(confirmHandler).toBeDefined();

    await confirmHandler!({
      from: { id: 1001, first_name: 'Ali', username: 'ali' },
      chat: { id: 1001 },
      session: {
        language: 'ar',
        step: 'confirmation',
        selectedSpecializations: [Specialization.DEVOPS],
        selectedRegion: RegionPreference.INTERNATIONAL,
        selectedExperience: 'MID',
        preferences: {},
      },
      answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
      reply: vi.fn().mockResolvedValue({ message_id: 10 }),
      api: { editMessageText: vi.fn().mockResolvedValue(undefined) },
    } as unknown as BotContext);

    expect(cache.deleteCalls).toContain(cacheKeys.userPreference('user-1'));
    expect(cache.store.has(cacheKeys.userPreference('user-1'))).toBe(false);
  });
});

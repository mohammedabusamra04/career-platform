import type { Cache, CacheSetEntry } from '../cache/cache.interface.js';
import { InMemoryCache } from '../cache/inMemory.cache.js';
import type {
  IJobRepository,
  JobEntity,
  ExplorerJobQuery,
} from '../modules/jobs/repositories/job.repository.interface.js';
import type { ISentJobRepository } from '../modules/notifications/repositories/sentJob.repository.interface.js';
import type {
  IUserPreferenceRepository,
  UserPreferenceEntity,
} from '../modules/preferences/repositories/userPreference.repository.interface.js';
import { computePreferenceHash } from '../modules/preferences/preference.hasher.js';
import type { IUserRepository } from '../modules/users/repositories/user.repository.interface.js';
import { isUserEligibleForDigest } from '../modules/users/user.stateMachine.js';
import { UserStatus, type User, type CreateUserInput } from '../modules/users/user.types.js';
import {
  ExperienceLevel,
  FeedbackType,
  JobStatus,
  RegionPreference,
  RemoteScope,
  Specialization,
  WorkType,
} from '../shared/types/domain.types.js';

export interface LoadStoreMetricsSnapshot {
  totalQueries: number;
  queriesByModel: Record<string, number>;
  maxActivePoolConnections: number;
  redisOpsTotal: number;
  cacheHits: number;
  cacheMisses: number;
}

export interface LoadStoresBundle {
  userRepository: IUserRepository;
  preferenceRepository: IUserPreferenceRepository;
  jobRepository: IJobRepository;
  sentJobRepository: ISentJobRepository;
  cache?: Cache;
  getMetrics: () => LoadStoreMetricsSnapshot;
}

const ALL_SPECS = Object.values(Specialization);
const ALL_REGIONS = [RegionPreference.ARAB, RegionPreference.INTERNATIONAL, RegionPreference.BOTH];

export function createInstrumentedLoadStores(options: {
  subscribersCount: number;
  jobsCount: number;
  cacheEnabled: boolean;
  userIdBase?: number;
}): LoadStoresBundle {
  const userIdBase = options.userIdBase ?? 100_000_000;
  const usersByTelegramId = new Map<number, User>();
  const usersById = new Map<string, User>();
  const prefsByUserId = new Map<string, UserPreferenceEntity>();
  const sentByUserId = new Map<string, Set<string>>();
  const jobs: JobEntity[] = [];

  const now = new Date();
  for (let i = 1; i <= options.subscribersCount; i++) {
    const id = `user_load_${i}`;
    const telegramId = userIdBase + i;
    const user: User = {
      id,
      telegramId,
      firstName: `LoadUser${i}`,
      username: `load_user_${i}`,
      status: UserStatus.ACTIVE,
      createdAt: now,
      updatedAt: now,
      pausedUntil: null,
    };
    usersByTelegramId.set(telegramId, user);
    usersById.set(id, user);

    const spec = ALL_SPECS[i % ALL_SPECS.length]!;
    const region = ALL_REGIONS[i % ALL_REGIONS.length]!;
    prefsByUserId.set(id, {
      id: `pref_${i}`,
      userId: id,
      specializations: [spec],
      regionPreference: region,
      experienceLevel: 'SENIOR',
      workType: 'FULL_TIME',
      preferenceHash: computePreferenceHash({
        specializations: [spec],
        regionPreference: region,
        experienceLevel: 'SENIOR',
        workType: 'FULL_TIME',
      }),
      updatedAt: now,
    });
    sentByUserId.set(id, new Set());
  }

  for (let j = 1; j <= options.jobsCount; j++) {
    const spec = ALL_SPECS[j % ALL_SPECS.length]!;
    jobs.push({
      id: `job_load_${j}`,
      deduplicationKey: `dedup_${j}`,
      semanticKey: `sem_${j}`,
      title: `Senior ${spec} Engineer #${j}`,
      company: `TechCorp ${(j % 25) + 1}`,
      source: j % 2 === 0 ? 'remotive' : 'bayt',
      url: `https://jobs.example.test/job/${j}`,
      applicationUrl: `https://apply.example.test/job/${j}`,
      location: j % 2 === 0 ? 'Remote Worldwide' : 'Cairo, Egypt',
      country: j % 2 === 0 ? null : 'EG',
      remoteScope: j % 2 === 0 ? RemoteScope.WORLDWIDE : RemoteScope.REGION,
      primarySpecialization: spec,
      secondarySpecialization: null,
      experienceLevel: ExperienceLevel.SENIOR,
      workType: WorkType.FULL_TIME,
      description: `Role for ${spec} engineer`,
      skills: ['TypeScript', 'PostgreSQL'],
      salaryMin: null,
      salaryMax: null,
      currency: null,
      publishedAt: new Date(now.getTime() - j * 60_000),
      scrapedAt: now,
      lastSeenAt: now,
      status: JobStatus.ACTIVE,
    });
  }

  let totalQueries = 0;
  let activeConnections = 0;
  let maxActivePoolConnections = 0;
  const queriesByModel: Record<string, number> = {
    user: 0,
    userPreference: 0,
    job: 0,
    sentJob: 0,
  };

  async function trackQuery<T>(model: keyof typeof queriesByModel, fn: () => T): Promise<T> {
    totalQueries++;
    queriesByModel[model] = (queriesByModel[model] ?? 0) + 1;
    activeConnections++;
    if (activeConnections > maxActivePoolConnections) {
      maxActivePoolConnections = activeConnections;
    }
    try {
      await Promise.resolve();
      return fn();
    } finally {
      activeConnections--;
    }
  }

  let redisOpsTotal = 0;
  let cacheHits = 0;
  let cacheMisses = 0;
  const baseCache = options.cacheEnabled ? new InMemoryCache(5_000) : undefined;
  const cache: Cache | undefined = baseCache
    ? {
        async get<T>(key: string): Promise<T | null> {
          redisOpsTotal++;
          const val = await baseCache.get<T>(key);
          if (val !== null) cacheHits++;
          else cacheMisses++;
          return val;
        },
        async set<T>(key: string, value: T, ttl?: number): Promise<void> {
          redisOpsTotal++;
          await baseCache.set(key, value, ttl);
        },
        async setIfNotExists<T>(key: string, value: T, ttl?: number): Promise<boolean> {
          redisOpsTotal++;
          return baseCache.setIfNotExists(key, value, ttl);
        },
        async delete(key: string): Promise<void> {
          redisOpsTotal++;
          await baseCache.delete(key);
        },
        async mget<T>(keys: string[]): Promise<(T | null)[]> {
          redisOpsTotal++;
          return baseCache.mget<T>(keys);
        },
        async mset<T>(entries: ReadonlyArray<CacheSetEntry<T>>): Promise<void> {
          redisOpsTotal++;
          await baseCache.mset(entries);
        },
      }
    : undefined;

  const userRepository: IUserRepository = {
    findByTelegramId: (tid) => trackQuery('user', () => usersByTelegramId.get(Number(tid)) ?? null),
    findById: (id) => trackQuery('user', () => usersById.get(id) ?? null),
    create: (data: CreateUserInput) =>
      trackQuery('user', () => {
        const tid = Number(data.telegramId);
        const existing = usersByTelegramId.get(tid);
        if (existing) return existing;
        const created: User = {
          id: `user_new_${tid}`,
          telegramId: tid,
          firstName: data.firstName ?? null,
          username: data.username ?? null,
          status: data.status ?? UserStatus.ACTIVE,
          createdAt: new Date(),
          updatedAt: new Date(),
          pausedUntil: null,
        };
        usersByTelegramId.set(tid, created);
        usersById.set(created.id, created);
        return created;
      }),
    updateStatus: async () => {
      throw new Error('Not implemented in load store');
    },
    updateStatusById: async () => {
      throw new Error('Not implemented in load store');
    },
    markAsDeleted: async () => {
      throw new Error('Not implemented in load store');
    },
    findActiveRecipients: (now: Date = new Date()) =>
      trackQuery('user', () =>
        [...usersById.values()].filter(
          (u) => isUserEligibleForDigest(u, now) && prefsByUserId.has(u.id),
        ),
      ),
  };

  const preferenceRepository: IUserPreferenceRepository = {
    findByUserId: (userId) => trackQuery('userPreference', () => prefsByUserId.get(userId) ?? null),
    savePreferences: async () => {
      throw new Error('Not implemented in load store');
    },
    findByPreferenceHash: async () => [],
    findEquivalenceGroups: async () => new Map(),
    deleteByUserId: async () => undefined,
  };

  const jobRepository: IJobRepository = {
    findExplorerCandidates: (query: ExplorerJobQuery) =>
      trackQuery('job', () =>
        jobs
          .filter(
            (job) =>
              (!job.analysisStatus || job.analysisStatus === 'READY') &&
              query.specializations.includes(job.primarySpecialization),
          )
          .slice(0, query.limit ?? 250),
      ),
    upsertJob: async () => {
      throw new Error('Not implemented');
    },
    upsertJobWithResult: async () => {
      throw new Error('Not implemented');
    },
    findById: async () => null,
    findByDeduplicationKey: async () => null,
    findBySemanticKey: async () => null,
    count: async () => jobs.length,
    findActiveJobs: async () => jobs,
    expireStaleJobs: async () => 0,
    markJobAsClosed: async () => {
      throw new Error('Not implemented');
    },
    updateStatus: async () => {
      throw new Error('Not implemented');
    },
  };

  const sentJobRepository: ISentJobRepository = {
    getSentJobIdsForUser: (userId) =>
      trackQuery('sentJob', () => new Set(sentByUserId.get(userId) ?? [])),
    recordBatchSent: async () => undefined,
    isJobSentToUser: async () => false,
    filterUnsentJobsForUser: async (_u, ids) => ids,
    countSentJobs: async () => 0,
    deleteSentHistoryForUser: async () => undefined,
    recordFeedback: async () => ({
      id: 'fb-1',
      userId: 'u',
      jobId: 'j',
      sentAt: new Date(),
      feedback: FeedbackType.NONE,
    }),
    getFeedback: async () => null,
    getFeedbackStats: async () => ({ likes: 0, dislikes: 0, none: 0, totalSent: 0 }),
  };

  return {
    userRepository,
    preferenceRepository,
    jobRepository,
    sentJobRepository,
    cache,
    getMetrics: () => ({
      totalQueries,
      queriesByModel: { ...queriesByModel },
      maxActivePoolConnections,
      redisOpsTotal,
      cacheHits,
      cacheMisses,
    }),
  };
}

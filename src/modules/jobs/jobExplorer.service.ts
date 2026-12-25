import ms from 'ms';
import type { Cache } from '../../cache/cache.interface.js';
import { cacheKeys } from '../../cache/cache.keys.js';
import { CACHE_TTL } from '../../cache/cache.ttl.js';
import { RedisAdapter } from '../../cache/redis.adapter.js';
import redisClient from '../../config/redis.js';
import type { ISentJobRepository } from '../notifications/repositories/sentJob.repository.interface.js';
import { PrismaSentJobRepository } from '../notifications/repositories/prismaSentJob.repository.js';
import { computePreferenceHash } from '../preferences/preference.hasher.js';
import type {
  FrameworkFilterMode,
  MarketScope,
  RegionPreference,
  Specialization,
} from '../preferences/preference.taxonomy.js';
import {
  CachedUserPreferenceRepository,
  cachedUserPreferenceRepository,
} from '../preferences/repositories/cachedUserPreference.repository.js';
import { PrismaUserPreferenceRepository } from '../preferences/repositories/prismaUserPreference.repository.js';
import type { IUserPreferenceRepository } from '../preferences/repositories/userPreference.repository.interface.js';
import logger from '../../shared/utils/logger.js';
import {
  ARABIC_HEADER_TEMPLATES,
  ENGLISH_HEADER_TEMPLATES,
  formatJobsExplorerMessage,
  formatJobsHeader,
} from './explorer/jobExplorer.formatter.js';
import {
  buildDatabaseRegionFilter,
  filterAndScoreExplorerCandidates,
} from './explorer/jobExplorer.matcher.js';
import {
  decodeKeysetCursor,
  encodeKeysetCursor,
  sortAndPaginateExplorerJobs,
} from './explorer/jobExplorer.pagination.js';
import type {
  ExplorerJobItem,
  IJobExplorerService,
  JobExplorerOptions,
  JobExplorerResult,
  JobExplorerServiceDependencies,
  JobSortOrder,
  KeysetCursor,
  RegionQueryFilter,
} from './explorer/jobExplorer.types.js';
import { MAX_JOB_AGE_DAYS } from './job.validator.js';
import type { IJobRepository } from './repositories/job.repository.interface.js';
import { PrismaJobRepository } from './repositories/prismaJob.repository.js';

export const EXPLORER_SLA_TARGET_MS = ms('300ms');

export {
  ARABIC_HEADER_TEMPLATES,
  ENGLISH_HEADER_TEMPLATES,
  buildDatabaseRegionFilter,
  decodeKeysetCursor,
  encodeKeysetCursor,
  formatJobsExplorerMessage,
  formatJobsHeader,
};
export type {
  ExplorerJobItem,
  IJobExplorerService,
  JobExplorerOptions,
  JobExplorerResult,
  JobExplorerServiceDependencies,
  JobSortOrder,
  KeysetCursor,
  RegionQueryFilter,
};

export class JobExplorerService implements IJobExplorerService {
  private readonly jobRepo: IJobRepository;
  private readonly preferenceRepo: IUserPreferenceRepository;
  private readonly sentJobRepo?: ISentJobRepository;
  private readonly cache?: Cache;

  constructor(deps: JobExplorerServiceDependencies = {}) {
    const isDefaultWiring =
      !deps.jobRepository && !deps.preferenceRepository && !deps.sentJobRepository && !deps.cache;

    this.jobRepo = deps.jobRepository ?? new PrismaJobRepository();
    this.cache = deps.cache ?? (isDefaultWiring ? new RedisAdapter(redisClient) : undefined);

    const basePrefRepo =
      deps.preferenceRepository ??
      (isDefaultWiring ? cachedUserPreferenceRepository : new PrismaUserPreferenceRepository());

    this.preferenceRepo =
      this.cache && !(basePrefRepo instanceof CachedUserPreferenceRepository)
        ? new CachedUserPreferenceRepository(basePrefRepo, this.cache)
        : basePrefRepo;

    this.sentJobRepo =
      deps.sentJobRepository ?? (isDefaultWiring ? new PrismaSentJobRepository() : undefined);
  }

  private emptyResult(pageSize: number, sort: JobSortOrder, startTime: number): JobExplorerResult {
    return {
      hasMatches: false,
      totalMatches: 0,
      currentPage: 1,
      totalPages: 0,
      pageSize,
      sort,
      jobs: [],
      executionTimeMs: Date.now() - startTime,
    };
  }

  /**
   * Queries active matching jobs from shared specialty cache or PostgreSQL pool,
   * then applies per-user sent-job exclusion and keyset pagination.
   */
  public async getJobsForUser(
    userId: string,
    options?: JobExplorerOptions,
  ): Promise<JobExplorerResult> {
    const startTime = Date.now();
    const page = Math.max(1, options?.page || 1);
    const pageSize = Math.max(1, options?.pageSize || 5);
    const sort = options?.sort || 'BEST_MATCH';

    const userPref = options?.preferences || (await this.preferenceRepo.findByUserId(userId));
    if (!userPref || !userPref.specializations || userPref.specializations.length === 0) {
      return this.emptyResult(pageSize, sort, startTime);
    }

    const specs = userPref.specializations as Specialization[];
    const regionPref = userPref.regionPreference as RegionPreference;
    const targetMarkets = userPref.targetMarkets as MarketScope[] | undefined;
    const targetCountry = userPref.targetCountry ?? null;
    const frameworks = userPref.frameworks;
    const frameworkFilterMode = userPref.frameworkFilterMode as FrameworkFilterMode | undefined;
    const hasFrameworks = Array.isArray(frameworks) && frameworks.length > 0;
    const preferenceHash =
      userPref.preferenceHash ||
      computePreferenceHash({
        specializations: specs,
        regionPreference: regionPref,
        ...(targetMarkets && targetMarkets.length > 0 ? { targetMarkets } : {}),
        ...(targetCountry ? { targetCountry } : {}),
        ...(hasFrameworks ? { frameworks, frameworkFilterMode } : {}),
        experienceLevel: userPref.experienceLevel ?? null,
        workType: userPref.workType ?? null,
      });

    const sharedCacheKey = cacheKeys.explorerSharedJobs(preferenceHash);
    let sharedMatches =
      !options?.bypassCache && this.cache
        ? await this.cache.get<ExplorerJobItem[]>(sharedCacheKey)
        : null;

    if (sharedMatches) {
      sharedMatches = sharedMatches.map((item) => ({
        ...item,
        publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
      }));
    } else {
      const cutoffDate = new Date(Date.now() - MAX_JOB_AGE_DAYS * ms('1d'));
      const rawJobs = await this.jobRepo.findExplorerCandidates({
        specializations: specs,
        regionPreference: regionPref,
        ...(targetMarkets && targetMarkets.length > 0 ? { targetMarkets } : {}),
        ...(targetCountry ? { targetCountry } : {}),
        ...(hasFrameworks ? { includeFrameworkFields: true } : {}),
        publishedSince: cutoffDate,
        limit: 250,
      });

      sharedMatches = filterAndScoreExplorerCandidates(rawJobs, {
        specializations: specs,
        regionPreference: regionPref,
        targetMarkets,
        targetCountry,
        ...(hasFrameworks ? { frameworks, frameworkFilterMode } : {}),
        preferenceHash,
        experienceLevel: userPref.experienceLevel,
        workType: userPref.workType,
        cutoffDate,
      });

      if (this.cache && sharedMatches.length > 0) {
        await this.cache.set(sharedCacheKey, sharedMatches, CACHE_TTL.EXPLORER_JOBS);
      }
    }

    if (sharedMatches.length === 0) {
      return this.emptyResult(pageSize, sort, startTime);
    }

    let userCandidates: ExplorerJobItem[];
    if (this.sentJobRepo && options?.excludeSentJobs !== false) {
      const sentJobIds = await this.sentJobRepo.getSentJobIdsForUser(userId);
      userCandidates = sharedMatches.filter((job) => !sentJobIds.has(job.id));
    } else {
      userCandidates = [...sharedMatches];
    }

    if (userCandidates.length === 0) {
      return this.emptyResult(pageSize, sort, startTime);
    }

    const paginated = sortAndPaginateExplorerJobs(userCandidates, {
      page,
      pageSize,
      sort,
      cursor: options?.cursor,
    });

    const executionTimeMs = Date.now() - startTime;
    logger.info(
      `[JobExplorerService] Retrieved ${paginated.totalMatches} active jobs for user ${userId} in ${executionTimeMs}ms`,
    );

    return {
      hasMatches: true,
      totalMatches: paginated.totalMatches,
      currentPage: paginated.currentPage,
      totalPages: paginated.totalPages,
      pageSize,
      sort,
      jobs: paginated.jobs,
      nextCursor: paginated.nextCursor,
      prevCursor: paginated.prevCursor,
      executionTimeMs,
    };
  }

  public formatJobsExplorerMessage(
    result: JobExplorerResult,
    options?: {
      language?: 'ar' | 'en';
      templateIndex?: number;
    },
  ): string {
    return formatJobsExplorerMessage(result, options);
  }
}

export const jobExplorerService = new JobExplorerService();

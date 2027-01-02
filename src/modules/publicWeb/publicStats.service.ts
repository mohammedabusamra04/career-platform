import type { ICache } from '../../cache/cache.interface.js';
import { cacheKeys } from '../../cache/cache.keys.js';
import { CACHE_TTL } from '../../cache/cache.ttl.js';
import { JobAnalysisStatus, RemoteScope, WorkType } from '../../shared/types/domain.types.js';
import logger from '../../shared/utils/logger.js';
import type {
  IJobRepository,
  PublicStatsCandidateRow,
} from '../jobs/repositories/job.repository.interface.js';
import { evaluateFrameworkMatch } from '../matching/frameworkFilter.evaluator.js';
import { ALL_FRAMEWORK_OPTIONS } from '../preferences/framework.taxonomy.js';
import {
  isPublicJobEligible,
  resolveEffectivePublicDate,
  resolvePublicWindowCutoff,
  type PublicStatsResponse,
  type TrendingStackStat,
} from './publicWeb.types.js';

const DEFAULT_FALLBACK_STACK_IDS = [
  'NODEJS_TS',
  'REACT',
  'DJANGO_PYTHON',
  'DOCKER_K8S',
  'FLUTTER',
  'SQL_POSTGRES',
] as const;

const OPTION_BY_ID = new Map(ALL_FRAMEWORK_OPTIONS.map((opt) => [opt.id, opt]));

export interface PublicStatsServiceDeps {
  jobRepository: IJobRepository;
  cache?: ICache;
}

export class PublicStatsService {
  private readonly jobRepository: IJobRepository;
  private readonly cache?: ICache;

  constructor(deps: PublicStatsServiceDeps) {
    this.jobRepository = deps.jobRepository;
    this.cache = deps.cache;
  }

  public async getStats(): Promise<PublicStatsResponse> {
    const cacheKey = cacheKeys.publicStats();
    if (this.cache) {
      try {
        const cached = await this.cache.get<PublicStatsResponse>(cacheKey);
        if (cached) {
          return cached;
        }
      } catch (err) {
        logger.warn(`[PublicStatsService] Cache read failed: ${(err as Error).message}`);
      }
    }

    const nowMs = Date.now();
    const since24hMs = resolvePublicWindowCutoff('24h', nowMs).getTime();
    const since7d = resolvePublicWindowCutoff('7d', nowMs);

    const rawRows: PublicStatsCandidateRow[] = this.jobRepository.findPublicStatsCandidates
      ? await this.jobRepository.findPublicStatsCandidates(since7d)
      : (
          await this.jobRepository.findActiveJobs({
            publishedSince: since7d,
            analysisStatus: JobAnalysisStatus.READY,
            limit: 10_000,
          })
        ).map((j) => ({
          id: j.id,
          workType: j.workType,
          remoteScope: j.remoteScope,
          primarySpecialization: j.primarySpecialization,
          title: j.title,
          skills: j.skills,
          publishedAt: j.publishedAt,
          scrapedAt: j.scrapedAt,
          status: j.status,
          analysisStatus: j.analysisStatus,
        }));

    // Enforce the exact same ACTIVE + READY + effective-date window rule as PublicJobsService
    const rows = rawRows.filter((row) => isPublicJobEligible(row, since7d));

    let added24h = 0;
    let remote = 0;
    let hybrid = 0;
    let onsite = 0;
    const stackCounts = new Map<string, number>();

    for (const row of rows) {
      const ts = resolveEffectivePublicDate(row.publishedAt, row.scrapedAt).getTime();
      if (ts >= since24hMs) {
        added24h += 1;
      }

      if (
        row.remoteScope === RemoteScope.WORLDWIDE ||
        row.remoteScope === RemoteScope.REGION ||
        row.workType === WorkType.CONTRACT
      ) {
        remote += 1;
      } else if (row.workType === WorkType.PART_TIME) {
        hybrid += 1;
      } else {
        onsite += 1;
      }

      const candidateOptIds = row.primarySpecialization
        ? ALL_FRAMEWORK_OPTIONS.filter(
            (opt) => opt.specialization === row.primarySpecialization,
          ).map((opt) => opt.id)
        : [];

      if (candidateOptIds.length > 0) {
        const match = evaluateFrameworkMatch(
          { title: row.title, skills: row.skills, description: '' },
          { frameworks: candidateOptIds },
        );
        for (const fwId of match.matchedFrameworks) {
          stackCounts.set(fwId, (stackCounts.get(fwId) ?? 0) + 1);
        }
      }
    }

    const trendingStacks = this.buildTrendingStacks(stackCounts);
    const stats: PublicStatsResponse = {
      totalActive: rows.length,
      added24h,
      added7d: rows.length,
      byWorkMode: { remote, hybrid, onsite },
      trendingStacks,
      generatedAt: new Date(nowMs).toISOString(),
    };

    if (this.cache) {
      try {
        await this.cache.set(cacheKey, stats, CACHE_TTL.PUBLIC_STATS);
      } catch (err) {
        logger.warn(`[PublicStatsService] Cache write failed: ${(err as Error).message}`);
      }
    }

    return stats;
  }

  private buildTrendingStacks(counts: Map<string, number>): TrendingStackStat[] {
    const ranked = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([id, count]) => {
        const opt = OPTION_BY_ID.get(id);
        return {
          id,
          slug: opt?.aliases[0] ?? id.toLowerCase(),
          labelEn: opt?.labelEn ?? id,
          labelAr: opt?.labelAr ?? id,
          count,
        };
      });

    if (ranked.length >= 6) {
      return ranked;
    }

    const presentIds = new Set(ranked.map((item) => item.id));
    for (const fallbackId of DEFAULT_FALLBACK_STACK_IDS) {
      if (ranked.length >= 6) break;
      if (presentIds.has(fallbackId)) continue;
      const opt = OPTION_BY_ID.get(fallbackId);
      if (opt) {
        ranked.push({
          id: opt.id,
          slug: opt.aliases[0] ?? opt.id.toLowerCase(),
          labelEn: opt.labelEn,
          labelAr: opt.labelAr,
          count: 0,
        });
      }
    }

    return ranked;
  }
}

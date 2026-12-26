import ms from 'ms';
import type { ICache } from '../../cache/cache.interface.js';
import { cacheKeys } from '../../cache/cache.keys.js';
import { CACHE_TTL } from '../../cache/cache.ttl.js';
import {
  MarketScope,
  RegionPreference,
  Specialization,
  type WorkType,
} from '../../shared/types/domain.types.js';
import logger from '../../shared/utils/logger.js';
import { hardFilterEngine } from '../matching/hardFilter.engine.js';
import { evaluateStackSearchMatch } from '../matching/stackSearch.evaluator.js';
import { normalizeStackQuery } from '../preferences/framework.taxonomy.js';
import { normalizeTargetCountry } from '../preferences/marketScope.taxonomy.js';
import type { IJobRepository, JobEntity } from '../jobs/repositories/job.repository.interface.js';
import { sanitizeCompanyName } from '../jobs/sanitization/companySanitizer.js';
import {
  APPROVED_PUBLIC_EXPERIENCES,
  APPROVED_PUBLIC_MARKETS,
  APPROVED_PUBLIC_SPECS,
  APPROVED_PUBLIC_WORK_TYPES,
  publicJobsQuerySchema,
  type PublicJobDto,
  type PublicJobsQueryInput,
  type PublicJobsResponse,
  type PublicTimeWindow,
} from './publicWeb.types.js';

const WINDOW_DURATION_MS: Readonly<Record<PublicTimeWindow, number>> = {
  '24h': ms('24h'),
  '3d': ms('3d'),
  '7d': ms('7d'),
};

export interface PublicJobsServiceDeps {
  jobRepository: IJobRepository;
  cache?: ICache;
}

export class PublicJobsService {
  private readonly jobRepository: IJobRepository;
  private readonly cache?: ICache;

  constructor(deps: PublicJobsServiceDeps) {
    this.jobRepository = deps.jobRepository;
    this.cache = deps.cache;
  }

  public async searchJobs(rawQuery: PublicJobsQueryInput): Promise<PublicJobsResponse> {
    const parsed = publicJobsQuerySchema.parse(rawQuery);
    const upperSpec = parsed.specialization.toUpperCase();
    const spec = APPROVED_PUBLIC_SPECS.has(upperSpec) ? (upperSpec as Specialization) : null;
    const upperMarket = parsed.marketScope.toUpperCase();
    const market = APPROVED_PUBLIC_MARKETS.has(upperMarket) ? (upperMarket as MarketScope) : null;
    const country = market === MarketScope.LOCAL ? normalizeTargetCountry(parsed.country) : null;
    const upperExp = parsed.experience.toUpperCase();
    const experience = APPROVED_PUBLIC_EXPERIENCES.has(upperExp) ? upperExp : 'ALL';
    const upperWork = parsed.workType.toUpperCase();
    const workType = APPROVED_PUBLIC_WORK_TYPES.has(upperWork) ? (upperWork as WorkType) : null;

    const canonical = normalizeStackQuery(parsed.q);
    const canonicalQ = canonical.canonicalSlug || parsed.q.trim().toLowerCase();
    const cacheKey = cacheKeys.publicJobs(
      [
        `q=${canonicalQ}`,
        `s=${spec ?? 'ALL'}`,
        `m=${market ?? 'ALL'}`,
        `c=${country ?? ''}`,
        `e=${experience}`,
        `w=${workType ?? 'ALL'}`,
        `win=${parsed.window}`,
        `p=${parsed.page}`,
        `ps=${parsed.pageSize}`,
      ].join('|'),
    );

    if (this.cache) {
      try {
        const cached = await this.cache.get<PublicJobsResponse>(cacheKey);
        if (cached) {
          return cached;
        }
      } catch (err) {
        logger.warn(`[PublicJobsService] Cache read failed: ${(err as Error).message}`);
      }
    }

    const cutoff = new Date(Date.now() - WINDOW_DURATION_MS[parsed.window]);
    const candidates = this.jobRepository.findPublicJobsCandidates
      ? await this.jobRepository.findPublicJobsCandidates({
          since: cutoff,
          ...(spec ? { specializations: [spec] } : {}),
          ...(workType ? { workType } : {}),
          limit: 500,
        })
      : await this.jobRepository.findActiveJobs({
          ...(spec ? { specialization: spec } : {}),
          ...(workType ? { workType } : {}),
          publishedSince: cutoff,
          limit: 500,
        });

    const filtered = candidates.filter((job) => {
      if (!this.isJobActive(job.status)) return false;
      if (job.analysisStatus && job.analysisStatus !== 'READY') return false;
      const effectiveDate = this.resolveEffectiveDate(job.publishedAt, job.scrapedAt);
      if (effectiveDate.getTime() < cutoff.getTime()) return false;

      if (spec && job.primarySpecialization !== spec && job.secondarySpecialization !== spec) {
        return false;
      }
      if (workType && job.workType !== workType) {
        return false;
      }
      if (
        market &&
        !hardFilterEngine.isMarketCompatible(job, {
          specializations: [],
          regionPreference: RegionPreference.BOTH,
          targetMarkets: [market],
          targetCountry: country,
        })
      ) {
        return false;
      }
      if (experience !== 'ALL' && !hardFilterEngine.isExperienceCompatible(job, experience)) {
        return false;
      }
      return true;
    });

    const ordered = parsed.q.trim()
      ? this.rankByQuery(filtered, parsed.q.trim())
      : [...filtered].sort((a, b) => this.effectiveTimestamp(b) - this.effectiveTimestamp(a));

    const total = ordered.length;
    const totalPages = Math.max(1, Math.ceil(total / parsed.pageSize));
    const safePage = Math.min(parsed.page, totalPages);
    const offset = (safePage - 1) * parsed.pageSize;
    const pageRows = ordered.slice(offset, offset + parsed.pageSize);

    const response: PublicJobsResponse = {
      jobs: pageRows.map((job) => this.mapToDto(job)),
      total,
      page: safePage,
      pageSize: parsed.pageSize,
      totalPages: total === 0 ? 0 : totalPages,
      window: parsed.window,
      canonicalQuery: canonicalQ,
    };

    if (this.cache) {
      try {
        await this.cache.set(cacheKey, response, CACHE_TTL.PUBLIC_JOBS);
      } catch (err) {
        logger.warn(`[PublicJobsService] Cache write failed: ${(err as Error).message}`);
      }
    }

    return response;
  }

  private rankByQuery(jobs: readonly JobEntity[], rawQuery: string): JobEntity[] {
    const directScored: Array<{ job: JobEntity; score: number; ts: number }> = [];
    const tokens = rawQuery.split(/\s+/).filter(Boolean);

    for (const job of jobs) {
      const direct = evaluateStackSearchMatch(job, rawQuery);
      let score = direct.matched ? direct.score : 0;

      if (score === 0 && tokens.length > 1) {
        let tokenSum = 0;
        let allMatched = true;
        for (const tok of tokens) {
          const m = evaluateStackSearchMatch(job, tok);
          if (!m.matched) {
            allMatched = false;
            break;
          }
          tokenSum += m.score;
        }
        if (allMatched) {
          score = tokenSum;
        }
      }

      if (score > 0) {
        directScored.push({ job, score, ts: this.effectiveTimestamp(job) });
      }
    }

    directScored.sort((a, b) => (b.score !== a.score ? b.score - a.score : b.ts - a.ts));
    return directScored.map((item) => item.job);
  }

  private isJobActive(status: JobEntity['status'] | null | undefined): boolean {
    return !status || status === 'ACTIVE';
  }

  private resolveEffectiveDate(publishedAt: Date | null | undefined, scrapedAt: Date): Date {
    return publishedAt ?? scrapedAt;
  }

  private effectiveTimestamp(job: JobEntity): number {
    return this.resolveEffectiveDate(job.publishedAt, job.scrapedAt).getTime();
  }

  private mapToDto(job: JobEntity): PublicJobDto {
    const effectiveDate = this.resolveEffectiveDate(job.publishedAt, job.scrapedAt);
    return {
      id: job.id,
      title: job.title,
      company: sanitizeCompanyName(job.company),
      source: job.source,
      location: job.location ?? null,
      country: job.country ?? null,
      remoteScope: job.remoteScope,
      primarySpecialization: job.primarySpecialization,
      secondarySpecialization: job.secondarySpecialization ?? null,
      experienceLevel: job.experienceLevel,
      workType: job.workType,
      description: job.description,
      skills: Array.isArray(job.skills) ? job.skills : [],
      salaryMin: job.salaryMin ?? null,
      salaryMax: job.salaryMax ?? null,
      currency: job.currency ?? null,
      publishedAt: effectiveDate.toISOString(),
      applyPath: `/go/${encodeURIComponent(job.id)}`,
    };
  }
}

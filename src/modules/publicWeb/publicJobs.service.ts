import type { ICache } from '../../cache/cache.interface.js';
import { cacheKeys } from '../../cache/cache.keys.js';
import { CACHE_TTL } from '../../cache/cache.ttl.js';
import {
  MarketScope,
  RegionPreference,
  Specialization,
  type WorkType,
} from '../../shared/types/domain.types.js';
import { AppError } from '../../shared/errors/AppError.js';
import logger from '../../shared/utils/logger.js';
import { ARAB_COUNTRY_CODES, hardFilterEngine } from '../matching/hardFilter.engine.js';
import { evaluateFrameworkMatch } from '../matching/frameworkFilter.evaluator.js';
import { isDefaultPublicMarketCompatible } from '../matching/marketFilter.evaluator.js';
import { evaluateStackSearchMatch } from '../matching/stackSearch.evaluator.js';
import { normalizeStackQuery } from '../preferences/framework.taxonomy.js';
import { normalizeTargetCountry } from '../preferences/marketScope.taxonomy.js';
import { sortExplorerJobs } from '../jobs/explorer/jobExplorer.pagination.js';
import type { ExplorerJobItem, JobSortOrder } from '../jobs/explorer/jobExplorer.types.js';
import type {
  IJobRepository,
  JobDateSource,
  JobEntity,
  PublicJobsCursor,
  SitemapJobRow,
} from '../jobs/repositories/job.repository.interface.js';
import { sanitizeCompanyName } from '../jobs/sanitization/companySanitizer.js';
import { buildJobPath, parseJobLookupToken } from './jobSlug.js';
import {
  APPROVED_PUBLIC_EXPERIENCES,
  APPROVED_PUBLIC_MARKETS,
  APPROVED_PUBLIC_SPECS,
  APPROVED_PUBLIC_WORK_TYPES,
  isPublicJobEligible,
  publicJobsQuerySchema,
  resolveEffectivePublicDate,
  resolvePublicWindowCutoff,
  type PublicJobDto,
  type PublicJobsQueryInput,
  type PublicJobsResponse,
  type PublicTimeWindow,
} from './publicWeb.types.js';

export const PUBLIC_JOBS_BATCH_SIZE = 500;

/**
 * Hard upper bound on candidate rows scanned in a single public search request.
 * Prevents unbounded memory growth or runaway cursor loops under pathological DB volume
 * while comfortably exceeding current 30d active inventory.
 */
export const PUBLIC_JOBS_SAFETY_CEILING = 10_000;

export interface PublicJobsServiceDeps {
  jobRepository: IJobRepository;
  cache?: ICache;
  candidateBatchSize?: number;
  maxCandidates?: number;
}

interface SortablePublicJob extends ExplorerJobItem {
  entity: JobEntity;
}

export class PublicJobsService {
  private readonly jobRepository: IJobRepository;
  private readonly cache?: ICache;
  private readonly candidateBatchSize: number;
  private readonly maxCandidates: number;

  constructor(deps: PublicJobsServiceDeps) {
    this.jobRepository = deps.jobRepository;
    this.cache = deps.cache;
    this.candidateBatchSize = deps.candidateBatchSize ?? PUBLIC_JOBS_BATCH_SIZE;
    this.maxCandidates = deps.maxCandidates ?? PUBLIC_JOBS_SAFETY_CEILING;
  }

  public async searchJobs(rawQuery: PublicJobsQueryInput): Promise<PublicJobsResponse> {
    const parsed = publicJobsQuerySchema.parse(rawQuery);
    const upperSpec = parsed.specialization.toUpperCase();
    const spec = APPROVED_PUBLIC_SPECS.has(upperSpec) ? (upperSpec as Specialization) : null;
    const upperMarket = parsed.marketScope.toUpperCase();
    const market = APPROVED_PUBLIC_MARKETS.has(upperMarket) ? (upperMarket as MarketScope) : null;
    const country = market === MarketScope.LOCAL ? normalizeTargetCountry(parsed.country) : null;

    // Policy choice (TASK-75.2): LOCAL strictly requires a valid target country so it never
    // falls back to returning unfiltered candidates from the full table.
    if (market === MarketScope.LOCAL && !country) {
      throw AppError.badRequest('country query parameter is required when marketScope is LOCAL');
    }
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
        `sort=${parsed.sort}`,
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

    const cutoff = resolvePublicWindowCutoff(parsed.window);
    const candidates = await this.fetchAllCandidates({
      cutoff,
      spec,
      workType,
      window: parsed.window,
    });

    let excludedUnknownExperienceCount = 0;

    const filtered = candidates.filter((job) => {
      if (!isPublicJobEligible(job, cutoff)) return false;

      if (spec && job.primarySpecialization !== spec && job.secondarySpecialization !== spec) {
        return false;
      }
      if (workType && job.workType !== workType) {
        return false;
      }
      if (
        market
          ? !hardFilterEngine.isMarketCompatible(job, {
              specializations: [],
              regionPreference: RegionPreference.BOTH,
              targetMarkets: [market],
              targetCountry: country,
            })
          : !isDefaultPublicMarketCompatible(
              job,
              hardFilterEngine.isArabMarketJob(job),
              ARAB_COUNTRY_CODES,
            )
      ) {
        return false;
      }
      if (experience !== 'ALL' && !hardFilterEngine.isExperienceCompatible(job, experience)) {
        if (!job.experienceLevel || job.experienceLevel === 'UNKNOWN') {
          excludedUnknownExperienceCount += 1;
        }
        return false;
      }
      return true;
    });

    const trimmedQuery = parsed.q.trim();
    const explorerSort: JobSortOrder =
      parsed.sort === 'best_match' && trimmedQuery.length > 0 ? 'BEST_MATCH' : 'LATEST';

    const sortable = this.buildSortableItems(filtered, trimmedQuery, canonical.taxonomyId);
    const ordered = sortExplorerJobs(sortable, explorerSort).map((item) => item.entity);

    const total = ordered.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / parsed.pageSize);
    const offset = (parsed.page - 1) * parsed.pageSize;
    const pageRows = ordered.slice(offset, offset + parsed.pageSize);

    const response: PublicJobsResponse = {
      jobs: pageRows.map((job) => this.mapToDto(job)),
      total,
      page: parsed.page,
      pageSize: parsed.pageSize,
      totalPages,
      window: parsed.window,
      canonicalQuery: canonicalQ,
      meta: {
        excludedUnknownExperienceCount,
        activeMarket: market ?? 'MENA_WORLDWIDE',
      },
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

  private async fetchAllCandidates(params: {
    cutoff: Date;
    spec: Specialization | null;
    workType: WorkType | null;
    window: PublicTimeWindow;
  }): Promise<JobEntity[]> {
    const fetchPage =
      this.jobRepository.findPublicJobsCandidatesPage?.bind(this.jobRepository) ??
      this.jobRepository.findPublicJobsCandidates?.bind(this.jobRepository);

    if (!fetchPage) {
      return this.jobRepository.findActiveJobs({
        ...(params.spec ? { specialization: params.spec } : {}),
        ...(params.workType ? { workType: params.workType } : {}),
        publishedSince: params.cutoff,
        limit: this.maxCandidates,
      });
    }

    const collected: JobEntity[] = [];
    const seenIds = new Set<string>();
    let cursor: PublicJobsCursor | undefined;
    let ceilingHit = false;

    while (collected.length < this.maxCandidates) {
      const remaining = this.maxCandidates - collected.length;
      const take = Math.min(this.candidateBatchSize, remaining);
      const batch = await fetchPage({
        since: params.cutoff,
        ...(params.spec ? { specializations: [params.spec] } : {}),
        ...(params.workType ? { workType: params.workType } : {}),
        pageSize: take,
        limit: take,
        ...(cursor ? { cursor } : {}),
      });

      if (batch.length === 0) {
        break;
      }

      let addedInBatch = 0;
      for (const job of batch) {
        if (!seenIds.has(job.id)) {
          seenIds.add(job.id);
          collected.push(job);
          addedInBatch += 1;
        }
      }

      if (collected.length >= this.maxCandidates) {
        if (batch.length >= take) {
          ceilingHit = true;
        }
        break;
      }

      if (batch.length < take || addedInBatch === 0) {
        break;
      }

      const lastRow = batch[batch.length - 1];
      cursor = {
        publishedAt: resolveEffectivePublicDate(lastRow.publishedAt, lastRow.scrapedAt),
        id: lastRow.id,
      };
    }

    if (ceilingHit) {
      logger.warn(
        `[PublicJobsService] Candidate safety ceiling (${this.maxCandidates}) reached for window ${params.window}`,
        {
          module: 'publicWeb',
          metadata: {
            ceiling: this.maxCandidates,
            collected: collected.length,
            window: params.window,
          },
        },
      );
    }

    return collected;
  }

  private buildSortableItems(
    jobs: readonly JobEntity[],
    rawQuery: string,
    canonicalTaxonomyId: string | null,
  ): SortablePublicJob[] {
    if (!rawQuery) {
      return jobs.map((job) => ({
        id: job.id,
        title: job.title,
        company: job.company,
        url: job.url,
        publishedAt: resolveEffectivePublicDate(job.publishedAt, job.scrapedAt),
        score: 0,
        frameworkScore: 0,
        entity: job,
      }));
    }

    const tokens = rawQuery.split(/\s+/).filter(Boolean);
    const taxonomyIds = new Set<string>();
    if (canonicalTaxonomyId) {
      taxonomyIds.add(canonicalTaxonomyId);
    }
    for (const tok of tokens) {
      const resolvedTok = normalizeStackQuery(tok);
      if (resolvedTok.taxonomyId) {
        taxonomyIds.add(resolvedTok.taxonomyId);
      }
    }
    const frameworkIds = Array.from(taxonomyIds);

    const matched: SortablePublicJob[] = [];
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
        const frameworkScore =
          frameworkIds.length > 0
            ? evaluateFrameworkMatch(job, { frameworks: frameworkIds }).scoreBoost
            : 0;
        matched.push({
          id: job.id,
          title: job.title,
          company: job.company,
          url: job.url,
          publishedAt: resolveEffectivePublicDate(job.publishedAt, job.scrapedAt),
          score,
          frameworkScore,
          entity: job,
        });
      }
    }

    return matched;
  }

  public async getPublicJobDetailBySlugOrId(
    slugOrId: string,
  ): Promise<{ entity: JobEntity; dto: PublicJobDto } | null> {
    const { lookupId } = parseJobLookupToken(slugOrId);
    if (!lookupId) {
      return null;
    }

    const job = this.jobRepository.findPublicJobByIdOrPrefix
      ? await this.jobRepository.findPublicJobByIdOrPrefix(lookupId)
      : await this.jobRepository.findById(lookupId);

    if (!job) {
      return null;
    }
    if (job.status !== 'ACTIVE' || (job.analysisStatus && job.analysisStatus !== 'READY')) {
      return null;
    }

    return {
      entity: job,
      dto: this.mapToDto(job),
    };
  }

  public async getActiveSitemapEntries(limit: number = 5000): Promise<SitemapJobRow[]> {
    if (this.jobRepository.findActiveJobsForSitemap) {
      return this.jobRepository.findActiveJobsForSitemap(limit);
    }
    const jobs = await this.jobRepository.findActiveJobs({ limit });
    return jobs.map((job) => ({
      id: job.id,
      title: job.title,
      lastSeenAt: job.lastSeenAt,
      enrichedAt: job.enrichedAt ?? null,
      publishedAt: job.publishedAt,
    }));
  }

  private mapToDto(job: JobEntity): PublicJobDto {
    const effectiveDate = resolveEffectivePublicDate(job.publishedAt, job.scrapedAt);
    const dateSource: JobDateSource = job.dateSource ?? (job.publishedAt ? 'PUBLISHED' : 'SCRAPED');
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
      dateSource,
      applyPath: `/go/${encodeURIComponent(job.id)}`,
      slugPath: buildJobPath(job.title, job.id),
    };
  }
}

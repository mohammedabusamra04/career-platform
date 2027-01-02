import type {
  PrismaClient,
  Prisma,
  Job as PrismaJobRecord,
  JobStatus,
  JobAnalysisStatus,
  ExperienceLevel,
  WorkType,
} from '@prisma/client';
import ms from 'ms';
import { prisma as defaultPrisma } from '../../../shared/database/prisma.service.js';
import type {
  IJobRepository,
  JobEntity,
  NormalizedJobInput,
  JobFilter,
  ExplorerJobQuery,
  PublicJobsRepoQuery,
  PublicStatsCandidateRow,
  SitemapJobRow,
  UpsertResult,
  ExistingDeduplicationMatch,
  JobEnrichmentCompletionInput,
  AnalysisQueueMetrics,
  JobLinkStatus,
  LinkVerificationUpdateInput,
} from './job.repository.interface.js';
import { RETRYABLE_ANALYSIS_ERROR_CODES } from '../enrichment/enrichmentTrigger.js';
import { ARAB_COUNTRY_CODES, ARAB_SOURCES } from '../../matching/hardFilter.engine.js';
import {
  selectPreferredLink,
  mergeDescription,
  mergeSalary,
  mergeSkills,
} from '../../deduplication/listingMerger.service.js';
import { isPlaceholderCompany } from '../sanitization/companySanitizer.js';
import logger from '../../../shared/utils/logger.js';

function resolvePreferredCompany(existingCompany: string, incomingCompany: string): string {
  const existingIsPlaceholder = isPlaceholderCompany(existingCompany);
  const incomingIsPlaceholder = isPlaceholderCompany(incomingCompany);

  if (existingIsPlaceholder && !incomingIsPlaceholder) {
    return incomingCompany;
  }
  if (!existingIsPlaceholder && incomingIsPlaceholder) {
    return existingCompany;
  }
  return incomingCompany || existingCompany;
}

export const DEFAULT_JOB_RETENTION_DAYS = 21;

const EXPLORER_JOB_SELECT = {
  id: true,
  title: true,
  company: true,
  source: true,
  url: true,
  applicationUrl: true,
  location: true,
  country: true,
  remoteScope: true,
  primarySpecialization: true,
  secondarySpecialization: true,
  experienceLevel: true,
  workType: true,
  publishedAt: true,
  scrapedAt: true,
  lastSeenAt: true,
  status: true,
  analysisStatus: true,
} satisfies Prisma.JobSelect;

const EXPLORER_WITH_FRAMEWORKS_SELECT = {
  ...EXPLORER_JOB_SELECT,
  skills: true,
  description: true,
} satisfies Prisma.JobSelect;

type ProjectedExplorerJobRow = Prisma.JobGetPayload<{ select: typeof EXPLORER_JOB_SELECT }> & {
  skills?: string[];
  description?: string;
};

export class PrismaJobRepository implements IJobRepository {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  public async upsertJob(jobData: NormalizedJobInput): Promise<JobEntity> {
    const result = await this.upsertJobWithResult(jobData);
    return result.job;
  }

  public async upsertJobWithResult(jobData: NormalizedJobInput): Promise<UpsertResult> {
    const now = new Date();

    const { record, isNew } = await this.db.$transaction(async (tx) => {
      // 1. Check for exact duplicate via Level 1 deduplicationKey
      let existing = await tx.job.findUnique({
        where: {
          deduplicationKey: jobData.deduplicationKey,
        },
      });

      // 2. If not found by Level 1, check active jobs by Level 2 semanticKey (cross-source duplicate)
      if (!existing && jobData.semanticKey) {
        existing = await tx.job.findFirst({
          where: {
            semanticKey: jobData.semanticKey,
            status: 'ACTIVE',
          },
          orderBy: {
            lastSeenAt: 'desc',
          },
        });
      }

      if (!existing) {
        const effectiveScrapedAt = jobData.scrapedAt ?? now;
        const resolvedDateSource =
          jobData.dateSource ??
          (effectiveScrapedAt.getTime() - jobData.publishedAt.getTime() > ms('5m')
            ? 'PUBLISHED'
            : 'SCRAPED');

        const created = await tx.job.create({
          data: {
            deduplicationKey: jobData.deduplicationKey,
            semanticKey: jobData.semanticKey,
            title: jobData.title,
            company: jobData.company,
            source: jobData.source,
            url: jobData.url,
            applicationUrl: jobData.applicationUrl ?? null,
            location: jobData.location ?? null,
            country: jobData.country ?? null,
            remoteScope: jobData.remoteScope ?? 'UNKNOWN',
            primarySpecialization: jobData.primarySpecialization ?? null,
            secondarySpecialization: jobData.secondarySpecialization ?? null,
            experienceLevel: jobData.experienceLevel ?? 'UNKNOWN',
            workType: jobData.workType ?? 'UNKNOWN',
            description: jobData.description,
            skills: jobData.skills ?? [],
            salaryMin: jobData.salaryMin ?? null,
            salaryMax: jobData.salaryMax ?? null,
            currency: jobData.currency ?? null,
            publishedAt: jobData.publishedAt,
            scrapedAt: effectiveScrapedAt,
            dateSource: resolvedDateSource,
            lastSeenAt: jobData.lastSeenAt ?? now,
            status: jobData.status ?? 'ACTIVE',
            ...(jobData.analysisStatus !== undefined
              ? { analysisStatus: jobData.analysisStatus }
              : {}),
            ...(jobData.analysisAttempts !== undefined
              ? { analysisAttempts: jobData.analysisAttempts }
              : {}),
            ...(jobData.lastAnalysisError !== undefined
              ? { lastAnalysisError: jobData.lastAnalysisError }
              : {}),
            ...(jobData.enrichedAt !== undefined ? { enrichedAt: jobData.enrichedAt } : {}),
          },
        });
        return { record: created, isNew: true };
      }

      // Merge data preserving richer non-null fields with intelligent precedence (TASK-28.3)
      const isCrossSourceDuplicate = existing.deduplicationKey !== jobData.deduplicationKey;
      const preserveEnrichedDescription =
        existing.analysisStatus === 'READY' &&
        Boolean(existing.enrichedAt) &&
        existing.description.length > (jobData.description || '').length;

      const mergedDescription = preserveEnrichedDescription
        ? existing.description
        : isCrossSourceDuplicate
          ? mergeDescription(jobData.description, existing.description)
          : jobData.description && jobData.description.trim().length > 0
            ? jobData.description
            : existing.description;

      const mergedSkills = mergeSkills(existing.skills, jobData.skills);

      const preferredUrl = selectPreferredLink(
        jobData.url,
        jobData.source,
        existing.url,
        existing.source,
      );

      const preferredApplicationUrl = selectPreferredLink(
        jobData.applicationUrl,
        jobData.source,
        existing.applicationUrl,
        existing.source,
      );

      const mergedSalary = mergeSalary(
        { min: existing.salaryMin, max: existing.salaryMax, currency: existing.currency },
        { min: jobData.salaryMin, max: jobData.salaryMax, currency: jobData.currency },
      );

      const mergedRemoteScope =
        jobData.remoteScope && jobData.remoteScope !== 'UNKNOWN'
          ? jobData.remoteScope
          : existing.remoteScope;

      const mergedExperienceLevel =
        jobData.experienceLevel && jobData.experienceLevel !== 'UNKNOWN'
          ? jobData.experienceLevel
          : existing.experienceLevel;

      const mergedWorkType =
        jobData.workType && jobData.workType !== 'UNKNOWN' ? jobData.workType : existing.workType;

      const resolvedCompany = resolvePreferredCompany(existing.company, jobData.company);
      const upgradeSemanticKey =
        isPlaceholderCompany(existing.company) &&
        !isPlaceholderCompany(resolvedCompany) &&
        Boolean(jobData.semanticKey);

      const updated = await tx.job.update({
        where: {
          deduplicationKey: existing.deduplicationKey,
        },
        data: {
          title: jobData.title || existing.title,
          company: resolvedCompany,
          ...(upgradeSemanticKey ? { semanticKey: jobData.semanticKey } : {}),
          source: jobData.source || existing.source,
          url: preferredUrl || jobData.url || existing.url,
          applicationUrl:
            preferredApplicationUrl || (jobData.applicationUrl ?? existing.applicationUrl),
          location: jobData.location ?? existing.location,
          country: jobData.country ?? existing.country,
          remoteScope: mergedRemoteScope,
          primarySpecialization: jobData.primarySpecialization ?? existing.primarySpecialization,
          secondarySpecialization:
            jobData.secondarySpecialization ?? existing.secondarySpecialization,
          experienceLevel: mergedExperienceLevel,
          workType: mergedWorkType,
          description: mergedDescription,
          skills: mergedSkills,
          salaryMin: mergedSalary.min,
          salaryMax: mergedSalary.max,
          currency: mergedSalary.currency,
          ...(existing.dateSource !== 'PUBLISHED' && jobData.dateSource === 'PUBLISHED'
            ? {
                publishedAt:
                  jobData.publishedAt.getTime() < existing.publishedAt.getTime()
                    ? jobData.publishedAt
                    : existing.publishedAt,
                dateSource: 'PUBLISHED' as const,
              }
            : {}),
          lastSeenAt: jobData.lastSeenAt ?? now,
        },
      });
      return { record: updated, isNew: false };
    });

    return {
      job: this.mapToEntity(record),
      isNew,
    };
  }

  public async findById(id: string): Promise<JobEntity | null> {
    const record = await this.db.job.findUnique({
      where: { id },
    });

    return record ? this.mapToEntity(record) : null;
  }

  public async findByDeduplicationKey(deduplicationKey: string): Promise<JobEntity | null> {
    const record = await this.db.job.findUnique({
      where: { deduplicationKey },
    });

    return record ? this.mapToEntity(record) : null;
  }

  public async findBySemanticKey(semanticKey: string): Promise<JobEntity | null> {
    const record = await this.db.job.findFirst({
      where: {
        semanticKey,
        status: 'ACTIVE',
      },
      orderBy: {
        lastSeenAt: 'desc',
      },
    });

    return record ? this.mapToEntity(record) : null;
  }

  public async count(status?: JobStatus): Promise<number> {
    return this.db.job.count({
      where: status ? { status } : undefined,
    });
  }

  public async existsAny(): Promise<boolean> {
    await this.db.job.findFirst({ select: { id: true } });
    return true;
  }

  public async findActiveJobsForSpecializations(
    specializations: import('../../../shared/types/domain.types.js').Specialization[],
    limit: number = 250,
    options?: { includeFrameworkFields?: boolean },
  ): Promise<JobEntity[]> {
    const records = await this.db.job.findMany({
      where: {
        status: 'ACTIVE',
        analysisStatus: 'READY',
        OR: [
          { primarySpecialization: { in: specializations } },
          { secondarySpecialization: { in: specializations } },
        ],
      },
      select: options?.includeFrameworkFields
        ? EXPLORER_WITH_FRAMEWORKS_SELECT
        : EXPLORER_JOB_SELECT,
      orderBy: { publishedAt: 'desc' },
      take: limit,
    });

    return records.map((row) => this.mapProjectedRowToEntity(row));
  }

  public async findActiveJobs(filter?: JobFilter): Promise<JobEntity[]> {
    const where: any = {
      status: 'ACTIVE',
    };

    if (filter?.primarySpecialization) {
      where.primarySpecialization = filter.primarySpecialization;
    } else if (filter?.specialization) {
      where.OR = [
        { primarySpecialization: filter.specialization },
        { secondarySpecialization: filter.specialization },
      ];
    }

    if (filter?.secondarySpecialization) {
      where.secondarySpecialization = filter.secondarySpecialization;
    }

    if (filter?.remoteScope) {
      where.remoteScope = filter.remoteScope;
    }

    if (filter?.experienceLevel) {
      where.experienceLevel = filter.experienceLevel;
    }

    if (filter?.workType) {
      where.workType = filter.workType;
    }

    if (filter?.analysisStatus) {
      where.analysisStatus = filter.analysisStatus;
    }

    if (filter?.publishedSince) {
      where.publishedAt = {
        gte: filter.publishedSince,
      };
    }

    const records = await this.db.job.findMany({
      where,
      orderBy: {
        publishedAt: 'desc',
      },
      take: filter?.limit,
      skip: filter?.offset,
    });

    return records.map((r) => this.mapToEntity(r));
  }

  public async findExplorerCandidates(query: ExplorerJobQuery): Promise<JobEntity[]> {
    const excludedTitles = query.excludedTitles ?? [
      'Reset Filter',
      'Manage My Jobs',
      'Jobs with Salaries',
      'Add Job',
    ];

    const whereConditions: Prisma.JobWhereInput[] = [
      {
        status: 'ACTIVE',
        analysisStatus: 'READY',
        title: { notIn: excludedTitles },
        OR: [
          { primarySpecialization: { in: query.specializations } },
          { secondarySpecialization: { in: query.specializations } },
        ],
        ...(query.publishedSince
          ? {
              AND: [
                {
                  publishedAt: { gte: query.publishedSince },
                },
              ],
            }
          : {}),
      },
    ];

    if (query.targetMarkets && query.targetMarkets.length > 0) {
      const marketClauses: Prisma.JobWhereInput[] = [];
      if (query.targetMarkets.includes('GLOBAL_REMOTE')) {
        marketClauses.push(
          { remoteScope: 'WORLDWIDE' },
          { remoteScope: 'REGION' },
          { remoteScope: 'UNKNOWN' },
        );
      }
      if (query.targetMarkets.includes('ARAB_REMOTE')) {
        marketClauses.push(
          { country: { in: Array.from(ARAB_COUNTRY_CODES) } },
          { source: { in: Array.from(ARAB_SOURCES) } },
        );
      }
      if (query.targetMarkets.includes('LOCAL')) {
        if (query.targetCountry) {
          marketClauses.push({ country: query.targetCountry.toUpperCase() });
        } else {
          marketClauses.push({ remoteScope: 'COUNTRY' });
        }
      }
      if (marketClauses.length > 0) {
        whereConditions.push({ OR: marketClauses });
      }
    } else if (query.regionPreference === 'ARAB') {
      whereConditions.push({
        OR: [
          { remoteScope: 'WORLDWIDE' },
          { country: { in: Array.from(ARAB_COUNTRY_CODES) } },
          { source: { in: Array.from(ARAB_SOURCES) } },
        ],
      });
    } else if (query.regionPreference === 'INTERNATIONAL') {
      whereConditions.push({
        OR: [
          { remoteScope: 'WORLDWIDE' },
          { country: { notIn: Array.from(ARAB_COUNTRY_CODES) } },
          { country: null },
        ],
      });
    }

    const records = await this.db.job.findMany({
      where: {
        AND: whereConditions,
      },
      select: query.includeFrameworkFields ? EXPLORER_WITH_FRAMEWORKS_SELECT : EXPLORER_JOB_SELECT,
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: query.limit ?? 250,
    });

    return records.map((row) => this.mapProjectedRowToEntity(row));
  }

  public async findPublicJobsCandidates(query: PublicJobsRepoQuery): Promise<JobEntity[]> {
    return this.findPublicJobsCandidatesPage(query);
  }

  public async findPublicJobsCandidatesPage(query: PublicJobsRepoQuery): Promise<JobEntity[]> {
    const andClauses: Prisma.JobWhereInput[] = [
      {
        OR: [{ publishedAt: { gte: query.since } }, { scrapedAt: { gte: query.since } }],
      },
    ];

    if (query.specializations && query.specializations.length > 0) {
      andClauses.push({
        OR: [
          { primarySpecialization: { in: query.specializations } },
          { secondarySpecialization: { in: query.specializations } },
        ],
      });
    }

    if (query.cursor) {
      andClauses.push({
        OR: [
          { publishedAt: { lt: query.cursor.publishedAt } },
          {
            publishedAt: query.cursor.publishedAt,
            id: { lt: query.cursor.id },
          },
        ],
      });
    }

    const records = await this.db.job.findMany({
      where: {
        status: 'ACTIVE',
        analysisStatus: 'READY',
        AND: andClauses,
        ...(query.workType ? { workType: query.workType } : {}),
      },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: query.pageSize ?? query.limit ?? 500,
    });

    return records.map((r) => this.mapToEntity(r));
  }

  public async findPublicStatsCandidates(since: Date): Promise<PublicStatsCandidateRow[]> {
    const batchSize = 500;
    const safetyCeiling = 10_000;
    const rows: PublicStatsCandidateRow[] = [];
    let cursor: { publishedAt: Date; id: string } | undefined;

    while (rows.length < safetyCeiling) {
      const remaining = safetyCeiling - rows.length;
      const take = Math.min(batchSize, remaining);
      const batch = await this.db.job.findMany({
        where: {
          status: 'ACTIVE',
          analysisStatus: 'READY',
          AND: [
            { OR: [{ publishedAt: { gte: since } }, { scrapedAt: { gte: since } }] },
            ...(cursor
              ? [
                  {
                    OR: [
                      { publishedAt: { lt: cursor.publishedAt } },
                      { publishedAt: cursor.publishedAt, id: { lt: cursor.id } },
                    ],
                  },
                ]
              : []),
          ],
        },
        select: {
          id: true,
          workType: true,
          remoteScope: true,
          primarySpecialization: true,
          title: true,
          skills: true,
          publishedAt: true,
          scrapedAt: true,
          status: true,
          analysisStatus: true,
        },
        orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
        take,
      });

      if (batch.length === 0) {
        break;
      }

      rows.push(...batch);

      if (batch.length < take) {
        break;
      }

      const lastRow = batch[batch.length - 1];
      cursor = { publishedAt: lastRow.publishedAt, id: lastRow.id };
    }

    return rows;
  }

  public async expireStaleJobs(
    retentionDays: number = DEFAULT_JOB_RETENTION_DAYS,
    now: Date = new Date(),
  ): Promise<number> {
    const cutoff = new Date(now.getTime() - retentionDays * ms('1d'));

    const result = await this.db.job.updateMany({
      where: {
        status: 'ACTIVE',
        lastSeenAt: {
          lt: cutoff,
        },
      },
      data: {
        status: 'EXPIRED',
      },
    });

    return result.count;
  }

  public async markJobAsClosed(idOrDeduplicationKey: string, reason?: string): Promise<JobEntity> {
    const existing = await this.db.job.findFirst({
      where: {
        OR: [{ id: idOrDeduplicationKey }, { deduplicationKey: idOrDeduplicationKey }],
      },
    });

    if (!existing) {
      throw new Error(`Job not found with identifier: ${idOrDeduplicationKey}`);
    }

    const updated = await this.db.job.update({
      where: { id: existing.id },
      data: {
        status: 'CLOSED',
      },
    });

    if (reason) {
      logger.info(`[PrismaJobRepository] Closed job ${existing.id} (reason: ${reason})`);
    }

    return this.mapToEntity(updated);
  }

  public async reassignSentJobs(fromJobIds: string[], toJobId: string): Promise<number> {
    const uniqueFromIds = [...new Set(fromJobIds)].filter((id) => id && id !== toJobId);
    if (uniqueFromIds.length === 0) {
      return 0;
    }

    return this.db.$transaction(async (tx) => {
      const existingWinnerSent = await tx.sentJob.findMany({
        where: { jobId: toJobId },
        select: { userId: true },
      });
      const recipientUserIds = new Set(existingWinnerSent.map((row) => row.userId));

      const loserSentRows = await tx.sentJob.findMany({
        where: { jobId: { in: uniqueFromIds } },
        orderBy: { sentAt: 'asc' },
        select: { id: true, userId: true },
      });

      let movedCount = 0;
      for (const row of loserSentRows) {
        if (recipientUserIds.has(row.userId)) {
          await tx.sentJob.delete({ where: { id: row.id } });
          continue;
        }

        await tx.sentJob.update({
          where: { id: row.id },
          data: { jobId: toJobId },
        });
        recipientUserIds.add(row.userId);
        movedCount++;
      }

      return movedCount;
    });
  }

  public async findActiveJobIdentities(): Promise<
    Pick<
      JobEntity,
      'id' | 'title' | 'company' | 'url' | 'applicationUrl' | 'publishedAt' | 'createdAt'
    >[]
  > {
    return this.db.job.findMany({
      where: { status: 'ACTIVE' },
      select: {
        id: true,
        title: true,
        company: true,
        url: true,
        applicationUrl: true,
        publishedAt: true,
        createdAt: true,
      },
      orderBy: { publishedAt: 'desc' },
    });
  }

  public async updateStatus(id: string, status: JobStatus): Promise<JobEntity> {
    const updated = await this.db.job.update({
      where: { id },
      data: { status },
    });

    return this.mapToEntity(updated);
  }

  public async findExistingByKeys(
    deduplicationKeys: string[],
    semanticKeys: string[],
  ): Promise<ExistingDeduplicationMatch[]> {
    const cleanDedupKeys = deduplicationKeys.filter(Boolean);
    const cleanSemanticKeys = semanticKeys.filter(Boolean);
    if (cleanDedupKeys.length === 0 && cleanSemanticKeys.length === 0) {
      return [];
    }

    const orClauses: Prisma.JobWhereInput[] = [];
    if (cleanDedupKeys.length > 0) {
      orClauses.push({ deduplicationKey: { in: cleanDedupKeys } });
    }
    if (cleanSemanticKeys.length > 0) {
      orClauses.push({ semanticKey: { in: cleanSemanticKeys }, status: 'ACTIVE' });
    }

    const rows = await this.db.job.findMany({
      where: { OR: orClauses },
      select: {
        id: true,
        deduplicationKey: true,
        semanticKey: true,
        analysisStatus: true,
        status: true,
        primarySpecialization: true,
        secondarySpecialization: true,
        remoteScope: true,
        country: true,
        experienceLevel: true,
        workType: true,
        enrichedAt: true,
      },
    });

    return rows.map((row) => ({
      ...row,
      semanticKey: row.semanticKey || `__no_semantic__:${row.id}`,
    }));
  }

  public async claimPendingJobsForEnrichment(
    limit: number,
    options?: { jobIds?: string[]; excludeJobIds?: string[]; maxAttempts?: number },
  ): Promise<JobEntity[]> {
    return this.db.$transaction(async (tx) => {
      const idFilter: Prisma.StringFilter | undefined =
        options?.jobIds && options.jobIds.length > 0
          ? {
              in: options.jobIds,
              ...(options.excludeJobIds && options.excludeJobIds.length > 0
                ? { notIn: options.excludeJobIds }
                : {}),
            }
          : options?.excludeJobIds && options.excludeJobIds.length > 0
            ? { notIn: options.excludeJobIds }
            : undefined;

      const candidates = await tx.job.findMany({
        where: {
          status: 'ACTIVE',
          analysisStatus: 'PENDING',
          ...(idFilter ? { id: idFilter } : {}),
          ...(options?.maxAttempts !== undefined
            ? { analysisAttempts: { lt: options.maxAttempts } }
            : {}),
        },
        orderBy: { createdAt: 'asc' },
        take: limit,
      });

      const claimed: PrismaJobRecord[] = [];
      for (const candidate of candidates) {
        const res = await tx.job.updateMany({
          where: { id: candidate.id, analysisStatus: 'PENDING' },
          data: { analysisStatus: 'PROCESSING' },
        });
        if (res.count === 1) {
          claimed.push({ ...candidate, analysisStatus: 'PROCESSING' });
        }
      }

      return claimed.map((row) => this.mapToEntity(row));
    });
  }

  public async markJobAnalysisReady(
    id: string,
    update: JobEnrichmentCompletionInput,
  ): Promise<JobEntity> {
    const updated = await this.db.job.update({
      where: { id },
      data: {
        description: update.description,
        primarySpecialization: update.primarySpecialization,
        secondarySpecialization: update.secondarySpecialization,
        remoteScope: update.remoteScope,
        country: update.country,
        experienceLevel: update.experienceLevel,
        workType: update.workType,
        analysisStatus: 'READY',
        lastAnalysisError: null,
        enrichedAt: update.enrichedAt ?? new Date(),
      },
    });

    return this.mapToEntity(updated);
  }

  public async markJobAnalysisRetryOrFailed(
    id: string,
    errorMessage: string,
    maxAttempts: number,
    options?: { markClosed?: boolean; markTerminal?: boolean },
  ): Promise<JobEntity> {
    const updated = await this.db.$transaction(async (tx) => {
      const incremented = await tx.job.update({
        where: { id },
        data: {
          analysisAttempts: { increment: 1 },
          lastAnalysisError: errorMessage,
        },
      });

      const shouldFail =
        Boolean(options?.markClosed) ||
        Boolean(options?.markTerminal) ||
        incremented.analysisAttempts >= maxAttempts;
      const nextAnalysisStatus: JobAnalysisStatus = shouldFail ? 'FAILED' : 'PENDING';

      return tx.job.update({
        where: { id },
        data: {
          analysisStatus: nextAnalysisStatus,
          ...(options?.markClosed ? { status: 'CLOSED' } : {}),
        },
      });
    });

    return this.mapToEntity(updated);
  }

  public async requeueFailedAnalyses(batchSize: number = 100): Promise<number> {
    const safeBatchSize = Math.max(1, Math.floor(batchSize));
    const retryableWhere: Prisma.JobWhereInput = {
      status: 'ACTIVE',
      analysisStatus: 'FAILED',
      OR: [
        { lastAnalysisError: { in: [...RETRYABLE_ANALYSIS_ERROR_CODES] } },
        { lastAnalysisError: { contains: 'aborted', mode: 'insensitive' } },
        { lastAnalysisError: { contains: 'timeout', mode: 'insensitive' } },
        { lastAnalysisError: { contains: 'timed out', mode: 'insensitive' } },
      ],
    };

    let totalRequeued = 0;

    while (true) {
      const batch = await this.db.job.findMany({
        where: retryableWhere,
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take: safeBatchSize,
      });

      if (batch.length === 0) {
        break;
      }

      const ids = batch.map((row) => row.id);
      const updated = await this.db.job.updateMany({
        where: {
          id: { in: ids },
          analysisStatus: 'FAILED',
        },
        data: {
          analysisStatus: 'PENDING',
          analysisAttempts: 0,
        },
      });

      totalRequeued += updated.count;

      if (batch.length < safeBatchSize || updated.count === 0) {
        break;
      }
    }

    return totalRequeued;
  }

  public async getAnalysisQueueMetrics(): Promise<AnalysisQueueMetrics> {
    const grouped = await this.db.job.groupBy({
      by: ['analysisStatus'],
      _count: { _all: true },
    });

    const metrics: AnalysisQueueMetrics = {
      pending: 0,
      processing: 0,
      ready: 0,
      failed: 0,
    };

    for (const row of grouped) {
      const count = row._count._all;
      if (row.analysisStatus === 'PENDING') metrics.pending = count;
      else if (row.analysisStatus === 'PROCESSING') metrics.processing = count;
      else if (row.analysisStatus === 'READY') metrics.ready = count;
      else if (row.analysisStatus === 'FAILED') metrics.failed = count;
    }

    return metrics;
  }

  public async findActiveJobsForLinkSweep(options: {
    since: Date;
    staleBefore?: Date;
    limit: number;
  }): Promise<JobEntity[]> {
    const take = Math.max(1, Math.floor(options.limit));
    const rows = await this.db.job.findMany({
      where: {
        status: 'ACTIVE',
        publishedAt: { gte: options.since },
        ...(options.staleBefore
          ? {
              OR: [{ linkCheckedAt: null }, { linkCheckedAt: { lt: options.staleBefore } }],
            }
          : {}),
      },
      orderBy: [
        { linkCheckedAt: { sort: 'asc', nulls: 'first' } },
        { publishedAt: 'desc' },
        { id: 'asc' },
      ],
      take,
    });

    return rows.map((row) => this.mapToEntity(row));
  }

  public async recordLinkVerificationResults(
    verdicts: readonly LinkVerificationUpdateInput[],
  ): Promise<{ updated: number; expired: number }> {
    if (verdicts.length === 0) {
      return { updated: 0, expired: 0 };
    }

    // One timestamp for the whole sweep. Stamping every verdict separately turned
    // this into one updateMany per link inside a single interactive transaction,
    // which outlived Prisma's transaction window and failed the run (TASK-80).
    const checkedAt = verdicts.reduce(
      (latest, verdict) => (verdict.checkedAt > latest ? verdict.checkedAt : latest),
      verdicts[0]!.checkedAt,
    );

    const grouped = new Map<JobLinkStatus, string[]>();
    for (const verdict of verdicts) {
      const ids = grouped.get(verdict.linkStatus);
      if (ids) {
        ids.push(verdict.jobId);
      } else {
        grouped.set(verdict.linkStatus, [verdict.jobId]);
      }
    }

    return this.db.$transaction(async (tx) => {
      let updated = 0;
      let expired = 0;

      for (const [linkStatus, ids] of grouped.entries()) {
        const result = await tx.job.updateMany({
          where: { id: { in: ids } },
          data: {
            linkStatus,
            linkCheckedAt: checkedAt,
            ...(linkStatus === 'DEAD' ? { status: 'EXPIRED' } : {}),
          },
        });
        updated += result.count;
        if (linkStatus === 'DEAD') {
          expired += result.count;
        }
      }

      return { updated, expired };
    });
  }

  public async findJobsPage(options: {
    cursorId?: string;
    limit: number;
    status?: JobStatus;
  }): Promise<JobEntity[]> {
    const take = Math.max(1, Math.floor(options.limit));
    const rows = await this.db.job.findMany({
      where: {
        ...(options.status ? { status: options.status } : {}),
        ...(options.cursorId ? { id: { gt: options.cursorId } } : {}),
      },
      orderBy: { id: 'asc' },
      take,
    });

    return rows.map((row) => this.mapToEntity(row));
  }

  public async updateJobFingerprints(
    updates: readonly { id: string; deduplicationKey: string; semanticKey: string }[],
  ): Promise<number> {
    if (updates.length === 0) {
      return 0;
    }

    return this.db.$transaction(async (tx) => {
      let updated = 0;
      for (const item of updates) {
        const res = await tx.job.updateMany({
          where: { id: item.id },
          data: {
            deduplicationKey: item.deduplicationKey,
            semanticKey: item.semanticKey,
          },
        });
        updated += res.count;
      }
      return updated;
    });
  }

  public async markJobsClosedWithReason(
    updates: readonly { id: string; reason: string; archivedDeduplicationKey?: string }[],
  ): Promise<number> {
    if (updates.length === 0) {
      return 0;
    }

    return this.db.$transaction(async (tx) => {
      let closed = 0;
      for (const item of updates) {
        const res = await tx.job.updateMany({
          where: { id: item.id, status: { not: 'CLOSED' } },
          data: {
            status: 'CLOSED',
            lastAnalysisError: item.reason,
            ...(item.archivedDeduplicationKey
              ? { deduplicationKey: item.archivedDeduplicationKey }
              : {}),
          },
        });
        closed += res.count;
      }
      return closed;
    });
  }

  public async flagNonTechJobs(
    flags: readonly { id: string; reasonCode: string }[],
  ): Promise<number> {
    if (flags.length === 0) {
      return 0;
    }

    return this.db.$transaction(async (tx) => {
      let flagged = 0;
      for (const item of flags) {
        const res = await tx.job.updateMany({
          where: { id: item.id, status: 'ACTIVE' },
          data: { lastAnalysisError: item.reasonCode },
        });
        flagged += res.count;
      }
      return flagged;
    });
  }

  public async deleteJobsByIds(ids: readonly string[]): Promise<number> {
    if (ids.length === 0) {
      return 0;
    }

    const res = await this.db.job.deleteMany({
      where: { id: { in: [...ids] } },
    });
    return res.count;
  }

  public async updateJobTagging(
    updates: readonly { id: string; experienceLevel: ExperienceLevel; workType: WorkType }[],
  ): Promise<number> {
    if (updates.length === 0) {
      return 0;
    }

    return this.db.$transaction(async (tx) => {
      let updated = 0;
      for (const item of updates) {
        const res = await tx.job.updateMany({
          where: { id: item.id },
          data: {
            experienceLevel: item.experienceLevel,
            workType: item.workType,
          },
        });
        updated += res.count;
      }
      return updated;
    });
  }

  public async findPublicJobByIdOrPrefix(token: string): Promise<JobEntity | null> {
    const cleaned = token.trim().toLowerCase();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(cleaned);
    const isHexPrefix = /^[0-9a-f]{8}$/.test(cleaned);
    if (!isUuid && !isHexPrefix) {
      return null;
    }

    const record = await this.db.job.findFirst({
      where: {
        id: isUuid ? cleaned : { startsWith: cleaned },
        status: 'ACTIVE',
        analysisStatus: 'READY',
      },
    });
    return record ? this.mapToEntity(record) : null;
  }

  public async findActiveJobsForSitemap(limit: number = 5000): Promise<SitemapJobRow[]> {
    const since = new Date(Date.now() - ms('30d'));
    return this.db.job.findMany({
      where: {
        status: 'ACTIVE',
        analysisStatus: 'READY',
        linkStatus: { not: 'DEAD' },
        publishedAt: { gte: since },
      },
      select: {
        id: true,
        title: true,
        lastSeenAt: true,
        enrichedAt: true,
        publishedAt: true,
      },
      orderBy: { publishedAt: 'desc' },
      take: limit,
    });
  }

  private mapProjectedRowToEntity(row: ProjectedExplorerJobRow): JobEntity {
    return {
      id: row.id,
      deduplicationKey: '',
      semanticKey: '',
      title: row.title,
      company: row.company,
      source: row.source,
      url: row.url,
      applicationUrl: row.applicationUrl,
      location: row.location,
      country: row.country,
      remoteScope: row.remoteScope,
      primarySpecialization: row.primarySpecialization,
      secondarySpecialization: row.secondarySpecialization,
      experienceLevel: row.experienceLevel,
      workType: row.workType,
      description: row.description ?? '',
      skills: Array.isArray(row.skills) ? row.skills : [],
      salaryMin: null,
      salaryMax: null,
      currency: null,
      publishedAt: row.publishedAt,
      scrapedAt: row.scrapedAt,
      lastSeenAt: row.lastSeenAt,
      status: row.status,
      analysisStatus: row.analysisStatus,
    };
  }

  private mapToEntity(row: PrismaJobRecord): JobEntity {
    return {
      id: row.id,
      deduplicationKey: row.deduplicationKey,
      semanticKey: row.semanticKey,
      title: row.title,
      company: row.company,
      source: row.source,
      url: row.url,
      applicationUrl: row.applicationUrl,
      location: row.location,
      country: row.country,
      remoteScope: row.remoteScope,
      primarySpecialization: row.primarySpecialization,
      secondarySpecialization: row.secondarySpecialization,
      experienceLevel: row.experienceLevel,
      workType: row.workType,
      description: row.description,
      skills: row.skills,
      salaryMin: row.salaryMin,
      salaryMax: row.salaryMax,
      currency: row.currency,
      publishedAt: row.publishedAt,
      scrapedAt: row.scrapedAt,
      dateSource: row.dateSource,
      lastSeenAt: row.lastSeenAt,
      status: row.status,
      linkStatus: row.linkStatus,
      linkCheckedAt: row.linkCheckedAt,
      analysisStatus: row.analysisStatus,
      analysisAttempts: row.analysisAttempts,
      lastAnalysisError: row.lastAnalysisError,
      enrichedAt: row.enrichedAt,
      createdAt: row.createdAt,
    };
  }
}

export const jobRepository = new PrismaJobRepository();

import ms from 'ms';
import { JobSourceType, type Job, type JobSearchQuery } from './job.types.js';
import { JobSourceCoordinator } from './sources/core/jobSourceCoordinator.js';
import { validateJob } from './job.validator.js';
import { normalizeJob, type RawJob } from './job.normalizer.js';
import { unwrapRedirectUrl } from './sanitization/redirectUrl.js';
import type {
  ExistingDeduplicationMatch,
  IJobRepository,
  NormalizedJobInput,
} from './repositories/job.repository.interface.js';
import { DeduplicationService } from '../deduplication/deduplication.service.js';
import { FingerprintService } from '../deduplication/fingerprint.service.js';
import {
  DeterministicJobClassifier,
  deterministicJobClassifier,
  type AmbiguityResolver,
} from './classifier/job.classifier.js';
import { JobDetailEnricher } from './jobDetailEnricher.js';
import {
  HYBRID_API_OR_FALLBACK_SOURCES,
  isSnippetSource,
  normalizeSourceKey,
  resolveInitialAnalysisStatus,
} from './enrichment/enrichmentTrigger.js';
import type { IJobEnrichmentQueue } from './enrichment/jobEnrichmentQueue.js';
import { Specialization } from '../../shared/types/domain.types.js';
import {
  AdvisoryLockService,
  JOB_COLLECTION_ADVISORY_LOCK_ID,
  type IAdvisoryLockService,
} from '../../shared/database/advisoryLock.service.js';
import logger from '../../shared/utils/logger.js';

export interface SourceExecutionStat {
  source: string;
  status: 'fulfilled' | 'rejected' | 'timeout' | 'circuit_open';
  jobCount: number;
  durationMs: number;
  error?: string;
}

export interface CollectionStats {
  runId: string;
  durationMs: number;
  sourcesAttempted: number;
  sourcesFailed: number;
  totalFetched: number;
  newJobsInserted: number;
  existingJobsUpdated: number;
  duplicatesDropped: number;
  enqueuedForEnrichment?: number;
  sourcesBreakdown?: SourceExecutionStat[];
  timestamp: string;
}

export interface CollectionCycleResult {
  runId: string;
  executed: boolean;
  skippedReason?: string;
  stats?: CollectionStats;
}

export interface ExternalJobIngestInput {
  title: string;
  company: string;
  location?: string;
  url: string;
  description?: string;
  publishedAt?: string | number | Date;
  source?: string;
}

export interface IngestJobsResult {
  received: number;
  valid: number;
  unique: number;
  inserted: number;
  updated: number;
  droppedNonTechnical: number;
  droppedDuplicates: number;
}

export interface IPruningRunner {
  runAllPruning(options?: { verifyAggregatorLinks?: boolean }): Promise<unknown>;
}

export class JobCollectionService {
  private lastStats: CollectionStats | null = null;
  private readonly history: CollectionStats[] = [];
  private static readonly MAX_HISTORY_SIZE = 10;

  constructor(
    private readonly sourceManager: JobSourceCoordinator,
    private readonly jobRepository?: IJobRepository,
    private readonly deduplicationService?: DeduplicationService,
    private readonly fingerprintService?: FingerprintService,
    private readonly classifier: DeterministicJobClassifier = deterministicJobClassifier,
    private readonly advisoryLock: IAdvisoryLockService = new AdvisoryLockService(),
    private readonly ambiguityResolver?: AmbiguityResolver,
    _detailEnricher?: JobDetailEnricher,
    private readonly pruningRunner?: IPruningRunner,
    private readonly enrichmentQueue?: IJobEnrichmentQueue,
    private readonly enrichmentWorker?: { triggerSoon?: () => void },
  ) {}

  /**
   * Decoupled Collection Pipeline Engine (TASK-26.1 & TASK-26.2).
   * Sequence: Harvest Sources -> Normalize & Sanitize -> Two-Tier Deduplicate -> Deterministic Classify -> Upsert to Shared Pool.
   * Concurrency is guarded via PostgreSQL advisory lock (pg_try_advisory_lock).
   */
  public async executeCollectionCycle(options?: {
    force?: boolean;
    query?: JobSearchQuery;
  }): Promise<CollectionCycleResult> {
    const startTime = Date.now();
    const runId = `col_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    // 1. Guard against concurrent collection runs using PostgreSQL advisory locks
    const acquired = await this.advisoryLock.tryAcquire(JOB_COLLECTION_ADVISORY_LOCK_ID);
    if (!acquired && !options?.force) {
      logger.warn(
        `[JobCollectionService] Run ${runId} skipped: PostgreSQL advisory lock already held by another runner.`,
      );
      return {
        runId,
        executed: false,
        skippedReason: 'Advisory lock already held by another runner',
      };
    }

    try {
      logger.info(`[JobCollectionService] Starting independent collection cycle (Run: ${runId})`);

      // 2. Harvest Sources
      let rawJobs: Job[] = [];
      let sourcesAttempted = 0;
      let sourcesFailed = 0;
      let sourcesBreakdown: SourceExecutionStat[] = [];

      if (typeof this.sourceManager.fetchJobsDetailed === 'function') {
        const detailed = await this.sourceManager.fetchJobsDetailed(options?.query);
        rawJobs = detailed.jobs;
        sourcesAttempted = detailed.attempted;
        sourcesFailed = detailed.failed;
        sourcesBreakdown = (detailed.telemetry || []).map((t) => ({
          source: t.source,
          status: t.status,
          jobCount: t.jobCount,
          durationMs: t.durationMs,
          error: t.error,
        }));
      } else {
        rawJobs = await this.sourceManager.fetchJobs(options?.query);
        const telemetry = this.sourceManager.getLastTelemetry();
        sourcesAttempted = telemetry.length;
        sourcesFailed = telemetry.filter((t) => t.status !== 'fulfilled').length;
        sourcesBreakdown = telemetry.map((t) => ({
          source: t.source,
          status: t.status,
          jobCount: t.jobCount,
          durationMs: t.durationMs,
          error: t.error,
        }));
      }

      // 3. Normalize & Sanitize
      const normalizedJobs = rawJobs
        .map((raw) => normalizeJob(raw))
        .filter(validateJob)
        .filter((job) => this.isRecentJob(job));

      // 4. Two-Tier Deduplication (in-batch + pre-enqueue DB PENDING/PROCESSING check)
      let uniqueJobs = normalizedJobs;
      let duplicatesDropped = 0;

      if (this.deduplicationService) {
        const dedupeResult = await this.deduplicationService.deduplicate(normalizedJobs);
        uniqueJobs = dedupeResult.uniqueJobs;
        duplicatesDropped = dedupeResult.duplicateJobs.length;
      }

      // 5. Classify READY jobs immediately, persist raw PENDING jobs without inline HTTP fetches,
      // and enqueue only newly discovered PENDING jobs into the background enrichment queue.
      const fpService = this.fingerprintService ?? new FingerprintService();
      const persistStats = await this.persistAndEnqueueBatch(uniqueJobs, fpService);
      const newJobsInserted = persistStats.inserted;
      const existingJobsUpdated = persistStats.updated;
      const enqueuedForEnrichment = persistStats.enqueued;
      duplicatesDropped += persistStats.skippedInFlight;

      if (this.pruningRunner) {
        try {
          await this.pruningRunner.runAllPruning();
        } catch (pruneErr: unknown) {
          logger.warn(
            `[JobCollectionService] Post-collection pruning failed: ${
              pruneErr instanceof Error ? pruneErr.message : String(pruneErr)
            }`,
          );
        }
      }

      const durationMs = Date.now() - startTime;
      const stats: CollectionStats = {
        runId,
        durationMs,
        sourcesAttempted,
        sourcesFailed,
        totalFetched: rawJobs.length,
        newJobsInserted,
        existingJobsUpdated,
        duplicatesDropped,
        enqueuedForEnrichment,
        sourcesBreakdown,
        timestamp: new Date().toISOString(),
      };

      this.lastStats = stats;
      this.recordHistory(stats);

      // Structured JSON log for operational observability (Loki / Datadog / CloudWatch)
      logger.info(
        `[COLLECTOR_EXECUTION_METRICS] ${JSON.stringify({
          event: 'job_collection_completed',
          runId: stats.runId,
          durationMs: stats.durationMs,
          sourcesAttempted: stats.sourcesAttempted,
          sourcesFailed: stats.sourcesFailed,
          totalFetched: stats.totalFetched,
          newJobsInserted: stats.newJobsInserted,
          existingJobsUpdated: stats.existingJobsUpdated,
          duplicatesDropped: stats.duplicatesDropped,
          enqueuedForEnrichment: stats.enqueuedForEnrichment,
          timestamp: stats.timestamp,
        })}`,
      );

      return {
        runId,
        executed: true,
        stats,
      };
    } finally {
      if (acquired) {
        await this.advisoryLock.release(JOB_COLLECTION_ADVISORY_LOCK_ID);
      }
    }
  }

  /**
   * Backward-compatible collection query method.
   * Fetches, validates, and automatically persists jobs to the database pool
   * so on-demand /jobs queries immediately find them.
   */
  public async collectJobs(query?: JobSearchQuery): Promise<Job[]> {
    const jobs = await this.sourceManager.fetchJobs(query);
    const validJobs = jobs.filter(validateJob).filter((job) => this.isRecentJob(job));

    if (this.jobRepository && validJobs.length > 0) {
      const fpService = this.fingerprintService ?? new FingerprintService();
      const pendingToEnqueue: string[] = [];
      for (const job of validJobs) {
        try {
          const deduplicationKey = fpService.generate(job);
          const semanticKey = fpService.generateSemanticFingerprint(job);
          const initialAnalysisStatus = resolveInitialAnalysisStatus(job);
          const classification = await this.classifyJobOnce(job, deduplicationKey);

          if (classification.isExcluded || !classification.primarySpecialization) {
            continue;
          }

          const input: NormalizedJobInput = {
            deduplicationKey,
            semanticKey,
            title: job.title,
            company: job.company,
            source: job.source,
            url: job.url,
            applicationUrl: job.applicationUrl || null,
            location: job.location || null,
            country: classification.country ?? job.country ?? null,
            remoteScope: classification.remoteScope,
            primarySpecialization: classification.primarySpecialization,
            secondarySpecialization: classification.secondarySpecialization,
            experienceLevel: classification.experienceLevel,
            workType: classification.workType,
            description: job.description || '',
            skills: job.skills || [],
            salaryMin: job.salaryMin ?? null,
            salaryMax: job.salaryMax ?? null,
            currency: job.currency ?? null,
            publishedAt: job.publishedAt || job.publicationDate || new Date(),
            scrapedAt: job.scrapedAt || new Date(),
            lastSeenAt: new Date(),
            status: 'ACTIVE',
            analysisStatus: initialAnalysisStatus,
          };

          if (typeof this.jobRepository.upsertJobWithResult === 'function') {
            const res = await this.jobRepository.upsertJobWithResult(input);
            if (res.isNew && initialAnalysisStatus === 'PENDING') {
              pendingToEnqueue.push(res.job.id);
            }
          } else {
            await this.jobRepository.upsertJob(input);
          }
        } catch (err: unknown) {
          logger.debug(
            `[JobCollectionService] Failed to upsert job in collectJobs: ${(err as Error).message}`,
          );
        }
      }

      if (pendingToEnqueue.length > 0 && this.enrichmentQueue) {
        const enqueued = await this.enrichmentQueue.enqueue(pendingToEnqueue);
        if (enqueued > 0) {
          this.enrichmentWorker?.triggerSoon?.();
        }
      }
    }

    return validJobs;
  }

  public getLastStats(): CollectionStats | null {
    return this.lastStats;
  }

  public setLastStatsForTesting(stats: CollectionStats | null): void {
    this.lastStats = stats;
  }

  public getCollectionHistory(): CollectionStats[] {
    return [...this.history];
  }

  public clearHistoryForTesting(): void {
    this.history.length = 0;
  }

  private recordHistory(stats: CollectionStats): void {
    this.history.unshift(stats);
    if (this.history.length > JobCollectionService.MAX_HISTORY_SIZE) {
      this.history.pop();
    }
  }

  private async persistAndEnqueueBatch(
    uniqueJobs: Job[],
    fpService: FingerprintService,
    defaultSource?: string,
  ): Promise<{
    inserted: number;
    updated: number;
    droppedNonTechnical: number;
    skippedInFlight: number;
    enqueued: number;
  }> {
    if (!this.jobRepository || uniqueJobs.length === 0) {
      return { inserted: 0, updated: 0, droppedNonTechnical: 0, skippedInFlight: 0, enqueued: 0 };
    }

    const keyedJobs = uniqueJobs.map((job) => ({
      job,
      deduplicationKey: fpService.generate(job),
      semanticKey: fpService.generateSemanticFingerprint(job),
    }));

    const existingByDedup = new Map<string, ExistingDeduplicationMatch>();
    const existingBySemantic = new Map<string, ExistingDeduplicationMatch>();

    if (typeof this.jobRepository.findExistingByKeys === 'function') {
      const matches = await this.jobRepository.findExistingByKeys(
        keyedJobs.map((k) => k.deduplicationKey),
        keyedJobs.map((k) => k.semanticKey),
      );
      for (const match of matches) {
        existingByDedup.set(match.deduplicationKey, match);
        if (match.status === 'ACTIVE') {
          existingBySemantic.set(match.semanticKey, match);
        }
      }
    }

    let inserted = 0;
    let updated = 0;
    let droppedNonTechnical = 0;
    let skippedInFlight = 0;
    const pendingJobIdsToEnqueue: string[] = [];

    for (const { job, deduplicationKey, semanticKey } of keyedJobs) {
      const existing = existingByDedup.get(deduplicationKey) ?? existingBySemantic.get(semanticKey);

      // Include existing PENDING and PROCESSING jobs in deduplication so repeated harvest
      // cycles never re-enqueue or overwrite in-flight background work.
      if (
        existing &&
        (existing.analysisStatus === 'PENDING' || existing.analysisStatus === 'PROCESSING')
      ) {
        skippedInFlight++;
        continue;
      }

      const initialAnalysisStatus = resolveInitialAnalysisStatus(job);
      const sourceKey = normalizeSourceKey(job.source || defaultSource);
      const deferAiUntilEnriched =
        initialAnalysisStatus === 'PENDING' &&
        (isSnippetSource(sourceKey) || HYBRID_API_OR_FALLBACK_SOURCES.has(sourceKey));

      const classification = deferAiUntilEnriched
        ? this.classifier.classify(job)
        : await this.classifyJobOnce(job, deduplicationKey, existing);

      if (classification.isExcluded) {
        logger.info(
          `[JobCollectionService] Dropping non-technical job: "${job.title}" (${classification.exclusionReason || 'Non-technical'})`,
        );
        droppedNonTechnical++;
        continue;
      }

      if (!classification.primarySpecialization && !deferAiUntilEnriched) {
        logger.info(
          `[JobCollectionService] Dropping non-technical job: "${job.title}" (Non-technical)`,
        );
        droppedNonTechnical++;
        continue;
      }

      const primarySpecialization =
        classification.primarySpecialization ?? Specialization.FULLSTACK;

      const input: NormalizedJobInput = {
        deduplicationKey,
        semanticKey,
        title: job.title,
        company: job.company,
        source: job.source || defaultSource || JobSourceType.OTHER,
        url: job.url,
        applicationUrl: job.applicationUrl || null,
        location: job.location || null,
        country: classification.country ?? job.country ?? null,
        remoteScope: classification.remoteScope,
        primarySpecialization,
        secondarySpecialization: classification.secondarySpecialization,
        experienceLevel: classification.experienceLevel,
        workType: classification.workType,
        description: job.description || '',
        skills: job.skills || [],
        salaryMin: job.salaryMin ?? null,
        salaryMax: job.salaryMax ?? null,
        currency: job.currency ?? null,
        publishedAt: job.publishedAt || job.publicationDate || new Date(),
        scrapedAt: job.scrapedAt || new Date(),
        lastSeenAt: new Date(),
        status: 'ACTIVE',
        analysisStatus: initialAnalysisStatus,
      };

      if (typeof this.jobRepository.upsertJobWithResult === 'function') {
        const res = await this.jobRepository.upsertJobWithResult(input);
        if (res.isNew) {
          inserted++;
          if (initialAnalysisStatus === 'PENDING') {
            pendingJobIdsToEnqueue.push(res.job.id);
          }
        } else {
          updated++;
        }
      } else {
        await this.jobRepository.upsertJob(input);
        inserted++;
      }
    }

    let enqueued = 0;
    if (pendingJobIdsToEnqueue.length > 0 && this.enrichmentQueue) {
      enqueued = await this.enrichmentQueue.enqueue(pendingJobIdsToEnqueue);
      if (enqueued > 0) {
        this.enrichmentWorker?.triggerSoon?.();
      }
    }

    return { inserted, updated, droppedNonTechnical, skippedInFlight, enqueued };
  }

  private async classifyJobOnce(
    job: Job,
    deduplicationKey: string,
    existingMatch?: ExistingDeduplicationMatch,
  ) {
    if (!this.ambiguityResolver) {
      return this.classifier.classify(job);
    }

    if (
      existingMatch &&
      existingMatch.remoteScope !== 'UNKNOWN' &&
      existingMatch.primarySpecialization
    ) {
      return {
        primarySpecialization: existingMatch.primarySpecialization,
        secondarySpecialization: existingMatch.secondarySpecialization,
        remoteScope: existingMatch.remoteScope,
        country: existingMatch.country,
        experienceLevel: existingMatch.experienceLevel,
        workType: existingMatch.workType,
        confidence: 0.9,
        classificationMethod: 'RULE_TITLE' as const,
        isExcluded: false,
      };
    }

    if (this.jobRepository && typeof this.jobRepository.findByDeduplicationKey === 'function') {
      try {
        const existing = await this.jobRepository.findByDeduplicationKey(deduplicationKey);
        if (existing && existing.remoteScope !== 'UNKNOWN' && existing.primarySpecialization) {
          return {
            primarySpecialization: existing.primarySpecialization,
            secondarySpecialization: existing.secondarySpecialization,
            remoteScope: existing.remoteScope,
            country: existing.country,
            experienceLevel: existing.experienceLevel,
            workType: existing.workType,
            confidence: 0.9,
            classificationMethod: 'RULE_TITLE' as const,
            isExcluded: false,
          };
        }
      } catch (err: unknown) {
        logger.debug(
          `[JobCollectionService] Existing job lookup skipped for ${deduplicationKey}: ${(err as Error).message}`,
        );
      }
    }

    return this.classifier.classifyWithFallback(job, this.ambiguityResolver);
  }

  private isRecentJob(job: Job): boolean {
    if (!job.publicationDate || isNaN(job.publicationDate.getTime())) {
      return true;
    }
    const cutoff = new Date(Date.now() - ms('21d'));
    return job.publicationDate >= cutoff;
  }

  /**
   * Ingests externally provided jobs (e.g. from LinkedIn Gmail alerts via Google Apps Script).
   * Passes them through:
   * 1. Normalization & safe HTML sanitization (JobSourceType.LINKEDIN)
   * 2. Validation & Recency filtering
   * 3. Two-Tier Deduplication (fingerprint & semantic)
   * 4. Deterministic Specialization & Remote Classification
   * 5. Prisma JobRepository Upsert (persisting to shared pool)
   */
  public async ingestJobs(rawJobs: ExternalJobIngestInput[]): Promise<IngestJobsResult> {
    if (!Array.isArray(rawJobs) || rawJobs.length === 0) {
      return {
        received: 0,
        valid: 0,
        unique: 0,
        inserted: 0,
        updated: 0,
        droppedNonTechnical: 0,
        droppedDuplicates: 0,
      };
    }

    // 1. Map to RawJob interface and normalize
    const normalizedJobs = rawJobs
      .map((item) => {
        const resolvedUrl = unwrapRedirectUrl(item.url);
        const resolvedSource = item.source?.trim() || JobSourceType.LINKEDIN;
        const raw: RawJob = {
          title: item.title,
          company: item.company,
          location: item.location,
          url: resolvedUrl,
          applicationUrl: resolvedUrl,
          description: item.description,
          publishedAt: item.publishedAt ?? new Date(),
          publicationDate: item.publishedAt ?? new Date(),
          source: resolvedSource,
        };
        return normalizeJob(raw);
      })
      .filter(validateJob)
      .filter((job) => this.isRecentJob(job));

    const validCount = normalizedJobs.length;

    // 2. Two-Tier Deduplication
    let uniqueJobs = normalizedJobs;
    let droppedDuplicates = 0;

    if (this.deduplicationService) {
      const dedupeResult = await this.deduplicationService.deduplicate(normalizedJobs);
      uniqueJobs = dedupeResult.uniqueJobs;
      droppedDuplicates = dedupeResult.duplicateJobs.length;
    }

    // 3. Deterministic Classify & 4. Upsert to Shared Pool (+ enqueue PENDING if needed)
    const fpService = this.fingerprintService ?? new FingerprintService();
    const persistStats = await this.persistAndEnqueueBatch(
      uniqueJobs,
      fpService,
      JobSourceType.LINKEDIN,
    );

    const result: IngestJobsResult = {
      received: rawJobs.length,
      valid: validCount,
      unique: uniqueJobs.length,
      inserted: persistStats.inserted,
      updated: persistStats.updated,
      droppedNonTechnical: persistStats.droppedNonTechnical,
      droppedDuplicates: droppedDuplicates + persistStats.skippedInFlight,
    };

    logger.info(`[JobCollectionService] Ingestion completed: ${JSON.stringify(result)}`);
    return result;
  }
}

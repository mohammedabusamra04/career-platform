import ms from 'ms';
import { z } from 'zod';
import logger from '../../../shared/utils/logger.js';
import type { IJobRepository, JobEntity } from '../repositories/job.repository.interface.js';
import {
  DeterministicJobClassifier,
  deterministicJobClassifier,
  type AmbiguityResolver,
} from '../classifier/job.classifier.js';
import {
  JobDetailEnricher,
  WORKER_FETCH_TIMEOUT_MS,
  WORKER_MAX_HTML_BYTES,
} from '../jobDetailEnricher.js';
import type { Job } from '../job.types.js';
import type { SourceHealthMonitor } from '../sources/core/sourceHealthMonitor.js';
import { DomainRateLimiter } from './domainRateLimiter.js';
import {
  ANALYSIS_ERROR_CODES,
  classifyEnrichmentError,
  type AnalysisErrorCode,
} from './enrichmentTrigger.js';
import type { IJobEnrichmentQueue } from './jobEnrichmentQueue.js';

const analysisMaxAttemptsSchema = z.coerce.number().int().positive().default(5);

/**
 * Resolves and validates ANALYSIS_MAX_ATTEMPTS in src/config/env.ts style (default: 5).
 */
export function resolveAnalysisMaxAttempts(
  rawValue: unknown = process.env.ANALYSIS_MAX_ATTEMPTS,
): number {
  const normalized = typeof rawValue === 'string' && rawValue.trim() === '' ? undefined : rawValue;
  const result = analysisMaxAttemptsSchema.safeParse(normalized);
  if (!result.success) {
    const formatted = result.error.issues.map((issue) => issue.message).join('; ');
    throw new Error(`Environment validation failed [ANALYSIS_MAX_ATTEMPTS]: ${formatted}`);
  }
  return result.data;
}

export interface EnrichmentBatchResult {
  claimed: number;
  ready: number;
  retried: number;
  failed: number;
}

export interface JobEnrichmentWorkerDependencies {
  jobRepository: IJobRepository;
  enrichmentQueue?: IJobEnrichmentQueue;
  detailEnricher?: JobDetailEnricher;
  classifier?: DeterministicJobClassifier;
  ambiguityResolver?: AmbiguityResolver;
  rateLimiter?: DomainRateLimiter;
  sourceHealthMonitor?: SourceHealthMonitor;
}

export interface JobEnrichmentWorkerOptions {
  concurrency?: number;
  batchSize?: number;
  pollIntervalMs?: number;
  maxAttempts?: number;
  baseBackoffMs?: number;
}

/**
 * Background worker that polls/dequeues PENDING jobs, fetches full descriptions
 * with bounded concurrency & per-domain pacing, re-runs DeterministicJobClassifier,
 * and transitions jobs to READY or FAILED with exponential backoff.
 */
export class JobEnrichmentWorker {
  private readonly jobRepository: IJobRepository;
  private readonly enrichmentQueue?: IJobEnrichmentQueue;
  private readonly detailEnricher: JobDetailEnricher;
  private readonly classifier: DeterministicJobClassifier;
  private readonly ambiguityResolver?: AmbiguityResolver;
  private readonly rateLimiter: DomainRateLimiter;
  private readonly sourceHealthMonitor?: SourceHealthMonitor;

  private readonly concurrency: number;
  private readonly batchSize: number;
  private readonly pollIntervalMs: number;
  private readonly maxAttempts: number;
  private readonly baseBackoffMs: number;

  private readonly retryAfterByJobId = new Map<string, number>();
  private isRunning = false;
  private isProcessingBatch = false;
  private pollTimer?: NodeJS.Timeout;

  constructor(deps: JobEnrichmentWorkerDependencies, options: JobEnrichmentWorkerOptions = {}) {
    this.jobRepository = deps.jobRepository;
    this.enrichmentQueue = deps.enrichmentQueue;
    this.detailEnricher =
      deps.detailEnricher ??
      new JobDetailEnricher(null, {
        concurrency: options.concurrency ?? 5,
        timeoutMs: WORKER_FETCH_TIMEOUT_MS,
        maxBytes: WORKER_MAX_HTML_BYTES,
      });
    this.classifier = deps.classifier ?? deterministicJobClassifier;
    this.ambiguityResolver = deps.ambiguityResolver;
    this.rateLimiter = deps.rateLimiter ?? new DomainRateLimiter();
    this.sourceHealthMonitor = deps.sourceHealthMonitor;

    this.concurrency = Math.max(1, options.concurrency ?? 5);
    this.batchSize = Math.max(1, options.batchSize ?? 10);
    this.pollIntervalMs = options.pollIntervalMs ?? ms('60m');
    this.maxAttempts = Math.max(1, options.maxAttempts ?? resolveAnalysisMaxAttempts());
    this.baseBackoffMs = Math.max(0, options.baseBackoffMs ?? ms('5s'));
  }

  public start(): void {
    if (this.isRunning) {
      return;
    }
    this.isRunning = true;
    logger.info(
      `[JobEnrichmentWorker] Started (concurrency=${this.concurrency}, batchSize=${this.batchSize}, pollIntervalMs=${this.pollIntervalMs})`,
    );
    this.schedulePoll(ms('1s'));
  }

  public stop(): void {
    this.isRunning = false;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = undefined;
    }
    logger.info('[JobEnrichmentWorker] Stopped');
  }

  public triggerSoon(): void {
    if (!this.isRunning || this.isProcessingBatch) {
      return;
    }
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = undefined;
    }
    this.schedulePoll(50);
  }

  private schedulePoll(delayMs: number): void {
    if (!this.isRunning) {
      return;
    }
    this.pollTimer = setTimeout(() => {
      void this.runPollTick();
    }, delayMs);
    this.pollTimer.unref?.();
  }

  private async runPollTick(): Promise<void> {
    if (!this.isRunning) {
      return;
    }
    let nextDelay = this.pollIntervalMs;
    try {
      const result = await this.processNextBatch();
      if (result.claimed >= this.batchSize) {
        nextDelay = 100;
      }
    } catch (err: unknown) {
      logger.warn(
        `[JobEnrichmentWorker] Poll tick failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.schedulePoll(nextDelay);
    }
  }

  public async processNextBatch(): Promise<EnrichmentBatchResult> {
    if (this.isProcessingBatch || !this.jobRepository.claimPendingJobsForEnrichment) {
      return { claimed: 0, ready: 0, retried: 0, failed: 0 };
    }

    this.isProcessingBatch = true;
    try {
      const excludeSet = this.collectActiveCooldownIds();
      const excludeJobIds = Array.from(excludeSet);

      const queuedIds = this.enrichmentQueue
        ? await this.enrichmentQueue.dequeueBatch(this.batchSize, excludeSet)
        : [];

      let claimed = await this.jobRepository.claimPendingJobsForEnrichment(this.batchSize, {
        jobIds: queuedIds.length > 0 ? queuedIds : undefined,
        excludeJobIds,
        maxAttempts: this.maxAttempts,
      });

      if (claimed.length === 0 && queuedIds.length > 0) {
        claimed = await this.jobRepository.claimPendingJobsForEnrichment(this.batchSize, {
          excludeJobIds,
          maxAttempts: this.maxAttempts,
        });
      }

      if (claimed.length === 0) {
        return { claimed: 0, ready: 0, retried: 0, failed: 0 };
      }

      let ready = 0;
      let retried = 0;
      let failed = 0;
      let cursor = 0;
      const sourceFailures = new Map<string, { count: number; lastErrorCode: AnalysisErrorCode }>();

      const workerCount = Math.min(this.concurrency, claimed.length);
      const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < claimed.length) {
          const job = claimed[cursor++];
          if (!job) break;
          const result = await this.processSingleJob(job);
          if (result.outcome === 'ready') {
            ready++;
          } else {
            if (result.outcome === 'retried') retried++;
            else failed++;

            if (result.errorCode) {
              const prev = sourceFailures.get(job.source);
              sourceFailures.set(job.source, {
                count: (prev?.count ?? 0) + 1,
                lastErrorCode: result.errorCode,
              });
            }
          }
        }
      });

      await Promise.all(workers);

      for (const [source, info] of sourceFailures.entries()) {
        if (this.sourceHealthMonitor) {
          this.sourceHealthMonitor.recordRun(source, {
            success: false,
            jobCount: 0,
            error: info.lastErrorCode,
          });
        }
        logger.warn(
          `[JobEnrichmentWorker] Source ${source} recorded ${info.count} enrichment failure(s) in batch (lastReason=${info.lastErrorCode})`,
          {
            module: 'jobEnrichmentWorker',
            metadata: {
              source,
              failureCount: info.count,
              lastErrorCode: info.lastErrorCode,
            },
          },
        );
      }

      return { claimed: claimed.length, ready, retried, failed };
    } finally {
      this.isProcessingBatch = false;
    }
  }

  private collectActiveCooldownIds(): Set<string> {
    const now = Date.now();
    const active = new Set<string>();
    for (const [jobId, retryAt] of this.retryAfterByJobId.entries()) {
      if (retryAt <= now) {
        this.retryAfterByJobId.delete(jobId);
      } else {
        active.add(jobId);
      }
    }
    return active;
  }

  private async processSingleJob(
    job: JobEntity,
  ): Promise<{ outcome: 'ready' | 'retried' | 'failed'; errorCode?: AnalysisErrorCode }> {
    const targetUrl = job.applicationUrl || job.url;

    try {
      if (targetUrl && /^https?:\/\//i.test(targetUrl)) {
        await this.rateLimiter.waitForDomainSlot(targetUrl);
      }

      const candidate: Partial<Job> = {
        title: job.title,
        company: job.company,
        source: job.source,
        url: job.url,
        applicationUrl: job.applicationUrl ?? job.url,
        location: job.location ?? undefined,
        country: job.country ?? undefined,
        description: job.description,
        skills: job.skills,
        publicationDate: job.publishedAt,
        publishedAt: job.publishedAt,
        scrapedAt: job.scrapedAt,
      };

      const enrichResult = await this.detailEnricher.enrichJobStrict(candidate);
      const enrichedDescription = (enrichResult.job.description || job.description || '').trim();

      const classificationInput: Partial<Job> = {
        ...candidate,
        description: enrichedDescription,
        ...(enrichResult.details?.jobLocationType === 'TELECOMMUTE' ? { remote: true } : {}),
        ...(enrichResult.details?.applicantLocationRequirements && !candidate.location
          ? { location: enrichResult.details.applicantLocationRequirements }
          : {}),
      };

      const classification = await this.classifier.classifyWithFallback(
        classificationInput,
        this.ambiguityResolver,
      );

      if (classification.isExcluded && this.jobRepository.markJobAnalysisRetryOrFailed) {
        await this.jobRepository.markJobAnalysisRetryOrFailed(
          job.id,
          classification.exclusionReason || 'Excluded after description enrichment',
          this.maxAttempts,
          { markClosed: true },
        );
        this.retryAfterByJobId.delete(job.id);
        return { outcome: 'failed' };
      }

      if (this.jobRepository.markJobAnalysisReady) {
        await this.jobRepository.markJobAnalysisReady(job.id, {
          description: enrichedDescription,
          primarySpecialization:
            classification.primarySpecialization ?? job.primarySpecialization ?? null,
          secondarySpecialization:
            classification.secondarySpecialization ?? job.secondarySpecialization,
          remoteScope:
            classification.remoteScope !== 'UNKNOWN' ? classification.remoteScope : job.remoteScope,
          country: classification.country ?? job.country ?? null,
          experienceLevel:
            classification.experienceLevel !== 'UNKNOWN'
              ? classification.experienceLevel
              : job.experienceLevel,
          workType: classification.workType !== 'UNKNOWN' ? classification.workType : job.workType,
          enrichedAt: new Date(),
        });
      }

      this.retryAfterByJobId.delete(job.id);
      return { outcome: 'ready' };
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const errorCode = classifyEnrichmentError(err);
      logger.debug(
        `[JobEnrichmentWorker] Failed enriching job ${job.id} (${job.source}) [${errorCode}]: ${errorMessage}`,
      );

      if (!this.jobRepository.markJobAnalysisRetryOrFailed) {
        return { outcome: 'failed', errorCode };
      }

      if (errorCode === ANALYSIS_ERROR_CODES.TERMINAL_NOT_FOUND) {
        await this.jobRepository.markJobAnalysisRetryOrFailed(job.id, errorCode, this.maxAttempts, {
          markClosed: true,
        });
        this.retryAfterByJobId.delete(job.id);
        return { outcome: 'failed', errorCode };
      }

      if (
        errorCode === ANALYSIS_ERROR_CODES.TERMINAL_FORBIDDEN ||
        errorCode === ANALYSIS_ERROR_CODES.TERMINAL_UNKNOWN
      ) {
        await this.jobRepository.markJobAnalysisRetryOrFailed(job.id, errorCode, this.maxAttempts, {
          markTerminal: true,
        });
        this.retryAfterByJobId.delete(job.id);
        return { outcome: 'failed', errorCode };
      }

      const updated = await this.jobRepository.markJobAnalysisRetryOrFailed(
        job.id,
        errorCode,
        this.maxAttempts,
      );

      if (updated.analysisStatus === 'FAILED') {
        this.retryAfterByJobId.delete(job.id);
        return { outcome: 'failed', errorCode };
      }

      const attempt = Math.max(1, updated.analysisAttempts ?? (job.analysisAttempts ?? 0) + 1);
      const backoffMs = this.baseBackoffMs * Math.pow(2, attempt - 1);
      if (backoffMs > 0) {
        this.retryAfterByJobId.set(job.id, Date.now() + backoffMs);
      }

      if (this.enrichmentQueue) {
        await this.enrichmentQueue.enqueue([job.id]);
      }

      return { outcome: 'retried', errorCode };
    }
  }
}

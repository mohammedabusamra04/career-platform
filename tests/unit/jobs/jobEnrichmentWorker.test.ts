import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  ANALYSIS_ERROR_CODES,
  classifyEnrichmentError,
} from '../../../src/modules/jobs/enrichment/enrichmentTrigger.js';
import {
  JobEnrichmentWorker,
  resolveAnalysisMaxAttempts,
} from '../../../src/modules/jobs/enrichment/jobEnrichmentWorker.js';
import { DomainRateLimiter } from '../../../src/modules/jobs/enrichment/domainRateLimiter.js';
import type {
  IJobRepository,
  JobEntity,
} from '../../../src/modules/jobs/repositories/job.repository.interface.js';
import { SourceHealthMonitor } from '../../../src/modules/jobs/sources/core/sourceHealthMonitor.js';
import {
  ExperienceLevel,
  JobAnalysisStatus,
  JobStatus,
  RemoteScope,
  Specialization,
  WorkType,
} from '../../../src/shared/types/domain.types.js';
import logger from '../../../src/shared/utils/logger.js';

function makePendingJob(overrides: Partial<JobEntity> = {}): JobEntity {
  const now = new Date();
  const id = overrides.id ?? 'job-enrich-1';
  return {
    id,
    deduplicationKey: `dedup-${id}`,
    semanticKey: `sem-${id}`,
    title: 'Backend Engineer',
    company: 'Acme',
    source: 'narigulf',
    url: `https://example.com/jobs/${id}`,
    applicationUrl: `https://example.com/jobs/${id}`,
    location: 'Dubai',
    country: 'AE',
    remoteScope: RemoteScope.COUNTRY,
    primarySpecialization: Specialization.BACKEND,
    secondarySpecialization: null,
    experienceLevel: ExperienceLevel.MID,
    workType: WorkType.FULL_TIME,
    description: 'Short snippet',
    skills: [],
    salaryMin: null,
    salaryMax: null,
    currency: null,
    publishedAt: now,
    scrapedAt: now,
    lastSeenAt: now,
    status: JobStatus.ACTIVE,
    analysisStatus: JobAnalysisStatus.PENDING,
    analysisAttempts: 0,
    lastAnalysisError: null,
    ...overrides,
  };
}

describe('TASK-73.2: Enrichment Error Classifier & JobEnrichmentWorker', () => {
  const originalMaxAttempts = process.env.ANALYSIS_MAX_ATTEMPTS;

  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.ANALYSIS_MAX_ATTEMPTS;
  });

  afterEach(() => {
    if (originalMaxAttempts === undefined) {
      delete process.env.ANALYSIS_MAX_ATTEMPTS;
    } else {
      process.env.ANALYSIS_MAX_ATTEMPTS = originalMaxAttempts;
    }
  });

  describe('classifyEnrichmentError (pure)', () => {
    it('classifies timeouts and abort errors as RETRYABLE_TIMEOUT', () => {
      expect(classifyEnrichmentError('This operation was aborted')).toBe(
        ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT,
      );
      expect(
        classifyEnrichmentError(new DOMException('The operation was aborted', 'AbortError')),
      ).toBe(ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT);
      expect(classifyEnrichmentError('Request timed out after 8000ms')).toBe(
        ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT,
      );
      expect(classifyEnrichmentError({ statusCode: 408 })).toBe(
        ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT,
      );
      expect(classifyEnrichmentError({ statusCode: 504 })).toBe(
        ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT,
      );
      expect(classifyEnrichmentError('HTTP 503 fetching job detail page')).toBe(
        ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT,
      );
    });

    it('classifies HTTP 403 / forbidden errors as TERMINAL_FORBIDDEN', () => {
      expect(classifyEnrichmentError('HTTP 403 fetching job detail page')).toBe(
        ANALYSIS_ERROR_CODES.TERMINAL_FORBIDDEN,
      );
      expect(classifyEnrichmentError({ statusCode: 403 })).toBe(
        ANALYSIS_ERROR_CODES.TERMINAL_FORBIDDEN,
      );
      expect(classifyEnrichmentError(403)).toBe(ANALYSIS_ERROR_CODES.TERMINAL_FORBIDDEN);
      expect(classifyEnrichmentError('Access Forbidden')).toBe(
        ANALYSIS_ERROR_CODES.TERMINAL_FORBIDDEN,
      );
    });

    it('classifies HTTP 404 errors as TERMINAL_NOT_FOUND', () => {
      expect(classifyEnrichmentError('HTTP 404 fetching job detail page')).toBe(
        ANALYSIS_ERROR_CODES.TERMINAL_NOT_FOUND,
      );
      expect(classifyEnrichmentError({ statusCode: 404 })).toBe(
        ANALYSIS_ERROR_CODES.TERMINAL_NOT_FOUND,
      );
      expect(classifyEnrichmentError(404)).toBe(ANALYSIS_ERROR_CODES.TERMINAL_NOT_FOUND);
    });

    it('classifies unrecognized errors as TERMINAL_UNKNOWN', () => {
      expect(classifyEnrichmentError('Unexpected JSON parse error')).toBe(
        ANALYSIS_ERROR_CODES.TERMINAL_UNKNOWN,
      );
      expect(classifyEnrichmentError('HTTP 500 fetching job detail page')).toBe(
        ANALYSIS_ERROR_CODES.TERMINAL_UNKNOWN,
      );
      expect(classifyEnrichmentError(new Error('Something broke'))).toBe(
        ANALYSIS_ERROR_CODES.TERMINAL_UNKNOWN,
      );
    });
  });

  describe('resolveAnalysisMaxAttempts', () => {
    it('defaults to 5 and validates positive integers from ANALYSIS_MAX_ATTEMPTS', () => {
      expect(resolveAnalysisMaxAttempts(undefined)).toBe(5);
      expect(resolveAnalysisMaxAttempts('')).toBe(5);
      expect(resolveAnalysisMaxAttempts('7')).toBe(7);
      expect(() => resolveAnalysisMaxAttempts('0')).toThrow();
      expect(() => resolveAnalysisMaxAttempts('-3')).toThrow();
      expect(() => resolveAnalysisMaxAttempts('abc')).toThrow();
    });
  });

  describe('JobEnrichmentWorker failure handling', () => {
    it('marks 404 jobs CLOSED with TERMINAL_NOT_FOUND via markClosed and does not re-enqueue', async () => {
      const job = makePendingJob({ id: 'job-404' });
      const enqueueSpy = vi.fn().mockResolvedValue(undefined);
      const markRetryOrFailed = vi.fn().mockResolvedValue({
        ...job,
        status: JobStatus.CLOSED,
        analysisStatus: JobAnalysisStatus.FAILED,
        analysisAttempts: 1,
        lastAnalysisError: ANALYSIS_ERROR_CODES.TERMINAL_NOT_FOUND,
      });

      const repo = {
        claimPendingJobsForEnrichment: vi.fn().mockResolvedValue([job]),
        markJobAnalysisRetryOrFailed: markRetryOrFailed,
      } as unknown as IJobRepository;

      const worker = new JobEnrichmentWorker(
        {
          jobRepository: repo,
          enrichmentQueue: {
            enqueue: enqueueSpy,
            dequeueBatch: vi.fn().mockResolvedValue([]),
          } as any,
          detailEnricher: {
            enrichJobStrict: vi
              .fn()
              .mockRejectedValue(new Error('HTTP 404 fetching job detail page')),
          } as any,
          rateLimiter: new DomainRateLimiter({ minDelayMs: 0 }),
        },
        { maxAttempts: 5, baseBackoffMs: 0 },
      );

      const res = await worker.processNextBatch();

      expect(res).toEqual({ claimed: 1, ready: 0, retried: 0, failed: 1 });
      expect(markRetryOrFailed).toHaveBeenCalledWith(
        'job-404',
        ANALYSIS_ERROR_CODES.TERMINAL_NOT_FOUND,
        5,
        { markClosed: true },
      );
      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it('marks 403 jobs terminal FAILED with TERMINAL_FORBIDDEN and never re-queues', async () => {
      const job = makePendingJob({ id: 'job-403' });
      const enqueueSpy = vi.fn().mockResolvedValue(undefined);
      const markRetryOrFailed = vi.fn().mockResolvedValue({
        ...job,
        status: JobStatus.ACTIVE,
        analysisStatus: JobAnalysisStatus.FAILED,
        analysisAttempts: 1,
        lastAnalysisError: ANALYSIS_ERROR_CODES.TERMINAL_FORBIDDEN,
      });

      const repo = {
        claimPendingJobsForEnrichment: vi.fn().mockResolvedValue([job]),
        markJobAnalysisRetryOrFailed: markRetryOrFailed,
      } as unknown as IJobRepository;

      const worker = new JobEnrichmentWorker(
        {
          jobRepository: repo,
          enrichmentQueue: {
            enqueue: enqueueSpy,
            dequeueBatch: vi.fn().mockResolvedValue([]),
          } as any,
          detailEnricher: {
            enrichJobStrict: vi
              .fn()
              .mockRejectedValue(new Error('HTTP 403 fetching job detail page')),
          } as any,
          rateLimiter: new DomainRateLimiter({ minDelayMs: 0 }),
        },
        { maxAttempts: 5, baseBackoffMs: 0 },
      );

      const res = await worker.processNextBatch();

      expect(res).toEqual({ claimed: 1, ready: 0, retried: 0, failed: 1 });
      expect(markRetryOrFailed).toHaveBeenCalledWith(
        'job-403',
        ANALYSIS_ERROR_CODES.TERMINAL_FORBIDDEN,
        5,
        { markTerminal: true },
      );
      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it('keeps timeout errors retryable with RETRYABLE_TIMEOUT and re-enqueues until ANALYSIS_MAX_ATTEMPTS', async () => {
      process.env.ANALYSIS_MAX_ATTEMPTS = '5';
      const job = makePendingJob({ id: 'job-timeout' });
      const enqueueSpy = vi.fn().mockResolvedValue(undefined);
      const markRetryOrFailed = vi.fn().mockResolvedValue({
        ...job,
        analysisStatus: JobAnalysisStatus.PENDING,
        analysisAttempts: 1,
        lastAnalysisError: ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT,
      });

      const repo = {
        claimPendingJobsForEnrichment: vi.fn().mockResolvedValue([job]),
        markJobAnalysisRetryOrFailed: markRetryOrFailed,
      } as unknown as IJobRepository;

      const worker = new JobEnrichmentWorker(
        {
          jobRepository: repo,
          enrichmentQueue: {
            enqueue: enqueueSpy,
            dequeueBatch: vi.fn().mockResolvedValue([]),
          } as any,
          detailEnricher: {
            enrichJobStrict: vi.fn().mockRejectedValue(new Error('This operation was aborted')),
          } as any,
          rateLimiter: new DomainRateLimiter({ minDelayMs: 0 }),
        },
        { baseBackoffMs: 0 },
      );

      const res = await worker.processNextBatch();

      expect(res).toEqual({ claimed: 1, ready: 0, retried: 1, failed: 0 });
      expect(markRetryOrFailed).toHaveBeenCalledWith(
        'job-timeout',
        ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT,
        5,
      );
      expect(enqueueSpy).toHaveBeenCalledWith(['job-timeout']);
    });

    it('records failure in SourceHealthMonitor if provided or logs one structured warning per source per batch', async () => {
      const jobs = [
        makePendingJob({ id: 'nari-1', source: 'narigulf' }),
        makePendingJob({ id: 'nari-2', source: 'narigulf' }),
      ];
      const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
      const monitor = new SourceHealthMonitor(['narigulf']);

      const repo = {
        claimPendingJobsForEnrichment: vi.fn().mockResolvedValue(jobs),
        markJobAnalysisRetryOrFailed: vi.fn().mockResolvedValue({
          ...jobs[0],
          analysisStatus: JobAnalysisStatus.PENDING,
          analysisAttempts: 1,
          lastAnalysisError: ANALYSIS_ERROR_CODES.RETRYABLE_TIMEOUT,
        }),
      } as unknown as IJobRepository;

      const worker = new JobEnrichmentWorker(
        {
          jobRepository: repo,
          sourceHealthMonitor: monitor,
          detailEnricher: {
            enrichJobStrict: vi.fn().mockRejectedValue(new Error('This operation was aborted')),
          } as any,
          rateLimiter: new DomainRateLimiter({ minDelayMs: 0 }),
        } as any,
        { baseBackoffMs: 0 },
      );

      await worker.processNextBatch();

      expect(monitor.getSourceHealth('narigulf').consecutiveFailures).toBe(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0]?.[0]).toContain('narigulf');
    });
  });
});

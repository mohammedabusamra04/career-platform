import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { JobCollectionService } from '../../src/modules/jobs/job.collection.service.js';
import { JobSourceType, type Job } from '../../src/modules/jobs/job.types.js';
import { DeduplicationService } from '../../src/modules/deduplication/deduplication.service.js';
import { FingerprintService } from '../../src/modules/deduplication/fingerprint.service.js';
import { DeterministicJobClassifier } from '../../src/modules/jobs/classifier/job.classifier.js';
import { JobDetailEnricher } from '../../src/modules/jobs/jobDetailEnricher.js';
import { JobEnrichmentQueue } from '../../src/modules/jobs/enrichment/jobEnrichmentQueue.js';
import { JobEnrichmentWorker } from '../../src/modules/jobs/enrichment/jobEnrichmentWorker.js';
import { DomainRateLimiter } from '../../src/modules/jobs/enrichment/domainRateLimiter.js';
import { JobExplorerService } from '../../src/modules/jobs/jobExplorer.service.js';
import { equivalenceMatchingService } from '../../src/modules/matching/equivalenceMatching.service.js';
import {
  RegionPreference,
  Specialization,
} from '../../src/modules/preferences/preference.taxonomy.js';
import type {
  AnalysisQueueMetrics,
  ExistingDeduplicationMatch,
  ExplorerJobQuery,
  IJobRepository,
  JobEnrichmentCompletionInput,
  JobEntity,
  NormalizedJobInput,
} from '../../src/modules/jobs/repositories/job.repository.interface.js';
import type { IUserPreferenceRepository } from '../../src/modules/preferences/repositories/userPreference.repository.interface.js';
import type { ISentJobRepository } from '../../src/modules/notifications/repositories/sentJob.repository.interface.js';
import type { JobAnalysisStatus } from '../../src/shared/types/domain.types.js';

function createStatefulJobRepository(): {
  repo: IJobRepository;
  records: Map<string, JobEntity>;
} {
  const records = new Map<string, JobEntity>();
  let seq = 1;

  const repo: IJobRepository = {
    upsertJob: async (input: NormalizedJobInput) => {
      const res = await repo.upsertJobWithResult(input);
      return res.job;
    },
    upsertJobWithResult: async (input: NormalizedJobInput) => {
      const existing = [...records.values()].find(
        (r) =>
          r.deduplicationKey === input.deduplicationKey ||
          (r.semanticKey === input.semanticKey && r.status === 'ACTIVE'),
      );

      if (!existing) {
        const created: JobEntity = {
          id: `job-${seq++}`,
          deduplicationKey: input.deduplicationKey,
          semanticKey: input.semanticKey,
          title: input.title,
          company: input.company,
          source: input.source,
          url: input.url,
          applicationUrl: input.applicationUrl ?? null,
          location: input.location ?? null,
          country: input.country ?? null,
          remoteScope: input.remoteScope ?? 'UNKNOWN',
          primarySpecialization: input.primarySpecialization,
          secondarySpecialization: input.secondarySpecialization ?? null,
          experienceLevel: input.experienceLevel ?? 'UNKNOWN',
          workType: input.workType ?? 'UNKNOWN',
          description: input.description,
          skills: input.skills ?? [],
          salaryMin: input.salaryMin ?? null,
          salaryMax: input.salaryMax ?? null,
          currency: input.currency ?? null,
          publishedAt: input.publishedAt,
          scrapedAt: input.scrapedAt ?? new Date(),
          lastSeenAt: input.lastSeenAt ?? new Date(),
          status: input.status ?? 'ACTIVE',
          analysisStatus: input.analysisStatus ?? 'READY',
          analysisAttempts: input.analysisAttempts ?? 0,
          lastAnalysisError: input.lastAnalysisError ?? null,
          enrichedAt: input.enrichedAt ?? null,
          createdAt: new Date(),
        };
        records.set(created.id, created);
        return { job: created, isNew: true };
      }

      const updated: JobEntity = {
        ...existing,
        lastSeenAt: input.lastSeenAt ?? new Date(),
      };
      records.set(existing.id, updated);
      return { job: updated, isNew: false };
    },
    findById: async (id: string) => records.get(id) ?? null,
    findByDeduplicationKey: async (dedupKey: string) =>
      [...records.values()].find((r) => r.deduplicationKey === dedupKey) ?? null,
    findBySemanticKey: async (semKey: string) =>
      [...records.values()].find((r) => r.semanticKey === semKey && r.status === 'ACTIVE') ?? null,
    findExistingByKeys: async (
      dedupKeys: string[],
      semanticKeys: string[],
    ): Promise<ExistingDeduplicationMatch[]> => {
      const dedupSet = new Set(dedupKeys);
      const semSet = new Set(semanticKeys);
      return [...records.values()]
        .filter(
          (r) =>
            dedupSet.has(r.deduplicationKey) ||
            (semSet.has(r.semanticKey) && r.status === 'ACTIVE'),
        )
        .map((r) => ({
          id: r.id,
          deduplicationKey: r.deduplicationKey,
          semanticKey: r.semanticKey,
          analysisStatus: (r.analysisStatus ?? 'READY') as JobAnalysisStatus,
          status: r.status,
          primarySpecialization: r.primarySpecialization,
          secondarySpecialization: r.secondarySpecialization,
          remoteScope: r.remoteScope,
          country: r.country,
          experienceLevel: r.experienceLevel,
          workType: r.workType,
          enrichedAt: r.enrichedAt ?? null,
        }));
    },
    claimPendingJobsForEnrichment: async (limit, options) => {
      const excludeSet = new Set(options?.excludeJobIds ?? []);
      const includeSet =
        options?.jobIds && options.jobIds.length > 0 ? new Set(options.jobIds) : null;

      const claimed: JobEntity[] = [];
      for (const job of records.values()) {
        if (claimed.length >= limit) break;
        if (job.status !== 'ACTIVE' || job.analysisStatus !== 'PENDING') continue;
        if (excludeSet.has(job.id)) continue;
        if (includeSet && !includeSet.has(job.id)) continue;
        if (
          options?.maxAttempts !== undefined &&
          (job.analysisAttempts ?? 0) >= options.maxAttempts
        ) {
          continue;
        }
        job.analysisStatus = 'PROCESSING';
        claimed.push({ ...job });
      }
      return claimed;
    },
    markJobAnalysisReady: async (id: string, update: JobEnrichmentCompletionInput) => {
      const existing = records.get(id)!;
      const updated: JobEntity = {
        ...existing,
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
      };
      records.set(id, updated);
      return updated;
    },
    markJobAnalysisRetryOrFailed: async (id, errorMessage, maxAttempts, options) => {
      const existing = records.get(id)!;
      const attempts = (existing.analysisAttempts ?? 0) + 1;
      const shouldFail = Boolean(options?.markClosed) || attempts >= maxAttempts;
      const updated: JobEntity = {
        ...existing,
        analysisAttempts: attempts,
        lastAnalysisError: errorMessage,
        analysisStatus: shouldFail ? 'FAILED' : 'PENDING',
        status: options?.markClosed ? 'CLOSED' : existing.status,
      };
      records.set(id, updated);
      return updated;
    },
    getAnalysisQueueMetrics: async (): Promise<AnalysisQueueMetrics> => {
      const metrics: AnalysisQueueMetrics = { pending: 0, processing: 0, ready: 0, failed: 0 };
      for (const job of records.values()) {
        if (job.analysisStatus === 'PENDING') metrics.pending++;
        else if (job.analysisStatus === 'PROCESSING') metrics.processing++;
        else if (job.analysisStatus === 'FAILED') metrics.failed++;
        else metrics.ready++;
      }
      return metrics;
    },
    count: async () => records.size,
    findActiveJobs: async () => [...records.values()].filter((j) => j.status === 'ACTIVE'),
    findExplorerCandidates: async (query: ExplorerJobQuery) =>
      [...records.values()].filter(
        (j) =>
          j.status === 'ACTIVE' &&
          j.analysisStatus === 'READY' &&
          (query.specializations.includes(j.primarySpecialization) ||
            (j.secondarySpecialization &&
              query.specializations.includes(j.secondarySpecialization))),
      ),
    findActiveJobsForSpecializations: async (specializations) =>
      [...records.values()].filter(
        (j) =>
          j.status === 'ACTIVE' &&
          j.analysisStatus === 'READY' &&
          (specializations.includes(j.primarySpecialization) ||
            (j.secondarySpecialization && specializations.includes(j.secondarySpecialization))),
      ),
    expireStaleJobs: async () => 0,
    markJobAsClosed: async (id) => records.get(id)!,
    updateStatus: async (id, status) => {
      const existing = records.get(id)!;
      existing.status = status;
      return existing;
    },
  };

  return { repo, records };
}

describe('TASK-62: Background Enrichment Queue, Deduplication & Filtering Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('decouples harvest from inline enrichment, deduplicates PENDING/PROCESSING jobs, transitions PENDING -> PROCESSING -> READY, and gates /jobs + digest delivery to READY only', async () => {
    const { repo, records } = createStatefulJobRepository();
    const fpService = new FingerprintService();
    const dedupeService = new DeduplicationService(fpService);
    const classifier = new DeterministicJobClassifier();
    const enrichmentQueue = new JobEnrichmentQueue(null);
    const enqueueSpy = vi.spyOn(enrichmentQueue, 'enqueue');

    const now = new Date();
    const greenhouseJob: Job = {
      title: 'Senior Backend Engineer',
      company: 'Stripe',
      source: JobSourceType.GREENHOUSE,
      url: 'https://boards.greenhouse.io/stripe/jobs/101',
      applicationUrl: 'https://boards.greenhouse.io/stripe/jobs/101',
      location: 'Remote - Worldwide',
      remote: true,
      description:
        'Full Greenhouse API description for Senior Backend Engineer building Node.js and PostgreSQL distributed payment systems worldwide.',
      skills: ['Node.js', 'PostgreSQL'],
      publicationDate: now,
      publishedAt: now,
      scrapedAt: now,
    };

    const baytSnippetJob: Job = {
      title: 'Software Engineer',
      company: 'BaytTech',
      source: JobSourceType.BAYT,
      url: 'https://www.bayt.com/en/egypt/jobs/software-engineer-555/',
      applicationUrl: 'https://www.bayt.com/en/egypt/jobs/software-engineer-555/',
      location: 'Remote',
      description: 'Software Engineer at BaytTech in Remote',
      skills: [],
      publicationDate: now,
      publishedAt: now,
      scrapedAt: now,
    };

    const mockSourceManager = {
      fetchJobs: vi.fn().mockResolvedValue([greenhouseJob, baytSnippetJob]),
      fetchJobsDetailed: vi.fn().mockResolvedValue({
        attempted: 2,
        succeeded: 2,
        failed: 0,
        jobs: [greenhouseJob, baytSnippetJob],
        telemetry: [],
        durationMs: 40,
      }),
      getLastTelemetry: vi.fn().mockReturnValue([]),
    };

    const mockAdvisoryLock = {
      tryAcquire: vi.fn().mockResolvedValue(true),
      release: vi.fn().mockResolvedValue(true),
      withLock: vi.fn(),
    };

    // Spy on fetch to guarantee harvest() performs ZERO inline JobDetailEnricher HTTP requests
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const collectionService = new JobCollectionService(
      mockSourceManager as any,
      repo,
      dedupeService,
      fpService,
      classifier,
      mockAdvisoryLock,
      undefined,
      undefined,
      undefined,
      enrichmentQueue,
    );

    // 1. Harvest cycle #1
    const cycle1 = await collectionService.executeCollectionCycle();
    expect(cycle1.executed).toBe(true);
    expect(cycle1.stats?.newJobsInserted).toBe(2);
    expect(cycle1.stats?.enqueuedForEnrichment).toBe(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(enqueueSpy).toHaveBeenCalledTimes(1);

    const allStored = [...records.values()];
    const storedGreenhouse = allStored.find((j) => j.source === JobSourceType.GREENHOUSE)!;
    const storedBayt = allStored.find((j) => j.source === JobSourceType.BAYT)!;

    expect(storedGreenhouse.analysisStatus).toBe('READY');
    expect(storedBayt.analysisStatus).toBe('PENDING');
    expect(enqueueSpy).toHaveBeenCalledWith([storedBayt.id]);

    // 2. Harvest cycle #2 while bayt job is still PENDING -> must NOT re-enqueue
    enqueueSpy.mockClear();
    const cycle2 = await collectionService.executeCollectionCycle();
    expect(cycle2.stats?.newJobsInserted).toBe(0);
    expect(cycle2.stats?.enqueuedForEnrichment).toBe(0);
    expect(enqueueSpy).not.toHaveBeenCalled();

    // 3. Simulate PROCESSING state and run harvest cycle #3 -> must NOT re-enqueue or overwrite
    storedBayt.analysisStatus = 'PROCESSING';
    const cycle3 = await collectionService.executeCollectionCycle();
    expect(cycle3.stats?.enqueuedForEnrichment).toBe(0);
    expect(enqueueSpy).not.toHaveBeenCalled();
    expect(storedBayt.analysisStatus).toBe('PROCESSING');

    // Reset back to PENDING for worker processing
    storedBayt.analysisStatus = 'PENDING';

    // 4. Verify /jobs explorer & digest selection exclude PENDING job before worker finishes
    const mockPrefRepo: IUserPreferenceRepository = {
      findByUserId: vi.fn().mockResolvedValue({
        id: 'pref-1',
        userId: 'user-1',
        specializations: [Specialization.BACKEND, Specialization.FULLSTACK],
        regionPreference: RegionPreference.BOTH,
        experienceLevel: 'SENIOR',
        workType: 'FULL_TIME',
        preferenceHash: 'hash-task62',
        updatedAt: new Date(),
      }),
      savePreferences: vi.fn(),
      findByPreferenceHash: vi.fn(),
      findEquivalenceGroups: vi.fn(),
      deleteByUserId: vi.fn(),
    };
    const mockSentRepo: ISentJobRepository = {
      getSentJobIdsForUser: vi.fn().mockResolvedValue(new Set()),
      recordBatchSent: vi.fn(),
      isJobSentToUser: vi.fn(),
      filterUnsentJobsForUser: vi.fn(),
      countSentJobs: vi.fn(),
      deleteSentHistoryForUser: vi.fn(),
      recordFeedback: vi.fn(),
      getFeedback: vi.fn(),
      getFeedbackStats: vi.fn(),
    };

    const explorer = new JobExplorerService({
      jobRepository: repo,
      preferenceRepository: mockPrefRepo,
      sentJobRepository: mockSentRepo,
    });

    const explorerBefore = await explorer.getJobsForUser('user-1', { bypassCache: true });
    expect(explorerBefore.jobs.map((j) => j.id)).toEqual([storedGreenhouse.id]);

    const digestCandidatesBefore = await repo.findActiveJobsForSpecializations!([
      Specialization.BACKEND,
      Specialization.FULLSTACK,
    ]);
    expect(digestCandidatesBefore.map((j) => j.id)).toEqual([storedGreenhouse.id]);

    // 5. Run Background Worker: fetches full HTML, extracts JSON-LD, re-classifies -> READY
    fetchSpy.mockResolvedValueOnce(
      new Response(
        `
          <html>
            <head>
              <script type="application/ld+json">
                {
                  "@context": "https://schema.org",
                  "@type": "JobPosting",
                  "title": "Senior Backend Engineer",
                  "description": "<p>We are seeking a Senior Backend Engineer with 6+ years of Node.js, TypeScript, PostgreSQL, Redis, and Docker experience. 100% Remote Worldwide role.</p>",
                  "jobLocationType": "TELECOMMUTE",
                  "applicantLocationRequirements": { "@type": "Country", "name": "Worldwide" }
                }
              </script>
            </head>
            <body></body>
          </html>
        `,
        { status: 200, headers: { 'Content-Type': 'text/html' } },
      ),
    );

    const worker = new JobEnrichmentWorker(
      {
        jobRepository: repo,
        enrichmentQueue,
        detailEnricher: new JobDetailEnricher(null, { timeoutMs: 2000 }),
        classifier,
        rateLimiter: new DomainRateLimiter({ minDelayMs: 0 }),
      },
      { concurrency: 5, batchSize: 10, maxAttempts: 3, baseBackoffMs: 0 },
    );

    const batchResult = await worker.processNextBatch();
    expect(batchResult).toEqual({ claimed: 1, ready: 1, retried: 0, failed: 0 });

    const enrichedBayt = records.get(storedBayt.id)!;
    expect(enrichedBayt.analysisStatus).toBe('READY');
    expect(enrichedBayt.enrichedAt).toBeInstanceOf(Date);
    expect(enrichedBayt.description).toContain('Node.js, TypeScript, PostgreSQL, Redis');
    expect(enrichedBayt.primarySpecialization).toBe(Specialization.BACKEND);
    expect(enrichedBayt.remoteScope).toBe('WORLDWIDE');

    // 6. Verify /jobs explorer and digest matching now surface BOTH READY jobs
    const explorerAfter = await explorer.getJobsForUser('user-1', { bypassCache: true });
    expect(explorerAfter.jobs.map((j) => j.id)).toContain(storedBayt.id);
    expect(explorerAfter.jobs.map((j) => j.id)).toContain(storedGreenhouse.id);

    const digestCandidatesAfter = await repo.findActiveJobsForSpecializations!([
      Specialization.BACKEND,
    ]);
    const matched = equivalenceMatchingService.matchGroup(
      {
        preferenceHash: 'hash-task62',
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        userIds: ['user-1'],
      },
      digestCandidatesAfter,
    );
    expect(matched.map((m) => m.job.id)).toContain(storedBayt.id);
  });

  it('retries failed fetches with exponential backoff and transitions to FAILED after maxAttempts, excluding FAILED jobs from /jobs and digest', async () => {
    const { repo, records } = createStatefulJobRepository();
    const enrichmentQueue = new JobEnrichmentQueue(null);
    const classifier = new DeterministicJobClassifier();

    const { job: pendingJob } = await repo.upsertJobWithResult({
      deduplicationKey: 'tanqeeb-fail-1',
      semanticKey: 'tanqeeb-sem-1',
      title: 'Backend Developer',
      company: 'TanqeebCo',
      source: JobSourceType.TANQEEB,
      url: 'https://www.tanqeeb.com/jobs/fail-1',
      applicationUrl: 'https://www.tanqeeb.com/jobs/fail-1',
      location: 'Riyadh',
      remoteScope: 'COUNTRY',
      primarySpecialization: Specialization.BACKEND,
      experienceLevel: 'MID',
      workType: 'FULL_TIME',
      description: 'Backend Developer at TanqeebCo in Riyadh',
      publishedAt: new Date(),
      status: 'ACTIVE',
      analysisStatus: 'PENDING',
    });

    await enrichmentQueue.enqueue([pendingJob.id]);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response('Service Unavailable', { status: 503 });
    });

    const worker = new JobEnrichmentWorker(
      {
        jobRepository: repo,
        enrichmentQueue,
        detailEnricher: new JobDetailEnricher(null, { timeoutMs: 500 }),
        classifier,
        rateLimiter: new DomainRateLimiter({ minDelayMs: 0 }),
      },
      { concurrency: 5, batchSize: 10, maxAttempts: 3, baseBackoffMs: 0 },
    );

    // Attempt 1 -> retried (PENDING)
    const r1 = await worker.processNextBatch();
    expect(r1).toEqual({ claimed: 1, ready: 0, retried: 1, failed: 0 });
    expect(records.get(pendingJob.id)?.analysisStatus).toBe('PENDING');
    expect(records.get(pendingJob.id)?.analysisAttempts).toBe(1);
    expect(records.get(pendingJob.id)?.lastAnalysisError).toBe('RETRYABLE_TIMEOUT');

    // Attempt 2 -> retried (PENDING)
    const r2 = await worker.processNextBatch();
    expect(r2).toEqual({ claimed: 1, ready: 0, retried: 1, failed: 0 });
    expect(records.get(pendingJob.id)?.analysisStatus).toBe('PENDING');
    expect(records.get(pendingJob.id)?.analysisAttempts).toBe(2);

    // Attempt 3 -> FAILED
    const r3 = await worker.processNextBatch();
    expect(r3).toEqual({ claimed: 1, ready: 0, retried: 0, failed: 1 });
    expect(records.get(pendingJob.id)?.analysisStatus).toBe('FAILED');
    expect(records.get(pendingJob.id)?.analysisAttempts).toBe(3);

    // Subsequent poll finds nothing to claim
    const r4 = await worker.processNextBatch();
    expect(r4).toEqual({ claimed: 0, ready: 0, retried: 0, failed: 0 });

    // /jobs and digest queries exclude FAILED job
    const explorerCandidates = await repo.findExplorerCandidates({
      specializations: [Specialization.BACKEND],
    });
    expect(explorerCandidates).toHaveLength(0);

    const digestCandidates = await repo.findActiveJobsForSpecializations!([Specialization.BACKEND]);
    expect(digestCandidates).toHaveLength(0);

    const metrics = await repo.getAnalysisQueueMetrics!();
    expect(metrics).toEqual({ pending: 0, processing: 0, ready: 0, failed: 1 });
  });
});

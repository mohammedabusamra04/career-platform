import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  PrismaJobRepository,
  DEFAULT_JOB_RETENTION_DAYS,
  type NormalizedJobInput,
} from '../../../src/modules/jobs/index.js';

describe('PrismaJobRepository - Job Storage & Active Lifecycle (TASK-22)', () => {
  let mockPrisma: any;
  let repository: PrismaJobRepository;

  const sampleJobInput: NormalizedJobInput = {
    deduplicationKey: 'job-hash-12345',
    semanticKey: 'semantic-key-backend-google',
    title: 'Senior Backend Engineer',
    company: 'Tech Corp',
    source: 'linkedin',
    url: 'https://example.com/jobs/123',
    applicationUrl: 'https://example.com/apply/123',
    location: 'Dubai, UAE',
    country: 'UAE',
    remoteScope: 'WORLDWIDE',
    primarySpecialization: 'BACKEND',
    secondarySpecialization: 'DEVOPS',
    experienceLevel: 'SENIOR',
    workType: 'FULL_TIME',
    description: 'We are looking for a Senior Backend Engineer proficient in Node.js and Postgres.',
    skills: ['Node.js', 'PostgreSQL', 'TypeScript'],
    salaryMin: 5000,
    salaryMax: 8000,
    currency: 'USD',
    publishedAt: new Date('2026-10-25T10:00:00Z'),
  };

  const sampleDbRecord = {
    id: 'job-uuid-1',
    ...sampleJobInput,
    applicationUrl: sampleJobInput.applicationUrl!,
    location: sampleJobInput.location!,
    country: sampleJobInput.country!,
    secondarySpecialization: sampleJobInput.secondarySpecialization!,
    salaryMin: sampleJobInput.salaryMin!,
    salaryMax: sampleJobInput.salaryMax!,
    currency: sampleJobInput.currency!,
    status: 'ACTIVE',
    scrapedAt: new Date('2026-10-25T10:05:00Z'),
    lastSeenAt: new Date('2026-10-25T10:05:00Z'),
  };

  beforeEach(() => {
    mockPrisma = {
      job: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        count: vi.fn(),
      },
      $transaction: vi.fn(async (callback: any) => callback(mockPrisma)),
    };
    repository = new PrismaJobRepository(mockPrisma as unknown as PrismaClient);
  });

  describe('upsertJob (TASK-22.1)', () => {
    it('inserts a new job with status ACTIVE and timestamps when deduplicationKey does not exist', async () => {
      mockPrisma.job.findUnique.mockResolvedValue(null);
      mockPrisma.job.create.mockResolvedValue(sampleDbRecord);

      const result = await repository.upsertJob(sampleJobInput);

      expect(mockPrisma.job.findUnique).toHaveBeenCalledWith({
        where: { deduplicationKey: sampleJobInput.deduplicationKey },
      });
      expect(mockPrisma.job.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          deduplicationKey: sampleJobInput.deduplicationKey,
          title: sampleJobInput.title,
          status: 'ACTIVE',
          skills: sampleJobInput.skills,
        }),
      });
      expect(result.id).toBe('job-uuid-1');
      expect(result.status).toBe('ACTIVE');
    });

    it('updates an existing job in-place, bumps lastSeenAt, and updates description and URL', async () => {
      mockPrisma.job.findUnique.mockResolvedValue(sampleDbRecord);

      const updatedInput: NormalizedJobInput = {
        ...sampleJobInput,
        url: 'https://example.com/jobs/123-new-link',
        description: 'Updated comprehensive job description with new team details.',
      };

      const updatedRecord = {
        ...sampleDbRecord,
        url: updatedInput.url,
        description: updatedInput.description,
        lastSeenAt: new Date('2026-10-26T18:00:00Z'),
      };
      mockPrisma.job.update.mockResolvedValue(updatedRecord);

      const result = await repository.upsertJob(updatedInput);

      expect(mockPrisma.job.update).toHaveBeenCalledWith({
        where: { deduplicationKey: sampleJobInput.deduplicationKey },
        data: expect.objectContaining({
          url: 'https://example.com/jobs/123-new-link',
          description: 'Updated comprehensive job description with new team details.',
          lastSeenAt: expect.any(Date),
        }),
      });
      expect(result.url).toBe('https://example.com/jobs/123-new-link');
      expect(result.description).toBe(
        'Updated comprehensive job description with new team details.',
      );
    });

    it('preserves existing non-null fields when incoming update has empty or missing values (no null overwrites)', async () => {
      mockPrisma.job.findUnique.mockResolvedValue(sampleDbRecord);

      const sparseUpdateInput: NormalizedJobInput = {
        deduplicationKey: sampleJobInput.deduplicationKey,
        semanticKey: sampleJobInput.semanticKey,
        title: sampleJobInput.title,
        company: sampleJobInput.company,
        source: sampleJobInput.source,
        url: sampleJobInput.url,
        description: '',
        applicationUrl: null,
        location: null,
        primarySpecialization: 'BACKEND',
        publishedAt: sampleJobInput.publishedAt,
      };

      mockPrisma.job.update.mockResolvedValue(sampleDbRecord);

      await repository.upsertJob(sparseUpdateInput);

      expect(mockPrisma.job.update).toHaveBeenCalledWith({
        where: { deduplicationKey: sampleJobInput.deduplicationKey },
        data: expect.objectContaining({
          description: sampleDbRecord.description,
          applicationUrl: sampleDbRecord.applicationUrl,
          location: sampleDbRecord.location,
          lastSeenAt: expect.any(Date),
        }),
      });
    });

    it('merges incoming skills with existing skills without duplicates', async () => {
      mockPrisma.job.findUnique.mockResolvedValue(sampleDbRecord);

      const inputWithNewSkills: NormalizedJobInput = {
        ...sampleJobInput,
        skills: ['TypeScript', 'Docker', 'Kubernetes'],
      };

      mockPrisma.job.update.mockResolvedValue({
        ...sampleDbRecord,
        skills: ['Node.js', 'PostgreSQL', 'TypeScript', 'Docker', 'Kubernetes'],
      });

      await repository.upsertJob(inputWithNewSkills);

      expect(mockPrisma.job.update).toHaveBeenCalledWith({
        where: { deduplicationKey: sampleJobInput.deduplicationKey },
        data: expect.objectContaining({
          skills: ['Node.js', 'PostgreSQL', 'TypeScript', 'Docker', 'Kubernetes'],
        }),
      });
    });
  });

  describe('findActiveJobs (TASK-22.2)', () => {
    it('filters strictly by status = ACTIVE and sorts by publishedAt DESC', async () => {
      const activeJobs = [
        { ...sampleDbRecord, id: 'job-1', publishedAt: new Date('2026-10-25T12:00:00Z') },
        { ...sampleDbRecord, id: 'job-2', publishedAt: new Date('2026-10-25T11:00:00Z') },
        { ...sampleDbRecord, id: 'job-3', publishedAt: new Date('2026-10-25T10:00:00Z') },
        { ...sampleDbRecord, id: 'job-4', publishedAt: new Date('2026-10-25T09:00:00Z') },
        { ...sampleDbRecord, id: 'job-5', publishedAt: new Date('2026-10-25T08:00:00Z') },
      ];

      mockPrisma.job.findMany.mockResolvedValue(activeJobs);

      const results = await repository.findActiveJobs();

      expect(mockPrisma.job.findMany).toHaveBeenCalledWith({
        where: { status: 'ACTIVE' },
        orderBy: { publishedAt: 'desc' },
        take: undefined,
        skip: undefined,
      });
      expect(results).toHaveLength(5);
      expect(results.every((j) => j.status === 'ACTIVE')).toBe(true);
    });

    it('filters active jobs by primary specialization and remoteScope', async () => {
      mockPrisma.job.findMany.mockResolvedValue([sampleDbRecord]);

      await repository.findActiveJobs({
        primarySpecialization: 'BACKEND',
        remoteScope: 'WORLDWIDE',
      });

      expect(mockPrisma.job.findMany).toHaveBeenCalledWith({
        where: {
          status: 'ACTIVE',
          primarySpecialization: 'BACKEND',
          remoteScope: 'WORLDWIDE',
        },
        orderBy: { publishedAt: 'desc' },
        take: undefined,
        skip: undefined,
      });
    });

    it('matches either primary or secondary specialization when generic specialization filter is used', async () => {
      mockPrisma.job.findMany.mockResolvedValue([sampleDbRecord]);

      await repository.findActiveJobs({
        specialization: 'DEVOPS',
      });

      expect(mockPrisma.job.findMany).toHaveBeenCalledWith({
        where: {
          status: 'ACTIVE',
          OR: [{ primarySpecialization: 'DEVOPS' }, { secondarySpecialization: 'DEVOPS' }],
        },
        orderBy: { publishedAt: 'desc' },
        take: undefined,
        skip: undefined,
      });
    });

    it('supports pagination via limit and offset', async () => {
      mockPrisma.job.findMany.mockResolvedValue([sampleDbRecord]);

      await repository.findActiveJobs({
        limit: 10,
        offset: 20,
      });

      expect(mockPrisma.job.findMany).toHaveBeenCalledWith({
        where: { status: 'ACTIVE' },
        orderBy: { publishedAt: 'desc' },
        take: 10,
        skip: 20,
      });
    });
  });

  describe('expireStaleJobs (TASK-22.2)', () => {
    it('marks active jobs older than retention window as EXPIRED', async () => {
      const fixedNow = new Date('2026-10-26T12:00:00Z');
      const expectedCutoff = new Date(
        fixedNow.getTime() - DEFAULT_JOB_RETENTION_DAYS * 24 * 60 * 60 * 1000,
      );

      mockPrisma.job.updateMany.mockResolvedValue({ count: 7 });

      const expiredCount = await repository.expireStaleJobs(DEFAULT_JOB_RETENTION_DAYS, fixedNow);

      expect(mockPrisma.job.updateMany).toHaveBeenCalledWith({
        where: {
          status: 'ACTIVE',
          lastSeenAt: {
            lt: expectedCutoff,
          },
        },
        data: {
          status: 'EXPIRED',
        },
      });
      expect(expiredCount).toBe(7);
    });

    it('allows custom retention days window', async () => {
      const fixedNow = new Date('2026-10-26T12:00:00Z');
      const customDays = 14;
      const expectedCutoff = new Date(fixedNow.getTime() - customDays * 24 * 60 * 60 * 1000);

      mockPrisma.job.updateMany.mockResolvedValue({ count: 3 });

      const expiredCount = await repository.expireStaleJobs(customDays, fixedNow);

      expect(mockPrisma.job.updateMany).toHaveBeenCalledWith({
        where: {
          status: 'ACTIVE',
          lastSeenAt: {
            lt: expectedCutoff,
          },
        },
        data: {
          status: 'EXPIRED',
        },
      });
      expect(expiredCount).toBe(3);
    });
  });

  describe('markJobAsClosed (TASK-22.2)', () => {
    it('marks a job as CLOSED by id or deduplicationKey', async () => {
      mockPrisma.job.findFirst.mockResolvedValue(sampleDbRecord);
      mockPrisma.job.update.mockResolvedValue({
        ...sampleDbRecord,
        status: 'CLOSED',
      });

      const result = await repository.markJobAsClosed('job-uuid-1');

      expect(mockPrisma.job.findFirst).toHaveBeenCalledWith({
        where: {
          OR: [{ id: 'job-uuid-1' }, { deduplicationKey: 'job-uuid-1' }],
        },
      });
      expect(mockPrisma.job.update).toHaveBeenCalledWith({
        where: { id: 'job-uuid-1' },
        data: { status: 'CLOSED' },
      });
      expect(result.status).toBe('CLOSED');
    });

    it('throws error when job to close is not found', async () => {
      mockPrisma.job.findFirst.mockResolvedValue(null);

      await expect(repository.markJobAsClosed('non-existent')).rejects.toThrow(
        'Job not found with identifier: non-existent',
      );
    });
  });

  describe('updateStatus & count', () => {
    it('updates status of a job directly', async () => {
      mockPrisma.job.update.mockResolvedValue({
        ...sampleDbRecord,
        status: 'EXPIRED',
      });

      const result = await repository.updateStatus('job-uuid-1', 'EXPIRED');

      expect(mockPrisma.job.update).toHaveBeenCalledWith({
        where: { id: 'job-uuid-1' },
        data: { status: 'EXPIRED' },
      });
      expect(result.status).toBe('EXPIRED');
    });

    it('counts jobs with optional status filter', async () => {
      mockPrisma.job.count.mockResolvedValue(15);

      const count = await repository.count('ACTIVE');

      expect(mockPrisma.job.count).toHaveBeenCalledWith({
        where: { status: 'ACTIVE' },
      });
      expect(count).toBe(15);
    });
  });

  describe('Targeted select projections for explorer/digest queries (TASK-52)', () => {
    it('uses targeted select projection without description in findActiveJobsForSpecializations', async () => {
      mockPrisma.job.findMany.mockResolvedValue([sampleDbRecord]);

      const results = await repository.findActiveJobsForSpecializations(['BACKEND'], 250);

      expect(results).toHaveLength(1);
      const callArg = mockPrisma.job.findMany.mock.calls[0][0];
      expect(callArg.take).toBe(250);
      expect(callArg.select).toBeDefined();
      expect(callArg.select.id).toBe(true);
      expect(callArg.select.title).toBe(true);
      expect(callArg.select.primarySpecialization).toBe(true);
      expect(callArg.select.publishedAt).toBe(true);
      expect(callArg.select.description).toBeUndefined();
      expect(callArg.select.skills).toBeUndefined();
    });

    it('uses targeted select projection without description in findExplorerCandidates', async () => {
      mockPrisma.job.findMany.mockResolvedValue([sampleDbRecord]);

      const results = await repository.findExplorerCandidates({
        specializations: ['BACKEND'],
        limit: 250,
      });

      expect(results).toHaveLength(1);
      const callArg = mockPrisma.job.findMany.mock.calls[0][0];
      expect(callArg.take).toBe(250);
      expect(callArg.select).toBeDefined();
      expect(callArg.select.description).toBeUndefined();
      expect(callArg.select.skills).toBeUndefined();
      expect(callArg.where.AND[0].analysisStatus).toBe('READY');
    });
  });

  describe('TASK-62 Enrichment Queue Repository Methods', () => {
    it('filters explorer and digest queries strictly to analysisStatus = READY', async () => {
      mockPrisma.job.findMany.mockResolvedValue([sampleDbRecord]);

      await repository.findActiveJobsForSpecializations(['BACKEND'], 100);
      expect(mockPrisma.job.findMany.mock.calls[0][0].where.analysisStatus).toBe('READY');

      await repository.findExplorerCandidates({ specializations: ['BACKEND'], limit: 100 });
      const explorerWhere = mockPrisma.job.findMany.mock.calls[1][0].where;
      expect(explorerWhere.AND[0].analysisStatus).toBe('READY');
    });

    it('finds existing jobs by deduplicationKey or active semanticKey including PENDING/PROCESSING', async () => {
      mockPrisma.job.findMany.mockResolvedValue([
        {
          id: 'job-pending-1',
          deduplicationKey: 'dedup-p1',
          semanticKey: 'sem-p1',
          analysisStatus: 'PENDING',
          status: 'ACTIVE',
          primarySpecialization: 'BACKEND',
          secondarySpecialization: null,
          remoteScope: 'UNKNOWN',
          country: null,
          experienceLevel: 'UNKNOWN',
          workType: 'FULL_TIME',
          enrichedAt: null,
        },
      ]);

      const matches = await repository.findExistingByKeys(['dedup-p1'], ['sem-p1']);
      expect(matches).toHaveLength(1);
      expect(matches[0].analysisStatus).toBe('PENDING');
      expect(mockPrisma.job.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            OR: [
              { deduplicationKey: { in: ['dedup-p1'] } },
              { semanticKey: { in: ['sem-p1'] }, status: 'ACTIVE' },
            ],
          },
        }),
      );
    });

    it('claims PENDING jobs atomically and transitions them to PROCESSING', async () => {
      const pendingRow = { ...sampleDbRecord, id: 'job-p1', analysisStatus: 'PENDING' };
      mockPrisma.job.findMany.mockResolvedValue([pendingRow]);
      mockPrisma.job.updateMany.mockResolvedValue({ count: 1 });

      const claimed = await repository.claimPendingJobsForEnrichment(5, { maxAttempts: 3 });

      expect(claimed).toHaveLength(1);
      expect(claimed[0].analysisStatus).toBe('PROCESSING');
      expect(mockPrisma.job.updateMany).toHaveBeenCalledWith({
        where: { id: 'job-p1', analysisStatus: 'PENDING' },
        data: { analysisStatus: 'PROCESSING' },
      });
    });

    it('transitions job from PROCESSING -> READY on enrichment completion and tracks retry -> FAILED', async () => {
      mockPrisma.job.update.mockResolvedValueOnce({
        ...sampleDbRecord,
        analysisStatus: 'READY',
        enrichedAt: new Date(),
      });

      const readyJob = await repository.markJobAnalysisReady('job-uuid-1', {
        description: 'Enriched full description',
        primarySpecialization: 'BACKEND',
        secondarySpecialization: null,
        remoteScope: 'WORLDWIDE',
        country: null,
        experienceLevel: 'SENIOR',
        workType: 'FULL_TIME',
      });
      expect(readyJob.analysisStatus).toBe('READY');

      // Attempt 1 (< 3) returns to PENDING
      mockPrisma.job.update
        .mockResolvedValueOnce({ ...sampleDbRecord, analysisAttempts: 1 })
        .mockResolvedValueOnce({
          ...sampleDbRecord,
          analysisAttempts: 1,
          analysisStatus: 'PENDING',
        });

      const retried = await repository.markJobAnalysisRetryOrFailed('job-uuid-1', 'Timeout', 3);
      expect(retried.analysisStatus).toBe('PENDING');

      // Attempt 3 (>= 3) transitions to FAILED
      mockPrisma.job.update
        .mockResolvedValueOnce({ ...sampleDbRecord, analysisAttempts: 3 })
        .mockResolvedValueOnce({
          ...sampleDbRecord,
          analysisAttempts: 3,
          analysisStatus: 'FAILED',
        });

      const failed = await repository.markJobAnalysisRetryOrFailed('job-uuid-1', 'HTTP 429', 3);
      expect(failed.analysisStatus).toBe('FAILED');
    });

    it('aggregates queue metrics across PENDING, PROCESSING, READY, FAILED', async () => {
      mockPrisma.job.groupBy = vi.fn().mockResolvedValue([
        { analysisStatus: 'PENDING', _count: { _all: 5 } },
        { analysisStatus: 'PROCESSING', _count: { _all: 2 } },
        { analysisStatus: 'READY', _count: { _all: 40 } },
        { analysisStatus: 'FAILED', _count: { _all: 1 } },
      ]);

      const metrics = await repository.getAnalysisQueueMetrics();
      expect(metrics).toEqual({
        pending: 5,
        processing: 2,
        ready: 40,
        failed: 1,
      });
    });

    it('requeues only retryable FAILED jobs in batches and leaves terminal rows untouched', async () => {
      mockPrisma.job.findMany
        .mockResolvedValueOnce([{ id: 'job-r1' }, { id: 'job-r2' }])
        .mockResolvedValueOnce([{ id: 'job-r3' }]);
      mockPrisma.job.updateMany
        .mockResolvedValueOnce({ count: 2 })
        .mockResolvedValueOnce({ count: 1 });

      const count = await repository.requeueFailedAnalyses(2);

      expect(count).toBe(3);
      expect(mockPrisma.job.findMany).toHaveBeenCalledTimes(2);
      const firstFindWhere = mockPrisma.job.findMany.mock.calls[0][0].where;
      expect(firstFindWhere.status).toBe('ACTIVE');
      expect(firstFindWhere.analysisStatus).toBe('FAILED');
      expect(JSON.stringify(firstFindWhere.OR)).toContain('RETRYABLE_TIMEOUT');
      expect(JSON.stringify(firstFindWhere.OR)).not.toContain('TERMINAL_FORBIDDEN');
      expect(JSON.stringify(firstFindWhere.OR)).not.toContain('TERMINAL_NOT_FOUND');
      expect(JSON.stringify(firstFindWhere.OR)).not.toContain('TERMINAL_UNKNOWN');

      expect(mockPrisma.job.findMany.mock.calls[0][0].take).toBe(2);
      expect(mockPrisma.job.updateMany).toHaveBeenNthCalledWith(1, {
        where: { id: { in: ['job-r1', 'job-r2'] }, analysisStatus: 'FAILED' },
        data: { analysisStatus: 'PENDING', analysisAttempts: 0 },
      });
      expect(mockPrisma.job.updateMany).toHaveBeenNthCalledWith(2, {
        where: { id: { in: ['job-r3'] }, analysisStatus: 'FAILED' },
        data: { analysisStatus: 'PENDING', analysisAttempts: 0 },
      });
    });

    it('requeueFailedAnalyses returns 0 idempotently when no retryable FAILED rows remain', async () => {
      mockPrisma.job.findMany.mockResolvedValueOnce([]);

      const count = await repository.requeueFailedAnalyses(50);

      expect(count).toBe(0);
      expect(mockPrisma.job.updateMany).not.toHaveBeenCalled();
    });

    it('markJobAnalysisRetryOrFailed supports immediate terminal failure via markTerminal option', async () => {
      mockPrisma.job.update
        .mockResolvedValueOnce({ ...sampleDbRecord, analysisAttempts: 1 })
        .mockResolvedValueOnce({
          ...sampleDbRecord,
          analysisAttempts: 1,
          analysisStatus: 'FAILED',
          lastAnalysisError: 'TERMINAL_FORBIDDEN',
        });

      const failed = await repository.markJobAnalysisRetryOrFailed(
        'job-uuid-1',
        'TERMINAL_FORBIDDEN',
        5,
        { markTerminal: true },
      );

      expect(failed.analysisStatus).toBe('FAILED');
      expect(mockPrisma.job.update).toHaveBeenNthCalledWith(2, {
        where: { id: 'job-uuid-1' },
        data: { analysisStatus: 'FAILED' },
      });
    });
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import ms from 'ms';
import {
  PruningService,
  RETENTION_POLICIES,
} from '../../../src/shared/database/pruning.service.js';
import {
  parseReclassifyArgs,
  runReclassifyFullstack,
  type ReclassifyFullstackRepository,
  type ReclassifyFullstackRow,
} from '../../../src/scripts/reclassifyFullstack.js';
import { Specialization } from '../../../src/shared/types/domain.types.js';

describe('PruningService - Data Retention & Pruning Lifecycle (TASK-24.2)', () => {
  let mockPrisma: any;
  let service: PruningService;

  const fixedNow = new Date('2026-10-28T12:00:00.000Z');

  beforeEach(() => {
    mockPrisma = {
      sentJob: {
        deleteMany: vi.fn(),
      },
      job: {
        deleteMany: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn().mockResolvedValue({}),
      },
      deliverySlot: {
        deleteMany: vi.fn(),
      },
    };

    service = new PruningService(mockPrisma as unknown as PrismaClient);
  });

  describe('RETENTION_POLICIES Constants', () => {
    it('defines expected default retention windows using ms', () => {
      expect(RETENTION_POLICIES.SENT_JOBS).toBe(ms('60d'));
      expect(RETENTION_POLICIES.CLOSED_JOBS).toBe(ms('30d'));
      expect(RETENTION_POLICIES.DELIVERY_SLOTS).toBe(ms('30d'));
    });
  });

  describe('pruneSentJobs', () => {
    it('deletes SentJob records older than 60 days by default', async () => {
      mockPrisma.sentJob.deleteMany.mockResolvedValue({ count: 125 });

      const deletedCount = await service.pruneSentJobs(undefined, fixedNow);

      const expectedCutoff = new Date(fixedNow.getTime() - ms('60d'));
      expect(mockPrisma.sentJob.deleteMany).toHaveBeenCalledWith({
        where: {
          sentAt: {
            lt: expectedCutoff,
          },
        },
      });
      expect(deletedCount).toBe(125);
    });

    it('allows custom retention duration in ms for sent jobs', async () => {
      mockPrisma.sentJob.deleteMany.mockResolvedValue({ count: 42 });

      const deletedCount = await service.pruneSentJobs(ms('90d'), fixedNow);

      const expectedCutoff = new Date(fixedNow.getTime() - ms('90d'));
      expect(mockPrisma.sentJob.deleteMany).toHaveBeenCalledWith({
        where: {
          sentAt: {
            lt: expectedCutoff,
          },
        },
      });
      expect(deletedCount).toBe(42);
    });
  });

  describe('pruneClosedJobs', () => {
    it('deletes only CLOSED Job records older than 30 days by default', async () => {
      mockPrisma.job.deleteMany.mockResolvedValue({ count: 50 });

      const deletedCount = await service.pruneClosedJobs(undefined, fixedNow);

      const expectedCutoff = new Date(fixedNow.getTime() - ms('30d'));
      expect(mockPrisma.job.deleteMany).toHaveBeenCalledWith({
        where: {
          status: 'CLOSED',
          lastSeenAt: {
            lt: expectedCutoff,
          },
        },
      });
      expect(deletedCount).toBe(50);
    });

    it('allows custom retention duration in ms for closed jobs', async () => {
      mockPrisma.job.deleteMany.mockResolvedValue({ count: 15 });

      const deletedCount = await service.pruneClosedJobs(ms('14d'), fixedNow);

      const expectedCutoff = new Date(fixedNow.getTime() - ms('14d'));
      expect(mockPrisma.job.deleteMany).toHaveBeenCalledWith({
        where: {
          status: 'CLOSED',
          lastSeenAt: {
            lt: expectedCutoff,
          },
        },
      });
      expect(deletedCount).toBe(15);
    });
  });

  describe('pruneDeliverySlots', () => {
    it('deletes DeliverySlot records older than 30 days by default', async () => {
      mockPrisma.deliverySlot.deleteMany.mockResolvedValue({ count: 18 });

      const deletedCount = await service.pruneDeliverySlots(undefined, fixedNow);

      const expectedCutoff = new Date(fixedNow.getTime() - ms('30d'));
      expect(mockPrisma.deliverySlot.deleteMany).toHaveBeenCalledWith({
        where: {
          scheduledTime: {
            lt: expectedCutoff,
          },
        },
      });
      expect(deletedCount).toBe(18);
    });

    it('allows custom retention duration in ms for delivery slots', async () => {
      mockPrisma.deliverySlot.deleteMany.mockResolvedValue({ count: 5 });

      const deletedCount = await service.pruneDeliverySlots(ms('45d'), fixedNow);

      const expectedCutoff = new Date(fixedNow.getTime() - ms('45d'));
      expect(mockPrisma.deliverySlot.deleteMany).toHaveBeenCalledWith({
        where: {
          scheduledTime: {
            lt: expectedCutoff,
          },
        },
      });
      expect(deletedCount).toBe(5);
    });
  });

  describe('markStaleActiveJobsAsExpired', () => {
    it('marks stored ACTIVE jobs older than 21 days as EXPIRED', async () => {
      mockPrisma.job.updateMany.mockResolvedValue({ count: 18 });

      const count = await service.markStaleActiveJobsAsExpired(21, fixedNow);

      const expectedCutoff = new Date(fixedNow.getTime() - 21 * 24 * 60 * 60 * 1000);
      expect(mockPrisma.job.updateMany).toHaveBeenCalledWith({
        where: {
          status: 'ACTIVE',
          publishedAt: { lt: expectedCutoff },
        },
        data: {
          status: 'EXPIRED',
        },
      });
      expect(count).toBe(18);
    });
  });

  describe('runAllPruning', () => {
    it('executes all pruning routines and aggregates results', async () => {
      mockPrisma.sentJob.deleteMany.mockResolvedValue({ count: 100 });
      mockPrisma.job.deleteMany
        .mockResolvedValueOnce({ count: 40 })
        .mockResolvedValueOnce({ count: 15 });
      mockPrisma.deliverySlot.deleteMany.mockResolvedValue({ count: 10 });

      const result = await service.runAllPruning({ now: fixedNow });

      expect(result.sentJobsDeleted).toBe(100);
      expect(result.closedJobsDeleted).toBe(40);
      expect(result.expiredJobsDeleted).toBe(15);
      expect(result.deliverySlotsDeleted).toBe(10);
      expect(result.totalDeleted).toBe(165);
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
    });

    it('honors customized retention durations in runAllPruning options', async () => {
      mockPrisma.sentJob.deleteMany.mockResolvedValue({ count: 5 });
      mockPrisma.job.deleteMany
        .mockResolvedValueOnce({ count: 3 })
        .mockResolvedValueOnce({ count: 0 });
      mockPrisma.deliverySlot.deleteMany.mockResolvedValue({ count: 2 });

      const result = await service.runAllPruning({
        sentJobsRetentionMs: ms('45d'),
        closedJobsRetentionMs: ms('15d'),
        deliverySlotsRetentionMs: ms('20d'),
        now: fixedNow,
      });

      const expectedSentCutoff = new Date(fixedNow.getTime() - ms('45d'));
      const expectedClosedCutoff = new Date(fixedNow.getTime() - ms('15d'));
      const expectedSlotCutoff = new Date(fixedNow.getTime() - ms('20d'));

      expect(mockPrisma.sentJob.deleteMany).toHaveBeenCalledWith({
        where: { sentAt: { lt: expectedSentCutoff } },
      });
      expect(mockPrisma.job.deleteMany).toHaveBeenCalledWith({
        where: { status: 'CLOSED', lastSeenAt: { lt: expectedClosedCutoff } },
      });
      expect(mockPrisma.deliverySlot.deleteMany).toHaveBeenCalledWith({
        where: { scheduledTime: { lt: expectedSlotCutoff } },
      });

      expect(result.totalDeleted).toBe(10);
    });
  });

  describe('reclassifyActiveJobs', () => {
    it('reclassifies misclassified jobs (e.g. QA -> BACKEND for Remote Laravel PHP Dev)', async () => {
      mockPrisma.job.findMany.mockResolvedValue([
        {
          id: 'job-1',
          title: 'Remote Laravel PHP Dev',
          description: 'Build backend APIs with Laravel and MySQL. Coordinate with QA.',
          skills: ['PHP', 'Laravel'],
          country: null,
          location: 'Remote',
          primarySpecialization: 'QA',
          secondarySpecialization: null,
          remoteScope: 'LOCAL_ONLY',
          experienceLevel: 'JUNIOR',
          workType: 'FULL_TIME',
        },
      ]);

      const result = await service.reclassifyActiveJobs();

      expect(mockPrisma.job.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: {
          primarySpecialization: 'BACKEND',
          secondarySpecialization: null,
          remoteScope: 'UNKNOWN',
          experienceLevel: 'UNKNOWN',
          workType: 'UNKNOWN',
        },
      });
      expect(result.updatedCount).toBe(1);
      expect(result.closedOrExpiredCount).toBe(0);
    });

    it('closes jobs that fail negative exclusion during reclassify', async () => {
      mockPrisma.job.findMany.mockResolvedValue([
        {
          id: 'job-2',
          title: 'Customer Service Representative',
          description: 'Answer customer calls.',
          skills: [],
          country: null,
          location: 'Remote',
          primarySpecialization: 'BACKEND',
          secondarySpecialization: null,
          remoteScope: 'UNKNOWN',
          experienceLevel: 'MID',
          workType: 'FULL_TIME',
        },
      ]);

      const result = await service.reclassifyActiveJobs();

      expect(mockPrisma.job.update).toHaveBeenCalledWith({
        where: { id: 'job-2' },
        data: { status: 'CLOSED' },
      });
      expect(result.closedOrExpiredCount).toBe(1);
      expect(result.updatedCount).toBe(0);
    });
  });

  describe('TASK-79.3: reclassifyFullstack Backfill Script (#356)', () => {
    function makeStatefulRepo(
      initialRows: ReclassifyFullstackRow[],
    ): ReclassifyFullstackRepository & {
      rows: ReclassifyFullstackRow[];
      updateCalls: Array<{
        id: string;
        primarySpecialization: Specialization | null;
        secondarySpecialization: Specialization | null;
      }>;
    } {
      const rows = initialRows.map((row) => ({ ...row }));
      const updateCalls: Array<{
        id: string;
        primarySpecialization: Specialization | null;
        secondarySpecialization: Specialization | null;
      }> = [];

      return {
        rows,
        updateCalls,
        async findFullstackBatch({ cursorId, take }) {
          const filtered = rows
            .filter(
              (r) =>
                r.primarySpecialization === Specialization.FULLSTACK &&
                r.description.trim().length > 0,
            )
            .sort((a, b) => a.id.localeCompare(b.id));
          const startIdx = cursorId ? filtered.findIndex((r) => r.id > cursorId) : 0;
          if (startIdx < 0) return [];
          return filtered.slice(startIdx, startIdx + take);
        },
        async updateJobSpecialization(id, update) {
          updateCalls.push({ id, ...update });
          const target = rows.find((r) => r.id === id);
          if (target) {
            target.primarySpecialization = update.primarySpecialization;
            target.secondarySpecialization = update.secondarySpecialization;
          }
        },
      };
    }

    it('parses CLI flags defaulting to --dry-run and supporting --commit, --limit, and --batch-size', () => {
      expect(parseReclassifyArgs([])).toEqual({ dryRun: true, limit: undefined, batchSize: 100 });
      expect(parseReclassifyArgs(['--commit', '--limit', '25', '--batch-size=10'])).toEqual({
        dryRun: false,
        limit: 25,
        batchSize: 10,
      });
      expect(parseReclassifyArgs(['--commit', '--dry-run', '--limit=5'])).toEqual({
        dryRun: true,
        limit: 5,
        batchSize: 100,
      });
    });

    it('runs dry-run without writing anything, prints before/after table & summary, and adds up counts', async () => {
      const repo = makeStatefulRepo([
        {
          id: 'job-1',
          title: 'Senior Fullstack Developer (MERN Stack)',
          company: 'Acme',
          source: 'greenhouse',
          location: 'Remote',
          country: null,
          description: 'Build full-stack React, Node.js, Express, and MongoDB applications.',
          skills: ['React', 'Node.js', 'MongoDB'],
          primarySpecialization: Specialization.FULLSTACK,
          secondarySpecialization: null,
        },
        {
          id: 'job-2',
          title: 'QA Engineer',
          company: 'QualityCo',
          source: 'ashby',
          location: 'Remote',
          country: null,
          description:
            'Partner with agile squads to review release readiness across weekly sprints.',
          skills: [],
          primarySpecialization: Specialization.FULLSTACK,
          secondarySpecialization: null,
        },
        {
          id: 'job-3',
          title: 'Senior Backend Engineer',
          company: 'ApiCo',
          source: 'lever',
          location: 'Remote',
          country: null,
          description: 'Architect scalable Go and PostgreSQL microservices and REST APIs.',
          skills: ['Go', 'PostgreSQL'],
          primarySpecialization: Specialization.FULLSTACK,
          secondarySpecialization: null,
        },
      ]);

      const logged: string[] = [];
      const summary = await runReclassifyFullstack(repo, {
        dryRun: true,
        batchSize: 2,
        log: (line) => logged.push(line),
      });

      expect(repo.updateCalls).toHaveLength(0);
      expect(summary.scanned).toBe(3);
      expect(summary.kept).toBe(1);
      expect(summary.moved.get(Specialization.BACKEND)).toBe(1);
      expect(summary.unclassified).toBe(1);
      expect(
        summary.kept + (summary.moved.get(Specialization.BACKEND) ?? 0) + summary.unclassified,
      ).toBe(summary.scanned);
      expect(logged.join('\n')).toContain('| Track | Before | After |');
      expect(logged.at(-1)).toBe(
        '[Reclassify][DRY-RUN] Scanned 3: FULLSTACK kept=1, moved=BACKEND:1, unclassified=1',
      );
    });

    it('commits only eligible FULLSTACK rows with descriptions, ignores others, and is idempotent on second run', async () => {
      const baseRepo = makeStatefulRepo([
        {
          id: 'fs-1',
          title: 'Full Stack Software Engineer',
          company: 'FullCo',
          source: 'greenhouse',
          location: 'Remote',
          country: null,
          description: 'Work across React TypeScript frontends and Node.js backend APIs.',
          skills: ['React', 'Node.js'],
          primarySpecialization: Specialization.FULLSTACK,
          secondarySpecialization: null,
        },
        {
          id: 'fs-2',
          title: 'Senior Backend Engineer',
          company: 'BackCo',
          source: 'greenhouse',
          location: 'Remote',
          country: null,
          description: 'Build Python and FastAPI distributed services backed by PostgreSQL.',
          skills: ['Python', 'PostgreSQL'],
          primarySpecialization: Specialization.FULLSTACK,
          secondarySpecialization: null,
        },
        {
          id: 'fs-3',
          title: 'QA Engineer',
          company: 'StubCo',
          source: 'ashby',
          location: 'Remote',
          country: null,
          description:
            'Coordinate weekly sprint releases and product sign-offs with engineering teams.',
          skills: [],
          primarySpecialization: Specialization.FULLSTACK,
          secondarySpecialization: null,
        },
        {
          id: 'fs-empty-desc',
          title: 'Backend Engineer',
          company: 'NoDescCo',
          source: 'bayt',
          location: 'Remote',
          country: null,
          description: '   ',
          skills: ['Node.js'],
          primarySpecialization: Specialization.FULLSTACK,
          secondarySpecialization: null,
        },
        {
          id: 'non-fs',
          title: 'Frontend Developer',
          company: 'FrontCo',
          source: 'lever',
          location: 'Remote',
          country: null,
          description: 'Build React interfaces.',
          skills: ['React'],
          primarySpecialization: Specialization.FRONTEND,
          secondarySpecialization: null,
        },
      ]);

      // Wrap repo so findFullstackBatch intentionally leaks non-FULLSTACK & empty-desc rows
      // to prove runReclassifyFullstack itself enforces both safety invariants.
      const leakyRepo: ReclassifyFullstackRepository = {
        async findFullstackBatch({ cursorId, take }) {
          const sorted = [...baseRepo.rows].sort((a, b) => a.id.localeCompare(b.id));
          const startIdx = cursorId ? sorted.findIndex((r) => r.id > cursorId) : 0;
          if (startIdx < 0) return [];
          return sorted.slice(startIdx, startIdx + take);
        },
        updateJobSpecialization: baseRepo.updateJobSpecialization,
      };

      const logsRun1: string[] = [];
      const run1 = await runReclassifyFullstack(leakyRepo, {
        dryRun: false,
        batchSize: 2,
        log: (line) => logsRun1.push(line),
      });

      expect(run1.scanned).toBe(3);
      expect(run1.kept).toBe(1);
      expect(run1.moved.get(Specialization.BACKEND)).toBe(1);
      expect(run1.unclassified).toBe(1);
      expect(run1.updated).toBe(2);
      expect(logsRun1.at(-1)).toBe(
        '[Reclassify][COMMIT] Scanned 3: FULLSTACK kept=1, moved=BACKEND:1, unclassified=1',
      );
      expect(baseRepo.rows.find((r) => r.id === 'fs-2')?.primarySpecialization).toBe(
        Specialization.BACKEND,
      );
      expect(baseRepo.rows.find((r) => r.id === 'fs-3')?.primarySpecialization).toBeNull();
      expect(baseRepo.rows.find((r) => r.id === 'fs-empty-desc')?.primarySpecialization).toBe(
        Specialization.FULLSTACK,
      );
      expect(baseRepo.rows.find((r) => r.id === 'non-fs')?.primarySpecialization).toBe(
        Specialization.FRONTEND,
      );

      // Second pass must be a strict no-op (0 updates)
      baseRepo.updateCalls.length = 0;
      const run2 = await runReclassifyFullstack(baseRepo, {
        dryRun: false,
        batchSize: 2,
        log: () => {},
      });
      expect(run2.scanned).toBe(1);
      expect(run2.kept).toBe(1);
      expect(run2.updated).toBe(0);
      expect(baseRepo.updateCalls).toHaveLength(0);
    });

    it('respects --limit N across batched scans', async () => {
      const repo = makeStatefulRepo([
        {
          id: 'a1',
          title: 'Backend Engineer',
          company: 'C1',
          source: 'greenhouse',
          location: 'Remote',
          country: null,
          description: 'Build Go backend services and REST APIs.',
          skills: ['Go'],
          primarySpecialization: Specialization.FULLSTACK,
          secondarySpecialization: null,
        },
        {
          id: 'a2',
          title: 'Data Engineer',
          company: 'C2',
          source: 'greenhouse',
          location: 'Remote',
          country: null,
          description: 'Build Spark and Airflow data pipelines.',
          skills: ['Spark'],
          primarySpecialization: Specialization.FULLSTACK,
          secondarySpecialization: null,
        },
      ]);

      const summary = await runReclassifyFullstack(repo, {
        dryRun: false,
        limit: 1,
        batchSize: 1,
        log: () => {},
      });

      expect(summary.scanned).toBe(1);
      expect(summary.updated).toBe(1);
      expect(repo.updateCalls.map((c) => c.id)).toEqual(['a1']);
      expect(repo.rows.find((r) => r.id === 'a2')?.primarySpecialization).toBe(
        Specialization.FULLSTACK,
      );
    });
  });
});

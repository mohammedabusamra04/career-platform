import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import ms from 'ms';
import {
  PruningService,
  RETENTION_POLICIES,
} from '../../../src/shared/database/pruning.service.js';
import { JobCollectionService } from '../../../src/modules/jobs/job.collection.service.js';

describe('TASK-60 Pillar 4: Automated DB Expiry & Post-Collection Pruning Lifecycle', () => {
  const fixedNow = new Date('2026-12-09T12:00:00.000Z');
  let mockPrisma: any;
  let pruningService: PruningService;

  beforeEach(() => {
    mockPrisma = {
      sentJob: { deleteMany: vi.fn().mockResolvedValue({ count: 12 }) },
      job: {
        deleteMany: vi.fn().mockResolvedValue({ count: 7 }),
        updateMany: vi.fn().mockResolvedValue({ count: 5 }),
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn().mockResolvedValue({}),
      },
      deliverySlot: { deleteMany: vi.fn().mockResolvedValue({ count: 3 }) },
    };
    pruningService = new PruningService(mockPrisma as unknown as PrismaClient);
  });

  it('defines 14d unseen job expiry policy and 21d EXPIRED job retention policy', () => {
    expect(RETENTION_POLICIES.UNSEEN_JOB_EXPIRY_DAYS).toBe(14);
    expect(RETENTION_POLICIES.EXPIRED_JOBS).toBe(ms('21d'));
    expect(RETENTION_POLICIES.CLOSED_JOBS).toBe(ms('30d'));
    expect(RETENTION_POLICIES.SENT_JOBS).toBe(ms('60d'));
    expect(RETENTION_POLICIES.DELIVERY_SLOTS).toBe(ms('30d'));
  });

  it('marks unseen ACTIVE jobs older than 14 days (lastSeenAt < 14d) as EXPIRED', async () => {
    const count = await pruningService.markUnseenActiveJobsAsExpired(14, fixedNow);
    const expectedCutoff = new Date(fixedNow.getTime() - ms('14d'));

    expect(mockPrisma.job.updateMany).toHaveBeenCalledWith({
      where: {
        status: 'ACTIVE',
        lastSeenAt: { lt: expectedCutoff },
      },
      data: { status: 'EXPIRED' },
    });
    expect(count).toBe(5);
  });

  it('prunes EXPIRED jobs older than 21 days alongside CLOSED (30d), SentJob (60d), and DeliverySlot (30d)', async () => {
    const deletedExpired = await pruningService.pruneExpiredJobs(undefined, fixedNow);
    const expectedExpiredCutoff = new Date(fixedNow.getTime() - ms('21d'));

    expect(mockPrisma.job.deleteMany).toHaveBeenCalledWith({
      where: {
        status: 'EXPIRED',
        lastSeenAt: { lt: expectedExpiredCutoff },
      },
    });
    expect(deletedExpired).toBe(7);

    const summary = await pruningService.runAllPruning({
      now: fixedNow,
      verifyAggregatorLinks: false,
    });
    expect(summary.expiredJobsDeleted).toBe(7);
    expect(summary.unseenJobsExpired).toBe(5);
  });

  it('automatically runs PruningService.runAllPruning() after JobCollectionService.executeCollectionCycle()', async () => {
    const mockSourceManager = {
      fetchJobsDetailed: vi.fn().mockResolvedValue({
        jobs: [],
        attempted: 1,
        failed: 0,
        telemetry: [],
      }),
      fetchJobs: vi.fn(),
      getLastTelemetry: vi.fn().mockReturnValue([]),
    };
    const mockAdvisoryLock = {
      tryAcquire: vi.fn().mockResolvedValue(true),
      release: vi.fn().mockResolvedValue(true),
      withLock: vi.fn(),
    };
    const mockPruningRunner = {
      runAllPruning: vi.fn().mockResolvedValue({
        sentJobsDeleted: 0,
        closedJobsDeleted: 0,
        expiredJobsDeleted: 2,
        deliverySlotsDeleted: 0,
        staleJobsExpired: 0,
        unseenJobsExpired: 1,
        deadLinksExpired: 0,
        totalDeleted: 2,
        durationMs: 10,
      }),
    };

    const collectionService = new JobCollectionService(
      mockSourceManager as any,
      undefined,
      undefined,
      undefined,
      undefined,
      mockAdvisoryLock,
      undefined,
      undefined,
      mockPruningRunner,
    );

    const result = await collectionService.executeCollectionCycle({ force: true });

    expect(result.executed).toBe(true);
    expect(mockPruningRunner.runAllPruning).toHaveBeenCalledTimes(1);
  });
});

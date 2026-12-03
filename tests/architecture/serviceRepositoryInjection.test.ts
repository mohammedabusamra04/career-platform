import { describe, it, expect, vi, beforeEach } from 'vitest';
import { JobExplorerService } from '../../src/modules/jobs/jobExplorer.service.js';
import { FirstDigestService } from '../../src/modules/delivery/firstDigest.service.js';
import { ChunkedCursorDispatcher } from '../../src/modules/delivery/chunkedCursor.dispatcher.js';
import { ScheduledDigestRunner } from '../../src/modules/delivery/scheduledDigest.runner.js';
import { MissedSlotWatchdogService } from '../../src/modules/delivery/missedSlotWatchdog.service.js';
import type {
  IJobRepository,
  JobEntity,
} from '../../src/modules/jobs/repositories/job.repository.interface.js';
import type { ISentJobRepository } from '../../src/modules/notifications/repositories/sentJob.repository.interface.js';
import type {
  IUserPreferenceRepository,
  UserPreferenceEntity,
} from '../../src/modules/preferences/repositories/userPreference.repository.interface.js';
import type {
  IDeliverySlotRepository,
  DeliverySlotEntity,
} from '../../src/modules/notifications/repositories/deliverySlot.repository.interface.js';
import type { IUserRepository } from '../../src/modules/users/repositories/user.repository.interface.js';
import type { IAdvisoryLockService } from '../../src/shared/database/advisoryLock.service.js';
import {
  Specialization,
  RegionPreference,
} from '../../src/modules/preferences/preference.taxonomy.js';
import { TokenBucketRateLimiter } from '../../src/modules/delivery/tokenBucket.rateLimiter.js';

describe('TASK-50 DIP Compliance: Services Accept & Call Injected Repository Interfaces', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('JobExplorerService delegates queries strictly to injected IJobRepository & IUserPreferenceRepository', async () => {
    const mockPref: UserPreferenceEntity = {
      id: 'pref-1',
      userId: 'user-dip-1',
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.BOTH,
      experienceLevel: 'SENIOR',
      workType: 'FULL_TIME',
      preferenceHash: 'hash-dip-1',
      updatedAt: new Date(),
    };

    const mockJob: JobEntity = {
      id: 'job-dip-1',
      deduplicationKey: 'dedup-1',
      semanticKey: 'sem-1',
      title: 'Senior Backend Engineer',
      company: 'AcmeTech',
      source: 'greenhouse',
      url: 'https://acme.test/jobs/1',
      applicationUrl: 'https://acme.test/apply/1',
      location: 'Remote',
      country: null,
      remoteScope: 'WORLDWIDE',
      primarySpecialization: Specialization.BACKEND,
      secondarySpecialization: null,
      experienceLevel: 'SENIOR',
      workType: 'FULL_TIME',
      description: 'Backend role',
      skills: ['TypeScript'],
      salaryMin: null,
      salaryMax: null,
      currency: null,
      publishedAt: new Date(),
      scrapedAt: new Date(),
      lastSeenAt: new Date(),
      status: 'ACTIVE',
    };

    const mockJobRepo: IJobRepository = {
      upsertJob: vi.fn(),
      upsertJobWithResult: vi.fn(),
      findById: vi.fn(),
      findByDeduplicationKey: vi.fn(),
      findBySemanticKey: vi.fn(),
      count: vi.fn(),
      findActiveJobs: vi.fn().mockResolvedValue([mockJob]),
      findExplorerCandidates: vi.fn().mockResolvedValue([mockJob]),
      expireStaleJobs: vi.fn(),
      markJobAsClosed: vi.fn(),
      updateStatus: vi.fn(),
    } as unknown as IJobRepository;

    const mockPrefRepo: IUserPreferenceRepository = {
      savePreferences: vi.fn(),
      findByUserId: vi.fn().mockResolvedValue(mockPref),
      findByPreferenceHash: vi.fn(),
      findEquivalenceGroups: vi.fn(),
      deleteByUserId: vi.fn(),
    };

    const explorer = new JobExplorerService({
      jobRepository: mockJobRepo,
      preferenceRepository: mockPrefRepo,
    } as any);

    const result = await explorer.getJobsForUser('user-dip-1', { page: 1, pageSize: 5 });

    expect(mockPrefRepo.findByUserId).toHaveBeenCalledWith('user-dip-1');
    expect((mockJobRepo as any).findExplorerCandidates).toHaveBeenCalledTimes(1);
    expect(result.hasMatches).toBe(true);
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0].id).toBe('job-dip-1');
  });

  it('FirstDigestService delegates sent-job filtering & persistence to injected ISentJobRepository and IJobExplorerService', async () => {
    const mockSentJobRepo: ISentJobRepository = {
      recordBatchSent: vi.fn().mockResolvedValue(undefined),
      getSentJobIdsForUser: vi.fn().mockResolvedValue(new Set(['job-already-sent'])),
      isJobSentToUser: vi.fn(),
      filterUnsentJobsForUser: vi.fn(),
      countSentJobs: vi.fn(),
      deleteSentHistoryForUser: vi.fn(),
      recordFeedback: vi.fn(),
      getFeedback: vi.fn(),
      getFeedbackStats: vi.fn(),
    };

    const mockJobExplorer = {
      getJobsForUser: vi.fn().mockResolvedValue({
        hasMatches: true,
        totalMatches: 2,
        currentPage: 1,
        totalPages: 1,
        pageSize: 50,
        sort: 'BEST_MATCH' as const,
        executionTimeMs: 5,
        jobs: [
          {
            id: 'job-already-sent',
            title: 'Old Backend Job',
            company: 'OldCo',
            url: 'https://old.test/1',
            remoteScope: 'WORLDWIDE',
            score: 95,
          },
          {
            id: 'job-fresh-1',
            title: 'Fresh Backend Job',
            company: 'FreshCo',
            url: 'https://fresh.test/1',
            remoteScope: 'WORLDWIDE',
            score: 90,
          },
        ],
      }),
    };

    const mockLinkVerifier = {
      verifyJobLinkLiveness: vi.fn().mockResolvedValue({ isAlive: true }),
      filterLiveJobs: vi.fn().mockImplementation(async (jobs: unknown[]) => jobs),
    };

    const service = new FirstDigestService({
      sentJobRepository: mockSentJobRepo,
      jobExplorer: mockJobExplorer,
      linkVerifier: mockLinkVerifier as any,
    } as any);

    const digest = await service.generateAndDeliverFirstDigest('user-dip-2', {
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.BOTH,
    });

    expect(mockSentJobRepo.getSentJobIdsForUser).toHaveBeenCalledWith('user-dip-2');
    expect(digest.deliveredJobIds).toEqual(['job-fresh-1']);

    await service.recordDeliveredJobs('user-dip-2', digest.deliveredJobIds);
    expect(mockSentJobRepo.recordBatchSent).toHaveBeenCalledWith([
      { userId: 'user-dip-2', jobId: 'job-fresh-1' },
    ]);

    await service.getPersonalizedDigestJobs('user-dip-2');
    expect(mockSentJobRepo.getSentJobIdsForUser).toHaveBeenCalledWith(
      'user-dip-2',
      expect.objectContaining({ sentBefore: expect.any(Date) }),
    );
  });

  it('ChunkedCursorDispatcher, ScheduledDigestRunner, and MissedSlotWatchdogService operate cleanly with injected repositories', async () => {
    const slot: DeliverySlotEntity = {
      id: 'slot-dip-1',
      slotKey: 'digest:2026-12-03:2100',
      scheduledTime: new Date(),
      status: 'PENDING',
      totalRecipients: 1,
      sentCount: 0,
      failedCount: 0,
      startedAt: new Date(),
      completedAt: null,
    };

    const mockSlotRepo: IDeliverySlotRepository = {
      getOrCreateSlot: vi.fn().mockResolvedValue(slot),
      findSlotByKey: vi.fn().mockResolvedValue(null),
      findSlotById: vi.fn().mockResolvedValue(slot),
      findUnfinishedSlots: vi.fn().mockResolvedValue([]),
      initializeDeliveries: vi.fn().mockResolvedValue(1),
      getPendingDeliveries: vi.fn().mockResolvedValue([]),
      getPendingDeliveriesChunk: vi.fn().mockResolvedValue([]),
      updateDeliveryStatus: vi.fn(),
      updateBatchDeliveryStatus: vi.fn(),
      completeSlot: vi.fn().mockResolvedValue({ ...slot, status: 'SENT' }),
      markSlotSkippedExpired: vi.fn(),
    };

    const mockUserRepo: IUserRepository = {
      findByTelegramId: vi.fn(),
      findById: vi.fn(),
      create: vi.fn(),
      updateStatus: vi.fn(),
      updateStatusById: vi.fn(),
      markAsDeleted: vi.fn(),
      findActiveRecipients: vi.fn().mockResolvedValue([{ id: 'u-1', telegramId: 111 } as any]),
    };

    const mockLockService: IAdvisoryLockService = {
      tryAcquire: vi.fn().mockResolvedValue(true),
      release: vi.fn().mockResolvedValue(true),
      withLock: vi.fn(async (_lockId, action) => ({ executed: true, result: await action() })),
    };

    const dispatcher = new ChunkedCursorDispatcher({
      deliverySlotRepository: mockSlotRepo,
      userRepository: mockUserRepo,
      rateLimiter: new TokenBucketRateLimiter({ capacity: 100, refillRatePerSecond: 1000 }),
      sender: vi.fn().mockResolvedValue({ success: true }),
    });

    const runner = new ScheduledDigestRunner({
      deliverySlotRepository: mockSlotRepo,
      userRepository: mockUserRepo,
      advisoryLockService: mockLockService,
      dispatcher,
    });

    const watchdog = new MissedSlotWatchdogService({
      deliverySlotRepository: mockSlotRepo,
      scheduledRunner: runner,
      advisoryLockService: mockLockService,
    });

    const runResult = await runner.executeScheduledSlot(new Date());
    expect(runResult.executed).toBe(true);
    expect(mockSlotRepo.getOrCreateSlot).toHaveBeenCalled();

    const watchdogResult = await watchdog.checkAndRecoverMissedSlots(new Date());
    expect(watchdogResult.checked).toBe(true);
    expect(mockSlotRepo.findSlotByKey).toHaveBeenCalled();
  });
});

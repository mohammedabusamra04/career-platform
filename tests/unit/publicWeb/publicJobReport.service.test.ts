import { describe, expect, it, vi, beforeEach } from 'vitest';
import { InMemoryCache } from '../../../src/cache/inMemory.cache.js';
import {
  ExperienceLevel,
  JobAnalysisStatus,
  JobStatus,
  RemoteScope,
  Specialization,
  WorkType,
} from '../../../src/shared/types/domain.types.js';
import type { IJobLinkVerifier } from '../../../src/modules/jobs/job.linkVerifier.js';
import type {
  IJobRepository,
  JobEntity,
} from '../../../src/modules/jobs/repositories/job.repository.interface.js';
import { PublicJobReportService } from '../../../src/modules/publicWeb/publicJobReport.service.js';

function makeJob(overrides: Partial<JobEntity> = {}): JobEntity {
  const now = new Date();
  return {
    id: 'report-job-1',
    deduplicationKey: 'dedup-report-1',
    semanticKey: 'sem-report-1',
    title: 'Full Stack Developer',
    company: 'BetaTech',
    source: 'lever',
    url: 'https://jobs.lever.co/betatech/1',
    applicationUrl: 'https://jobs.lever.co/betatech/1',
    location: 'Worldwide',
    country: null,
    remoteScope: RemoteScope.WORLDWIDE,
    primarySpecialization: Specialization.FULLSTACK,
    secondarySpecialization: null,
    experienceLevel: ExperienceLevel.MID,
    workType: WorkType.FULL_TIME,
    description: 'TypeScript and React role.',
    skills: ['TypeScript', 'React'],
    salaryMin: null,
    salaryMax: null,
    currency: null,
    publishedAt: now,
    scrapedAt: now,
    dateSource: 'PUBLISHED',
    lastSeenAt: now,
    status: JobStatus.ACTIVE,
    analysisStatus: JobAnalysisStatus.READY,
    analysisAttempts: 0,
    lastAnalysisError: null,
    enrichedAt: now,
    createdAt: now,
    ...overrides,
  };
}

describe('TASK-78: PublicJobReportService Unit Tests', () => {
  let cache: InMemoryCache;
  let mockRepo: IJobRepository;
  let mockVerifier: IJobLinkVerifier;
  let notifyAdmin: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    cache = new InMemoryCache();
    mockRepo = {
      findById: vi.fn().mockResolvedValue(makeJob()),
      updateStatus: vi.fn().mockResolvedValue(makeJob({ status: JobStatus.EXPIRED })),
    } as unknown as IJobRepository;
    mockVerifier = {
      filterLiveJobs: vi.fn(),
      verifyJobLinkLiveness: vi.fn(),
    };
    notifyAdmin = vi.fn().mockResolvedValue(undefined);
  });

  it('deduplicates repeated reports from the same IP without triggering verifier', async () => {
    const service = new PublicJobReportService({
      jobRepository: mockRepo,
      cache,
      linkVerifier: mockVerifier,
      notifyAdmin,
      adminChatId: '123456',
      autoVerifyThreshold: 2,
    });

    const first = await service.reportBrokenLink('report-job-1', '203.0.113.10', '404 link');
    expect(first).toEqual({
      accepted: true,
      duplicate: false,
      reportCount: 1,
      verifiedExpired: false,
    });
    expect(notifyAdmin).toHaveBeenCalledTimes(1);
    expect(mockVerifier.verifyJobLinkLiveness).not.toHaveBeenCalled();

    const second = await service.reportBrokenLink('report-job-1', '203.0.113.10', 'still broken');
    expect(second).toEqual({
      accepted: true,
      duplicate: true,
      reportCount: 1,
      verifiedExpired: false,
    });
    expect(notifyAdmin).toHaveBeenCalledTimes(1);
    expect(mockVerifier.verifyJobLinkLiveness).not.toHaveBeenCalled();
  });

  it('expires the job when threshold is reached and verifier confirms DEAD, but leaves ACTIVE when UNVERIFIED', async () => {
    vi.mocked(mockVerifier.verifyJobLinkLiveness)
      .mockResolvedValueOnce({
        isAlive: true,
        status: 'UNVERIFIED',
        inconclusive: true,
        statusCode: 429,
        reason: 'HTTP 429',
      })
      .mockResolvedValueOnce({
        isAlive: false,
        status: 'DEAD',
        statusCode: 404,
        reason: 'HTTP 404',
      });

    const service = new PublicJobReportService({
      jobRepository: mockRepo,
      cache,
      linkVerifier: mockVerifier,
      autoVerifyThreshold: 2,
    });

    await service.reportBrokenLink('report-job-1', '203.0.113.1');

    // Second distinct reporter triggers verifier -> UNVERIFIED does NOT expire
    const inconclusive = await service.reportBrokenLink('report-job-1', '203.0.113.2');
    expect(inconclusive).toEqual({
      accepted: true,
      duplicate: false,
      reportCount: 2,
      verifiedExpired: false,
    });
    expect(mockRepo.updateStatus).not.toHaveBeenCalled();

    // Third distinct reporter triggers verifier -> DEAD expires the job
    const dead = await service.reportBrokenLink('report-job-1', '203.0.113.3');
    expect(dead).toEqual({
      accepted: true,
      duplicate: false,
      reportCount: 3,
      verifiedExpired: true,
    });
    expect(mockRepo.updateStatus).toHaveBeenCalledWith('report-job-1', JobStatus.EXPIRED);
  });

  it('throws 404 AppError when reported job does not exist', async () => {
    vi.mocked(mockRepo.findById).mockResolvedValueOnce(null);
    const service = new PublicJobReportService({
      jobRepository: mockRepo,
      cache,
      linkVerifier: mockVerifier,
    });

    await expect(service.reportBrokenLink('missing-id', '203.0.113.1')).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

import { describe, it, expect, vi } from 'vitest';
import { PipelineCollectionStage } from '../../../src/modules/jobs/pipeline/pipelineCollection.stage.js';
import { PipelineCacheStage } from '../../../src/modules/jobs/pipeline/pipelineCache.stage.js';
import { PipelineMatchStage } from '../../../src/modules/jobs/pipeline/pipelineMatch.stage.js';
import {
  PipelineDispatchStage,
  balanceMatchesBySource,
} from '../../../src/modules/jobs/pipeline/pipelineDispatch.stage.js';
import { JobPipelineService } from '../../../src/modules/jobs/job.pipeline.service.js';
import { JobSourceType, type Job } from '../../../src/modules/jobs/job.types.js';
import { ExperienceLevel, WorkType } from '../../../src/shared/types/job.js';

const sampleJob: Job = {
  title: 'Senior Backend Engineer',
  company: 'Acme Corp',
  source: JobSourceType.REMOTIVE,
  applicationUrl: 'https://acme.test/apply/1',
  url: 'https://acme.test/jobs/1',
  workType: WorkType.REMOTE,
  experienceLevel: ExperienceLevel.SENIOR,
  skills: ['TypeScript', 'PostgreSQL'],
  publicationDate: new Date('2026-12-01T10:00:00Z'),
  scrapedAt: new Date('2026-12-01T10:00:00Z'),
};

const samplePrefs = {
  jobTitle: 'Backend Engineer',
  workType: WorkType.REMOTE,
  experienceLevel: ExperienceLevel.SENIOR,
  location: 'Remote',
  skills: ['TypeScript'],
  timezone: 'Asia/Gaza',
  notificationTimes: ['21:00'],
};

describe('TASK-51 Pipeline Stages Unit Tests', () => {
  describe('PipelineCollectionStage', () => {
    it('collects, deduplicates, and verifies links for a subscribed user', async () => {
      const stage = new PipelineCollectionStage(
        { collectJobs: vi.fn().mockResolvedValue([sampleJob]) },
        { deduplicate: vi.fn().mockResolvedValue({ uniqueJobs: [sampleJob], duplicateJobs: [] }) },
        { generate: vi.fn().mockReturnValue('fp-1') },
        { isSubscribed: vi.fn().mockResolvedValue(true), getSubscribedUsers: vi.fn() },
        { getPreferences: vi.fn().mockResolvedValue(samplePrefs) },
        { filterLiveJobs: vi.fn().mockResolvedValue([sampleJob]), verify: vi.fn() },
        {
          set: vi.fn(),
          setIfNotExists: vi.fn(),
          get: vi.fn(),
          delete: vi.fn(),
          mget: vi.fn().mockResolvedValue([]),
          mset: vi.fn().mockResolvedValue(undefined),
        },
      );

      const outcome = await stage.collectForUser(42);
      expect(outcome.status).toBe('collected');
      if (outcome.status === 'collected') {
        expect(outcome.preferences).toEqual(samplePrefs);
        expect(outcome.liveJobs).toEqual([sampleJob]);
        expect(outcome.rawCount).toBe(1);
      }
    });

    it('deduplicates globally across subscribers using fingerprint map', async () => {
      const stage = new PipelineCollectionStage(
        { collectJobs: vi.fn().mockResolvedValue([sampleJob]) },
        { deduplicate: vi.fn().mockResolvedValue({ uniqueJobs: [sampleJob], duplicateJobs: [] }) },
        { generate: vi.fn().mockReturnValue('shared-fp') },
        { isSubscribed: vi.fn().mockResolvedValue(true), getSubscribedUsers: vi.fn() },
        {
          getPreferences: vi
            .fn()
            .mockResolvedValueOnce(samplePrefs)
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(samplePrefs),
        },
        { filterLiveJobs: vi.fn().mockResolvedValue([sampleJob]), verify: vi.fn() },
        {
          set: vi.fn(),
          setIfNotExists: vi.fn(),
          get: vi.fn(),
          delete: vi.fn(),
          mget: vi.fn().mockResolvedValue([]),
          mset: vi.fn().mockResolvedValue(undefined),
        },
      );

      const batch = await stage.collectForSubscribers([1, 2, 3]);
      expect(batch.totalJobsCollected).toBe(2);
      expect(batch.skippedNoPreferences).toBe(1);
      expect(batch.errors).toBe(0);
      expect(batch.uniqueJobs).toHaveLength(1);
      expect(batch.userJobs.get(1)).toEqual([sampleJob]);
      expect(batch.userJobs.get(3)).toEqual([sampleJob]);
    });
  });

  describe('PipelineCacheStage', () => {
    it('caches unique jobs and filters/records per-user sent jobs via batched mset/mget', async () => {
      const cache = {
        set: vi.fn().mockResolvedValue(undefined),
        setIfNotExists: vi.fn().mockResolvedValue(true),
        get: vi.fn().mockResolvedValue(null),
        delete: vi.fn(),
        mget: vi
          .fn()
          .mockImplementation(async (keys: string[]) =>
            keys.map((key) => (key === 'user:7:sent:fp-sent' ? { sentAt: '2026-12-01' } : null)),
          ),
        mset: vi.fn().mockResolvedValue(undefined),
      };
      const fp = {
        generate: vi.fn((job: Job) => (job.title === 'Sent' ? 'fp-sent' : 'fp-fresh')),
      };

      const stage = new PipelineCacheStage(cache, fp);
      await stage.cacheJobs([sampleJob]);
      expect(cache.mset).toHaveBeenCalledWith([
        { key: 'job:fp-fresh', value: sampleJob, ttl: expect.any(Number) },
      ]);

      const unsent = await stage.filterUnsentMatches(7, [
        { job: { ...sampleJob, title: 'Sent' }, score: 90, reason: 'r1' },
        { job: { ...sampleJob, title: 'Fresh' }, score: 85, reason: 'r2' },
      ]);
      expect(unsent).toHaveLength(1);
      expect(unsent[0].job.title).toBe('Fresh');

      await stage.recordSentMatches(7, unsent);
      expect(cache.mset).toHaveBeenCalledWith([
        {
          key: 'user:7:sent:fp-fresh',
          value: expect.objectContaining({ jobTitle: 'Fresh' }),
          ttl: expect.any(Number),
        },
      ]);
    });
  });

  describe('PipelineMatchStage', () => {
    it('filters matches below minimum score threshold', async () => {
      const analyses = new Map();
      const matchingService = {
        analyzeJobs: vi.fn().mockResolvedValue(analyses),
        matchJobs: vi.fn().mockResolvedValue([
          { job: sampleJob, score: 80, reason: 'pass' },
          { job: { ...sampleJob, title: 'Low' }, score: 30, reason: 'fail' },
        ]),
      };

      const stage = new PipelineMatchStage(matchingService, 60);
      await stage.analyzeUniqueJobs([sampleJob]);
      const quality = await stage.matchQualityJobs([sampleJob], samplePrefs, analyses);

      expect(quality).toHaveLength(1);
      expect(quality[0].score).toBe(80);
    });
  });

  describe('PipelineDispatchStage & JobPipelineService run() vs runForUser()', () => {
    it('returns no_match when all quality matches were previously sent', async () => {
      const cacheStage = new PipelineCacheStage(
        {
          set: vi.fn(),
          setIfNotExists: vi.fn(),
          get: vi.fn().mockResolvedValue({ sentAt: '2026-12-01' }),
          delete: vi.fn(),
          mget: vi.fn().mockResolvedValue([{ sentAt: '2026-12-01' }]),
          mset: vi.fn().mockResolvedValue(undefined),
        },
        { generate: vi.fn().mockReturnValue('fp-1') },
      );
      const notifier = { sendJobs: vi.fn() };
      const dispatch = new PipelineDispatchStage(cacheStage, notifier);

      const outcome = await dispatch.deliverMatches(10, [
        { job: sampleJob, score: 90, reason: 'good' },
      ]);
      expect(outcome).toBe('no_match');
      expect(notifier.sendJobs).not.toHaveBeenCalled();
    });

    it('produces consistent delivery between run() and runForUser() with shared stage flow', async () => {
      const cache = {
        set: vi.fn().mockResolvedValue(undefined),
        setIfNotExists: vi.fn().mockResolvedValue(true),
        get: vi.fn().mockResolvedValue(null),
        delete: vi.fn().mockResolvedValue(undefined),
        mget: vi.fn().mockImplementation(async (keys: string[]) => keys.map(() => null)),
        mset: vi.fn().mockResolvedValue(undefined),
      };
      const notifier = { sendJobs: vi.fn().mockResolvedValue(undefined) };
      const service = new JobPipelineService(
        { collectJobs: vi.fn().mockResolvedValue([sampleJob]) },
        { deduplicate: vi.fn().mockResolvedValue({ uniqueJobs: [sampleJob], duplicateJobs: [] }) },
        { generate: vi.fn().mockReturnValue('fp-unified') },
        cache,
        {
          getSubscribedUsers: vi.fn().mockResolvedValue([101]),
          isSubscribed: vi.fn().mockResolvedValue(true),
        },
        { getPreferences: vi.fn().mockResolvedValue(samplePrefs) },
        {
          analyzeJobs: vi.fn().mockResolvedValue(new Map()),
          matchJobs: vi.fn().mockResolvedValue([{ job: sampleJob, score: 88, reason: 'great' }]),
        },
        notifier,
        undefined,
        { filterLiveJobs: vi.fn().mockResolvedValue([sampleJob]), verify: vi.fn() } as any,
      );

      const batchRes = await service.run();
      expect(batchRes.notifiedWithJobs).toBe(1);
      expect(batchRes.totalJobsCollected).toBe(1);
      expect(notifier.sendJobs).toHaveBeenCalledTimes(1);

      const singleOutcome = await service.runForUser(101);
      expect(singleOutcome).toBe('sent_jobs');
      expect(balanceMatchesBySource).toBeTypeOf('function');
    });
  });
});

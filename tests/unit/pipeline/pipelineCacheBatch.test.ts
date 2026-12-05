import { describe, it, expect, vi } from 'vitest';
import { PipelineCacheStage } from '../../../src/modules/jobs/pipeline/pipelineCache.stage.js';
import { JobSourceType, type Job } from '../../../src/modules/jobs/job.types.js';
import { ExperienceLevel, WorkType } from '../../../src/shared/types/job.js';
import type { Cache } from '../../../src/cache/cache.interface.js';

const createJob = (idx: number): Job => ({
  title: `Backend Engineer ${idx}`,
  company: 'Acme Corp',
  source: JobSourceType.REMOTIVE,
  applicationUrl: `https://acme.test/apply/${idx}`,
  url: `https://acme.test/jobs/${idx}`,
  workType: WorkType.REMOTE,
  experienceLevel: ExperienceLevel.SENIOR,
  skills: ['TypeScript'],
  publicationDate: new Date('2026-12-01T10:00:00Z'),
  scrapedAt: new Date('2026-12-01T10:00:00Z'),
});

describe('TASK-53 PipelineCacheStage Batched Operations', () => {
  it('uses cache.mset once in cacheJobs instead of per-job cache.set loops', async () => {
    const mset = vi.fn().mockResolvedValue(undefined);
    const set = vi.fn();
    const cache: Cache = {
      set,
      setIfNotExists: vi.fn().mockResolvedValue(true),
      get: vi.fn().mockResolvedValue(null),
      delete: vi.fn().mockResolvedValue(undefined),
      mget: vi.fn().mockResolvedValue([]),
      mset,
    };
    const fp = { generate: (job: Job) => `fp-${job.title}` };
    const stage = new PipelineCacheStage(cache, fp);

    const jobs = [createJob(1), createJob(2), createJob(3)];
    await stage.cacheJobs(jobs);

    expect(set).not.toHaveBeenCalled();
    expect(mset).toHaveBeenCalledTimes(1);
    expect(mset).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ key: 'job:fp-Backend Engineer 1', value: jobs[0] }),
        expect.objectContaining({ key: 'job:fp-Backend Engineer 2', value: jobs[1] }),
        expect.objectContaining({ key: 'job:fp-Backend Engineer 3', value: jobs[2] }),
      ]),
    );
  });

  it('uses cache.mget once in filterUnsentMatches instead of per-job cache.get loops', async () => {
    const mget = vi.fn().mockResolvedValue([{ sentAt: '2026-12-01' }, null, null]);
    const get = vi.fn();
    const cache: Cache = {
      set: vi.fn(),
      setIfNotExists: vi.fn(),
      get,
      delete: vi.fn(),
      mget,
      mset: vi.fn(),
    };
    const fp = { generate: (job: Job) => `fp-${job.title}` };
    const stage = new PipelineCacheStage(cache, fp);

    const matches = [1, 2, 3].map((i) => ({ job: createJob(i), score: 85, reason: 'match' }));
    const unsent = await stage.filterUnsentMatches(42, matches);

    expect(get).not.toHaveBeenCalled();
    expect(mget).toHaveBeenCalledTimes(1);
    expect(mget).toHaveBeenCalledWith([
      'user:42:sent:fp-Backend Engineer 1',
      'user:42:sent:fp-Backend Engineer 2',
      'user:42:sent:fp-Backend Engineer 3',
    ]);
    expect(unsent.map((m) => m.job.title)).toEqual(['Backend Engineer 2', 'Backend Engineer 3']);
  });

  it('batches multi-user unsent filtering and sent recording in single mget / mset calls', async () => {
    const mget = vi
      .fn()
      .mockResolvedValue([{ sentAt: '2026-12-01' }, null, null, { sentAt: '2026-12-01' }]);
    const mset = vi.fn().mockResolvedValue(undefined);
    const cache: Cache = {
      set: vi.fn(),
      setIfNotExists: vi.fn(),
      get: vi.fn(),
      delete: vi.fn(),
      mget,
      mset,
    };
    const fp = { generate: (job: Job) => `fp-${job.title}` };
    const stage = new PipelineCacheStage(cache, fp);

    const j1 = { job: createJob(1), score: 90, reason: 'r1' };
    const j2 = { job: createJob(2), score: 85, reason: 'r2' };

    const filteredByUser = await (stage as any).filterUnsentMatchesBatch([
      { userId: 10, matches: [j1, j2] },
      { userId: 20, matches: [j1, j2] },
    ]);

    expect(mget).toHaveBeenCalledTimes(1);
    expect(mget).toHaveBeenCalledWith([
      'user:10:sent:fp-Backend Engineer 1',
      'user:10:sent:fp-Backend Engineer 2',
      'user:20:sent:fp-Backend Engineer 1',
      'user:20:sent:fp-Backend Engineer 2',
    ]);
    expect(filteredByUser.get(10)).toEqual([j2]);
    expect(filteredByUser.get(20)).toEqual([j1]);

    await (stage as any).recordSentMatchesBatch([
      { userId: 10, matches: [j2] },
      { userId: 20, matches: [j1] },
    ]);

    expect(mset).toHaveBeenCalledTimes(1);
    expect(mset).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ key: 'user:10:sent:fp-Backend Engineer 2' }),
        expect.objectContaining({ key: 'user:20:sent:fp-Backend Engineer 1' }),
      ]),
    );
  });
});

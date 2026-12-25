import { describe, it, expect, vi } from 'vitest';
import ms from 'ms';
import { InMemoryCache } from '../../src/cache/inMemory.cache.js';
import { JobExplorerService } from '../../src/modules/jobs/jobExplorer.service.js';
import { PrismaJobRepository } from '../../src/modules/jobs/repositories/prismaJob.repository.js';
import { PrismaUserPreferenceRepository } from '../../src/modules/preferences/repositories/prismaUserPreference.repository.js';
import {
  FrameworkFilterMode,
  RegionPreference,
  RemoteScope,
  Specialization,
} from '../../src/shared/types/domain.types.js';
import { computePreferenceHash } from '../../src/modules/preferences/preference.hasher.js';

describe('TASK-68 Integration: Framework Filtering in JobExplorer & Repository Projection', () => {
  const now = new Date();

  const dbJobs = [
    {
      id: 'job-django',
      title: 'Backend Engineer',
      company: 'PyCorp',
      source: 'greenhouse',
      url: 'https://example.com/jobs/django',
      applicationUrl: 'https://example.com/apply/django',
      location: 'Remote',
      country: null,
      remoteScope: RemoteScope.WORLDWIDE,
      primarySpecialization: Specialization.BACKEND,
      secondarySpecialization: null,
      experienceLevel: 'MID',
      workType: 'FULL_TIME',
      skills: ['Python', 'Django', 'PostgreSQL'],
      description: 'Build scalable Python Django microservices.',
      publishedAt: new Date(now.getTime() - ms('2h')),
      scrapedAt: now,
      lastSeenAt: now,
      status: 'ACTIVE',
      analysisStatus: 'READY',
    },
    {
      id: 'job-laravel',
      title: 'Backend Engineer',
      company: 'PhpCo',
      source: 'greenhouse',
      url: 'https://example.com/jobs/laravel',
      applicationUrl: 'https://example.com/apply/laravel',
      location: 'Remote',
      country: null,
      remoteScope: RemoteScope.WORLDWIDE,
      primarySpecialization: Specialization.BACKEND,
      secondarySpecialization: null,
      experienceLevel: 'MID',
      workType: 'FULL_TIME',
      skills: ['PHP', 'Laravel', 'MySQL'],
      description: 'Build modern SaaS backends with Laravel.',
      publishedAt: new Date(now.getTime() - ms('2h')),
      scrapedAt: now,
      lastSeenAt: now,
      status: 'ACTIVE',
      analysisStatus: 'READY',
    },
  ];

  function createExplorer(userPref: Record<string, unknown>) {
    const prismaMock = {
      userPreference: {
        findUnique: vi.fn().mockResolvedValue(userPref),
      },
      job: {
        findMany: vi.fn().mockResolvedValue(dbJobs),
      },
      sentJob: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    } as any;

    const jobRepo = new PrismaJobRepository(prismaMock);
    const prefRepo = new PrismaUserPreferenceRepository(prismaMock);
    const explorer = new JobExplorerService({
      jobRepository: jobRepo,
      preferenceRepository: prefRepo,
      cache: new InMemoryCache(),
    });

    return { explorer, prismaMock };
  }

  it('requests skills & description projection and ranks matching framework first in BOOST mode', async () => {
    const { explorer, prismaMock } = createExplorer({
      id: 'pref-boost',
      userId: 'user-boost',
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.BOTH,
      frameworks: ['LARAVEL'],
      frameworkFilterMode: FrameworkFilterMode.BOOST,
      experienceLevel: 'MID',
      workType: null,
      preferenceHash: computePreferenceHash({
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        frameworks: ['LARAVEL'],
        frameworkFilterMode: FrameworkFilterMode.BOOST,
        experienceLevel: 'MID',
      }),
      updatedAt: now,
    });

    const result = await explorer.getJobsForUser('user-boost', { sort: 'BEST_MATCH' });

    expect(result.hasMatches).toBe(true);
    expect(result.jobs.map((j) => j.id)).toEqual(['job-laravel', 'job-django']);
    expect(result.jobs[0].score!).toBeGreaterThan(result.jobs[1].score!);

    const selectArg = prismaMock.job.findMany.mock.calls[0][0].select;
    expect(selectArg.skills).toBe(true);
    expect(selectArg.description).toBe(true);
  });

  it('filters out non-matching frameworks completely in STRICT mode', async () => {
    const { explorer } = createExplorer({
      id: 'pref-strict',
      userId: 'user-strict',
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.BOTH,
      frameworks: ['LARAVEL'],
      frameworkFilterMode: FrameworkFilterMode.STRICT,
      experienceLevel: 'MID',
      workType: null,
      preferenceHash: computePreferenceHash({
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        frameworks: ['LARAVEL'],
        frameworkFilterMode: FrameworkFilterMode.STRICT,
        experienceLevel: 'MID',
      }),
      updatedAt: now,
    });

    const result = await explorer.getJobsForUser('user-strict', { sort: 'BEST_MATCH' });

    expect(result.hasMatches).toBe(true);
    expect(result.jobs.map((j) => j.id)).toEqual(['job-laravel']);
  });

  it('preserves lean projection without skills/description and passes all jobs when frameworks is empty', async () => {
    const { explorer, prismaMock } = createExplorer({
      id: 'pref-empty',
      userId: 'user-empty',
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.BOTH,
      frameworks: [],
      frameworkFilterMode: FrameworkFilterMode.BOOST,
      experienceLevel: 'MID',
      workType: null,
      preferenceHash: computePreferenceHash({
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        experienceLevel: 'MID',
      }),
      updatedAt: now,
    });

    const result = await explorer.getJobsForUser('user-empty', { sort: 'BEST_MATCH' });

    expect(result.hasMatches).toBe(true);
    expect(result.jobs).toHaveLength(2);

    const selectArg = prismaMock.job.findMany.mock.calls[0][0].select;
    expect(selectArg.skills).toBeUndefined();
    expect(selectArg.description).toBeUndefined();
  });
});

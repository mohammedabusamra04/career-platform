import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UnifonicJobSource } from '../../../src/modules/jobs/sources/regionalMena/unifonic.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';
import { WorkType } from '../../../src/shared/types/job.js';

describe('UnifonicJobSource (Recruitee JSON API)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps remote/on-site engineering roles and rejects Finance, Revenue, closed, and non-tech listings', async () => {
    const nowIso = new Date().toISOString();
    const pastIso = new Date(Date.now() - 86_400_000).toISOString();

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        offers: [
          {
            id: 1,
            title: 'Senior Software Development Engineer in Test',
            department: 'Products & Engineering',
            city: 'Cairo',
            country: 'Egypt',
            country_code: 'EG',
            remote: true,
            hybrid: false,
            status: 'published',
            careers_url: 'https://jobs.unifonic.com/o/senior-sdet',
            published_at: nowIso,
            description: 'Automated testing and QA engineering.',
          },
          {
            id: 2,
            title: 'Senior Accountant – Segmentify',
            department: 'Strategy & Finance',
            city: 'Istanbul',
            country: 'Turkey',
            country_code: 'TR',
            remote: false,
            status: 'published',
            careers_url: 'https://jobs.unifonic.com/o/senior-accountant',
            published_at: nowIso,
          },
          {
            id: 3,
            title: 'Senior Account Manager',
            department: 'Revenue',
            city: 'Riyadh',
            country: 'Saudi Arabia',
            country_code: 'SA',
            remote: false,
            status: 'published',
            careers_url: 'https://jobs.unifonic.com/o/account-manager',
            published_at: nowIso,
          },
          {
            id: 4,
            title: 'Backend Engineer',
            department: 'Products & Engineering',
            city: 'Amman',
            country: 'Jordan',
            country_code: 'JO',
            remote: true,
            status: 'published',
            close_at: pastIso,
            careers_url: 'https://jobs.unifonic.com/o/expired-backend',
            published_at: nowIso,
          },
        ],
      }),
    });

    const source = new UnifonicJobSource();
    const jobs = await source.fetchJobs();

    expect(source.type).toBe(JobSourceType.UNIFONIC);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: 'Senior Software Development Engineer in Test',
      company: 'Unifonic',
      country: 'EG',
      remote: true,
      workType: WorkType.REMOTE,
      url: 'https://jobs.unifonic.com/o/senior-sdet',
    });
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TanqeebJobSource } from '../../../src/modules/jobs/sources/regionalMena/tanqeeb.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';
import { ExperienceLevel, WorkType } from '../../../src/shared/types/job.js';
import { loadSourceFixture } from '../../helpers/fixtureLoader.js';

describe('TanqeebJobSource (TASK-25.2: Fixture Testing)', () => {
  let source: TanqeebJobSource;

  beforeEach(() => {
    source = new TanqeebJobSource();
    vi.restoreAllMocks();
  });

  it('should have type TANQEEB', () => {
    expect(source.type).toBe(JobSourceType.TANQEEB);
  });

  it('should parse Tanqeeb HTML fixture and extract jobs with location and remote detection', async () => {
    const fixtureHtml = loadSourceFixture('tanqeeb.html');

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => fixtureHtml,
    });

    const jobs = await source.fetchJobs({
      jobTitle: 'Developer',
      experienceLevel: ExperienceLevel.UNKNOWN,
    });

    expect(jobs).toHaveLength(2);

    // Job 1: On-site job with relative link converted to absolute
    expect(jobs[0]).toMatchObject({
      title: 'Senior Frontend Engineer (React/TypeScript)',
      company: 'Saudi Telecom Company (STC)',
      source: JobSourceType.TANQEEB,
      applicationUrl: 'https://www.tanqeeb.com/en/jobs/frontend-engineer-riyadh-101',
      url: 'https://www.tanqeeb.com/en/jobs/frontend-engineer-riyadh-101',
      location: 'Riyadh, Saudi Arabia',
      remote: false,
      experienceLevel: ExperienceLevel.UNKNOWN,
    });
    expect(jobs[0].description).toContain('We are hiring a Senior Frontend Engineer');

    // Job 2: Remote keyword in title/desc triggers remote flag
    expect(jobs[1]).toMatchObject({
      title: 'Remote Backend Go Developer',
      company: 'Fintech Hub',
      location: 'Remote',
      remote: true,
      workType: WorkType.REMOTE,
    });
  });

  it('should handle network failure gracefully', async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error('Fetch failed'));
    const jobs = await source.fetchJobs({ jobTitle: 'developer' });
    expect(jobs).toEqual([]);
  });

  it('paginates up to 2 pages (40 jobs), stops on 48h cutoff, and splits across 10 specializations', async () => {
    const makeCards = (prefix: string, count: number, dateText = '1 day ago'): string =>
      Array.from(
        { length: count },
        (_, i) => `
        <div class="card-list-item">
          <h2><a href="/en/jobs/${prefix}-${i}">${prefix} Job ${i}</a></h2>
          <span class="card-company">Gulf Tech</span>
          <span class="card-location">Dubai</span>
          <span class="date">${dateText}</span>
        </div>`,
      ).join('');

    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const match = /[?&]page=(\d+)/.exec(url);
      const page = match ? Number(match[1]) : 1;
      return { ok: true, text: async () => (page <= 4 ? makeCards(`p${page}`, 24) : '') };
    });
    const jobs = await source.fetchJobs({ jobTitle: 'DevOps' });
    expect(jobs).toHaveLength(40);

    const earlyStopFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('page=2')) {
        return { ok: true, text: async () => makeCards('old', 2, '5 days ago') };
      }
      return { ok: true, text: async () => makeCards('fresh', 7, '1 day ago') };
    });
    global.fetch = earlyStopFetch;
    const freshJobs = await source.fetchJobs({ jobTitle: 'DevOps' });
    expect(freshJobs).toHaveLength(7);
    expect(earlyStopFetch.mock.calls.some(([u]) => String(u).includes('page=3'))).toBe(false);

    const seenQueries = new Set<string>();
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(String(url));
      const q = parsed.searchParams.get('keywords') || '';
      const page = Number(parsed.searchParams.get('page') || '1');
      seenQueries.add(q);
      if (page > 1) return { ok: true, text: async () => '' };
      return { ok: true, text: async () => makeCards(q, 8) };
    });
    const splitJobs = await source.fetchJobs();
    expect(seenQueries.size).toBe(10);
    expect(splitJobs).toHaveLength(40);
  });
});

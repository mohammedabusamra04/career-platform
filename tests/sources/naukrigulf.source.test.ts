import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NaukrigulfJobSource } from '../../src/modules/jobs/sources/naukrigulf.source.js';
import { JobSourceType } from '../../src/modules/jobs/job.types.js';
import { ExperienceLevel, WorkType } from '../../src/shared/types/job.js';
import { loadSourceFixture } from '../helpers/fixtureLoader.js';

describe('NaukrigulfJobSource (TASK-25.2: GCC & Gulf Job Board)', () => {
  let source: NaukrigulfJobSource;

  beforeEach(() => {
    source = new NaukrigulfJobSource();
    vi.restoreAllMocks();
  });

  it('should have type NARIGULF', () => {
    expect(source.type).toBe(JobSourceType.NARIGULF);
  });

  it('should parse Naukrigulf HTML fixture and extract GCC job postings accurately', async () => {
    const fixtureHtml = loadSourceFixture('naukrigulf.html');

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => fixtureHtml,
    });

    const jobs = await source.fetchJobs({
      jobTitle: 'Cloud Solutions',
      experienceLevel: ExperienceLevel.UNKNOWN,
    });

    expect(jobs).toHaveLength(2);

    // Job 1: On-site GCC job (Riyadh, Saudi Arabia) with relative link resolved
    const job1 = jobs[0];
    expect(job1).toMatchObject({
      title: 'Senior Cloud Solutions Architect',
      company: 'Al-Futtaim Technologies',
      source: JobSourceType.NARIGULF,
      applicationUrl:
        'https://www.naukrigulf.com/job-listings-cloud-solutions-architect-riyadh-saudi-arabia-101',
      url: 'https://www.naukrigulf.com/job-listings-cloud-solutions-architect-riyadh-saudi-arabia-101',
      location: 'Riyadh, Saudi Arabia',
      remote: false,
      workType: WorkType.ON_SITE,
      experienceLevel: ExperienceLevel.UNKNOWN,
    });
    expect(job1.description).toContain('AWS and Azure');
    expect(job1.publicationDate).toBeInstanceOf(Date);

    // Job 2: Remote Gulf job detection via title / location keyword
    const job2 = jobs[1];
    expect(job2.title).toBe('Remote React Frontend Developer');
    expect(job2.company).toBe('Gulf Fintech Labs');
    expect(job2.location).toContain('Dubai, UAE');
    expect(job2.remote).toBe(true);
    expect(job2.workType).toBe(WorkType.REMOTE);
  });

  it('should support global collection without query parameter', async () => {
    const fixtureHtml = loadSourceFixture('naukrigulf.html');

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => fixtureHtml,
    });

    const jobs = await source.fetchJobs();
    expect(jobs).toHaveLength(2);
    expect(jobs[0].company).toBe('Al-Futtaim Technologies');
  });

  it('should return empty array on network failure gracefully', async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error('Fetch failed'));
    const jobs = await source.fetchJobs({ jobTitle: 'developer' });
    expect(jobs).toEqual([]);
  });

  it('paginates 5 pages (100 jobs), stops on 48h cutoff, and splits across 10 specializations', async () => {
    const makeCards = (prefix: string, count: number, dateText = '15 hours ago'): string =>
      Array.from(
        { length: count },
        (_, i) => `
        <article class="ng-job-tuple">
          <h2 class="title"><a href="/job-listings-${prefix}-${i}">${prefix} Role ${i}</a></h2>
          <div class="company-name">GCC Corp</div>
          <span class="location">Riyadh</span>
          <span class="time">${dateText}</span>
        </article>`,
      ).join('');

    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const match = /[?&]page=(\d+)/.exec(url);
      const page = match ? Number(match[1]) : 1;
      return { ok: true, text: async () => (page <= 5 ? makeCards(`p${page}`, 20) : '') };
    });
    const jobs = await source.fetchJobs({ jobTitle: 'Data Engineer' });
    expect(jobs).toHaveLength(100);

    const earlyStopFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('page=2')) {
        return { ok: true, text: async () => makeCards('old', 2, '4 days ago') };
      }
      return { ok: true, text: async () => makeCards('fresh', 8, '15 hours ago') };
    });
    global.fetch = earlyStopFetch;
    const freshJobs = await source.fetchJobs({ jobTitle: 'Data Engineer' });
    expect(freshJobs).toHaveLength(8);
    expect(earlyStopFetch.mock.calls.some(([u]) => String(u).includes('page=3'))).toBe(false);

    const seenUrls = new Set<string>();
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(String(url));
      const page = Number(parsed.searchParams.get('page') || '1');
      if (page > 1) return { ok: true, text: async () => '' };
      seenUrls.add(parsed.pathname);
      return { ok: true, text: async () => makeCards(parsed.pathname.replace(/\W+/g, ''), 9) };
    });
    const splitJobs = await source.fetchJobs();
    expect(seenUrls.size).toBe(10);
    expect(splitJobs).toHaveLength(90);
  });
});

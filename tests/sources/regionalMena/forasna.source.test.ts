import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ForasnaJobSource } from '../../../src/modules/jobs/sources/regionalMena/forasna.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';
import logger from '../../../src/shared/utils/logger.js';

describe('ForasnaJobSource', () => {
  let source: ForasnaJobSource;

  beforeEach(() => {
    source = new ForasnaJobSource();
    vi.restoreAllMocks();
  });

  it('should have type FORASNA', () => {
    expect(source.type).toBe(JobSourceType.FORASNA);
  });

  it('should parse Forasna HTML listings correctly', async () => {
    const mockHtml = `
      <div class="job-card">
        <h2><a href="/jobs/456-sales">IT Support Specialist</a></h2>
        <span class="company">Alexandria Systems</span>
        <span class="location">Alexandria, Egypt</span>
      </div>
    `;

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => mockHtml,
    });

    const jobs = await source.fetchJobs({ jobTitle: 'IT Support' });

    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: 'IT Support Specialist',
      company: 'Alexandria Systems',
      source: JobSourceType.FORASNA,
      applicationUrl: 'https://forasna.com/jobs/456-sales',
      url: 'https://forasna.com/jobs/456-sales',
      location: 'Alexandria, Egypt',
    });
  });

  it('should return empty array and log HTTP error + htmlLength on failure or 0-yield HTML', async () => {
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      statusText: 'Forbidden',
      text: async () => '<html>Challenge</html>',
    });

    const denied = await source.fetchJobs({ jobTitle: 'support' });
    expect(denied).toEqual([]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('HTTP 403'));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('htmlLength=22'));

    warnSpy.mockClear();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '<html><div>Empty page</div></html>',
    });

    const empty = await source.fetchJobs({ jobTitle: 'support' });
    expect(empty).toEqual([]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('htmlLength=34'));
  });

  it('parses Forasna JSON:API tail-offset listings newest-first and stops at 48h cutoff', async () => {
    const freshDate = new Date(Date.now() - 2 * 3600_000).toISOString();
    const staleDate = new Date(Date.now() - 72 * 3600_000).toISOString();

    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(String(url));
      const offset = parsed.searchParams.get('page[offset]');
      if (!offset) {
        return {
          ok: true,
          text: async () =>
            JSON.stringify({
              meta: { totalItems: '120' },
              data: [
                {
                  type: 'job',
                  id: '15196',
                  attributes: {
                    title: 'Old Job From 2018',
                    postedAt: { date: '2018-05-09 14:06:11.000000' },
                  },
                },
              ],
            }),
        };
      }
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            meta: { totalItems: '120' },
            data: [
              {
                type: 'job',
                id: '450001',
                attributes: {
                  title: 'Stale Support Role',
                  description: '<p>Old posting</p>',
                  company: { nameEn: 'Old Co', nameAr: 'شركة قديمة' },
                  location: { country: { name: 'مصر' }, governate: { name: 'القاهرة' } },
                  postedAt: { date: staleDate },
                },
              },
              {
                type: 'job',
                id: '450099',
                attributes: {
                  title: 'Application Developer',
                  description: '<p>Build web and backend systems</p>',
                  company: { nameEn: 'Cairo Systems', nameAr: 'كايرو سيستمز' },
                  location: { country: { name: 'مصر' }, governate: { name: 'الجيزة' } },
                  postedAt: { date: freshDate },
                },
              },
            ],
          }),
      };
    });

    const jobs = await source.fetchJobs({ jobTitle: 'Application Developer' });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: 'Application Developer',
      company: 'كايرو سيستمز',
      source: JobSourceType.FORASNA,
      applicationUrl: 'https://forasna.com/job/p/450099',
      url: 'https://forasna.com/job/p/450099',
      location: 'الجيزة, مصر',
      description: 'Build web and backend systems',
    });
  });

  it('paginates across 2 pages (50 jobs), halts at 48h cutoff, and splits across 10 specializations', async () => {
    const makeCards = (prefix: string, count: number, dateText = '8 hours ago'): string =>
      Array.from(
        { length: count },
        (_, i) => `
        <div class="job-card">
          <h2><a href="/jobs/${prefix}-${i}">${prefix} Dev ${i}</a></h2>
          <span class="company">Cairo Corp</span>
          <span class="location">Cairo, Egypt</span>
          <span class="date">${dateText}</span>
        </div>`,
      ).join('');

    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(String(url));
      const offset = Number(parsed.searchParams.get('page[offset]') || '0');
      const page = Math.floor(offset / 50) + 1;
      return { ok: true, text: async () => (page <= 4 ? makeCards(`p${page}`, 25) : '') };
    });
    const jobs = await source.fetchJobs({ jobTitle: 'Frontend Developer' });
    expect(jobs).toHaveLength(50);

    const earlyStopFetch = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(String(url));
      const offset = Number(parsed.searchParams.get('page[offset]') || '0');
      if (offset === 50) {
        return { ok: true, text: async () => makeCards('old', 2, '3 days ago') };
      }
      return { ok: true, text: async () => makeCards('fresh', 6, '8 hours ago') };
    });
    global.fetch = earlyStopFetch;
    const freshJobs = await source.fetchJobs({ jobTitle: 'Frontend Developer' });
    expect(freshJobs).toHaveLength(6);
    expect(
      earlyStopFetch.mock.calls.some(
        ([u]) => String(u).includes('offset%5D=100') || String(u).includes('offset]=100'),
      ),
    ).toBe(false);

    const seenQueries = new Set<string>();
    let hitInternFeed = false;
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const rawUrl = String(url);
      if (
        rawUrl.includes('filters[jobType]=internship') ||
        rawUrl.includes('filters%5BjobType%5D=internship')
      ) {
        hitInternFeed = true;
        return { ok: true, text: async () => '' };
      }
      const parsed = new URL(rawUrl);
      const q = parsed.searchParams.get('q') || '';
      const offset = Number(parsed.searchParams.get('page[offset]') || '0');
      seenQueries.add(q);
      if (offset > 0) return { ok: true, text: async () => '' };
      return { ok: true, text: async () => makeCards(q, 8) };
    });
    const splitJobs = await source.fetchJobs();
    expect(seenQueries.size).toBe(10);
    expect(hitInternFeed).toBe(true);
    expect(splitJobs).toHaveLength(50);
  });
});

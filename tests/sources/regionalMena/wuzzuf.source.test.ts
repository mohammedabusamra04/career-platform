import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WuzzufJobSource } from '../../../src/modules/jobs/sources/regionalMena/wuzzuf.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';
import { WorkType } from '../../../src/shared/types/job.js';
import logger from '../../../src/shared/utils/logger.js';

describe('WuzzufJobSource', () => {
  let source: WuzzufJobSource;

  beforeEach(() => {
    source = new WuzzufJobSource();
    vi.restoreAllMocks();
  });

  it('should have type WUZZUF', () => {
    expect(source.type).toBe(JobSourceType.WUZZUF);
  });

  it('should parse Wuzzuf search HTML listings', async () => {
    const mockHtml = `
      <div class="css-1gatmva">
        <h2><a href="/jobs/p/123-backend-developer">Backend Developer</a></h2>
        <a class="css-ipsyv7">Cairo Tech Ltd</a>
        <span class="css-5wys0k">Cairo, Egypt</span>
      </div>
    `;

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => mockHtml,
    });

    const jobs = await source.fetchJobs({ jobTitle: 'Backend Developer' });

    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: 'Backend Developer',
      company: 'Cairo Tech Ltd',
      source: JobSourceType.WUZZUF,
      applicationUrl: 'https://wuzzuf.net/jobs/p/123-backend-developer',
      url: 'https://wuzzuf.net/jobs/p/123-backend-developer',
      location: 'Cairo, Egypt',
    });
  });

  it('should return empty array and log HTTP error + htmlLength on failure or 0-yield HTML', async () => {
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      statusText: 'Forbidden',
      text: async () => '<html>Just a moment...</html>',
    });

    const denied = await source.fetchJobs({ jobTitle: 'developer' });
    expect(denied).toEqual([]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('HTTP 403'));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('htmlLength=29'));

    warnSpy.mockClear();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '<html><body><div>No matching cards</div></body></html>',
    });

    const zeroYield = await source.fetchJobs({ jobTitle: 'developer' });
    expect(zeroYield).toEqual([]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('htmlLength=54'));
  });

  it('parses Wuzzuf JSON:API search and batch job details into normalized jobs', async () => {
    const nowIso = new Date().toISOString();
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const target = String(url);
      if (target.includes('/api/search/job')) {
        expect(target).toContain('q=Backend%20Developer');
        return {
          ok: true,
          text: async () =>
            JSON.stringify({
              meta: { totalResultsCount: 1 },
              data: [{ type: 'jobSearch', id: 'job-uuid-1' }],
            }),
        };
      }
      if (target.includes('/api/job')) {
        expect(target).toContain('filter[id]=job-uuid-1');
        return {
          ok: true,
          text: async () =>
            JSON.stringify({
              data: [
                {
                  type: 'job',
                  id: 'job-uuid-1',
                  attributes: {
                    title: 'Senior Magento & Backend Developer',
                    slug: 'abc-senior-magento-backend-developer-cairo',
                    description: '<p>Build scalable PHP and Magento APIs.</p>',
                    keywords: ['PHP', 'Magento', 'MySQL'],
                    postedAt: nowIso,
                    workplaceArrangement: {
                      translations: { displayed_name: { en: 'remote' } },
                    },
                    location: {
                      city: { name: 'Cairo' },
                      country: { name: 'Egypt' },
                    },
                  },
                  relationships: {
                    company: { data: { type: 'company', id: 'comp-42' } },
                  },
                },
              ],
              included: [
                {
                  type: 'company',
                  id: 'comp-42',
                  attributes: { name: 'Nile Commerce Tech' },
                },
              ],
            }),
        };
      }
      return { ok: true, text: async () => JSON.stringify({ data: [] }) };
    });

    const jobs = await source.fetchJobs({ jobTitle: 'Backend Developer' });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: 'Senior Magento & Backend Developer',
      company: 'Nile Commerce Tech',
      source: JobSourceType.WUZZUF,
      applicationUrl: 'https://wuzzuf.net/jobs/p/abc-senior-magento-backend-developer-cairo',
      url: 'https://wuzzuf.net/jobs/p/abc-senior-magento-backend-developer-cairo',
      location: 'Cairo, Egypt',
      remote: true,
      workType: WorkType.REMOTE,
      skills: ['PHP', 'Magento', 'MySQL'],
    });
  });

  it('paginates across 2 pages (44 jobs), stops at 48h cutoff, and splits across 10 specializations', async () => {
    const makeCards = (prefix: string, count: number, dateText = '6 hours ago'): string =>
      Array.from(
        { length: count },
        (_, i) => `
        <div class="css-1gatmva">
          <h2><a href="/jobs/p/${prefix}-${i}">${prefix} Engineer ${i}</a></h2>
          <a class="css-ipsyv7">Tech Co</a>
          <span class="css-5wys0k">Cairo, Egypt</span>
          <div class="css-4c4ojb">${dateText}</div>
        </div>`,
      ).join('');

    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(String(url));
      const offset = Number(parsed.searchParams.get('page[offset]') || '0');
      const pageIndex = Math.floor(offset / 20);
      if (pageIndex <= 3) {
        return { ok: true, text: async () => makeCards(`p${pageIndex + 1}`, 22) };
      }
      return { ok: true, text: async () => '' };
    });

    const paginatedJobs = await source.fetchJobs({ jobTitle: 'Backend Developer' });
    expect(paginatedJobs).toHaveLength(44);

    const earlyStopFetch = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes('page%5Boffset%5D=20') || String(url).includes('page[offset]=20')) {
        return { ok: true, text: async () => makeCards('old', 3, '4 days ago') };
      }
      return { ok: true, text: async () => makeCards('fresh', 10, '12 hours ago') };
    });
    global.fetch = earlyStopFetch;
    const freshJobs = await source.fetchJobs({ jobTitle: 'Backend Developer' });
    expect(freshJobs).toHaveLength(10);
    expect(
      earlyStopFetch.mock.calls.some(
        ([u]) => String(u).includes('offset%5D=40') || String(u).includes('offset]=40'),
      ),
    ).toBe(false);

    const seenQueries = new Set<string>();
    let hitStudentFeed = false;
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const rawUrl = String(url);
      const parsed = new URL(rawUrl);
      if (
        rawUrl.includes('filters[career_level]') ||
        rawUrl.includes('filters%5Bcareer_level%5D')
      ) {
        hitStudentFeed = true;
        return { ok: true, text: async () => '' };
      }
      const q = parsed.searchParams.get('q') || '';
      const offset = Number(parsed.searchParams.get('page[offset]') || '0');
      seenQueries.add(q);
      if (offset > 0) return { ok: true, text: async () => '' };
      return { ok: true, text: async () => makeCards(q, 9) };
    });
    const multiStackJobs = await source.fetchJobs();
    expect(seenQueries.size).toBe(10);
    expect(hitStudentFeed).toBe(true);
    expect(multiStackJobs).toHaveLength(40);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BaytJobSource } from '../../src/modules/jobs/sources/bayt.source.js';
import { JobSourceType } from '../../src/modules/jobs/job.types.js';

describe('BaytJobSource', () => {
  let source: BaytJobSource;

  beforeEach(() => {
    source = new BaytJobSource();
    vi.restoreAllMocks();
  });

  it('should have type BAYT', () => {
    expect(source.type).toBe(JobSourceType.BAYT);
  });

  it('should parse Bayt HTML and return mapped jobs', async () => {
    const mockHtml = `
      <ul>
        <li data-js-job>
          <h2><a href="/en/saudi-arabia/jobs/senior-nodejs-developer-12345/">Senior Node.js Developer</a></h2>
          <b class="company">Saudi Tech Co</b>
          <span class="t-mute">Riyadh, Saudi Arabia</span>
        </li>
      </ul>
    `;

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => mockHtml,
    });

    const jobs = await source.fetchJobs({ jobTitle: 'Node.js' });

    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: 'Senior Node.js Developer',
      company: 'Saudi Tech Co',
      source: JobSourceType.BAYT,
      applicationUrl: 'https://www.bayt.com/en/saudi-arabia/jobs/senior-nodejs-developer-12345/',
      url: 'https://www.bayt.com/en/saudi-arabia/jobs/senior-nodejs-developer-12345/',
      location: 'Riyadh, Saudi Arabia',
    });
  });

  it('should return empty array when fetch fails', async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error('Blocked'));
    const jobs = await source.fetchJobs({ jobTitle: 'developer' });
    expect(jobs).toEqual([]);
  });

  it('paginates across 4 pages to ingest 80-100 jobs instead of capping at 15', async () => {
    const buildPageHtml = (page: number, count: number): string =>
      `<ul>${Array.from(
        { length: count },
        (_, i) => `
        <li data-js-job>
          <h2><a href="/en/jobs/dev-p${page}-${i}/">Backend Developer P${page}-${i}</a></h2>
          <b class="company">Tech ${page}-${i}</b>
          <span class="t-mute">Riyadh</span>
          <span class="date">5 hours ago</span>
        </li>`,
      ).join('')}</ul>`;

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const match = /[?&]page=(\d+)/.exec(url);
      const page = match ? Number(match[1]) : 1;
      if (page <= 4) {
        return { ok: true, text: async () => buildPageHtml(page, 25) };
      }
      return { ok: true, text: async () => '<ul></ul>' };
    });
    global.fetch = fetchMock;

    const jobs = await source.fetchJobs({ jobTitle: 'Backend Developer' });

    expect(jobs).toHaveLength(100);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('halts pagination early when listings older than 48 hours are reached', async () => {
    const page1Html = `<ul>${Array.from(
      { length: 20 },
      (_, i) => `
      <li data-js-job>
        <h2><a href="/en/jobs/fresh-1-${i}/">Fresh Dev ${i}</a></h2>
        <span class="date">10 hours ago</span>
      </li>`,
    ).join('')}</ul>`;

    const page2Html = `<ul>
      ${Array.from(
        { length: 5 },
        (_, i) => `
        <li data-js-job>
          <h2><a href="/en/jobs/fresh-2-${i}/">Fresh Dev 2-${i}</a></h2>
          <span class="date">1 day ago</span>
        </li>`,
      ).join('')}
      <li data-js-job>
        <h2><a href="/en/jobs/stale-2-1/">Stale Dev</a></h2>
        <span class="date">3 days ago</span>
      </li>
    </ul>`;

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('page=2')) {
        return { ok: true, text: async () => page2Html };
      }
      if (url.includes('page=3')) {
        return {
          ok: true,
          text: async () =>
            '<ul><li data-js-job><h2><a href="/en/jobs/p3">Should Not Fetch</a></h2></li></ul>',
        };
      }
      return { ok: true, text: async () => page1Html };
    });
    global.fetch = fetchMock;

    const jobs = await source.fetchJobs({ jobTitle: 'Developer' });

    expect(jobs).toHaveLength(25);
    expect(jobs.some((j) => j.title === 'Stale Dev')).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('page=3'))).toBe(false);
  });

  it('splits global background collection across all 10 specializations and internship feeds', async () => {
    const seenQueries = new Set<string>();
    const seenInternFeeds = new Set<string>();
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const rawUrl = String(url);
      const parsed = new URL(rawUrl);
      const q = parsed.searchParams.get('q') || '';
      const page = Number(parsed.searchParams.get('page') || '1');
      if (
        rawUrl.includes('remote-internship-jobs') ||
        rawUrl.includes('software-development-intern-jobs')
      ) {
        seenInternFeeds.add(parsed.pathname);
        return { ok: true, text: async () => '<ul></ul>' };
      }
      seenQueries.add(q);
      if (page > 1) {
        return { ok: true, text: async () => '<ul></ul>' };
      }
      const html = `<ul>${Array.from(
        { length: 9 },
        (_, i) => `
        <li data-js-job>
          <h2><a href="/en/jobs/${encodeURIComponent(q)}-${i}/">${q} Role ${i}</a></h2>
          <span class="date">4 hours ago</span>
        </li>`,
      ).join('')}</ul>`;
      return { ok: true, text: async () => html };
    });

    const jobs = await source.fetchJobs();

    expect(seenQueries.size).toBe(10);
    expect(seenInternFeeds.size).toBe(2);
    expect(jobs).toHaveLength(90);
  });
});

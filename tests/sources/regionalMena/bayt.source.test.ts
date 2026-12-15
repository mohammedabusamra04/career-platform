import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BaytJobSource } from '../../../src/modules/jobs/sources/regionalMena/bayt.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';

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

  it('fetches up to 20 jobs across all 9 tech category URLs (180 unique jobs)', async () => {
    const buildPageHtml = (categorySlug: string, count: number): string =>
      `<ul>${Array.from(
        { length: count },
        (_, i) => `
        <li data-js-job>
          <h2><a href="/en/jobs/${categorySlug}-${i}/">Backend Developer ${categorySlug}-${i}</a></h2>
          <b class="company">Tech ${i}</b>
          <span class="t-mute">Riyadh</span>
          <span class="date">5 hours ago</span>
        </li>`,
      ).join('')}</ul>`;

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const slug = new URL(String(url)).pathname.split('/').filter(Boolean).pop() || 'cat';
      return { ok: true, text: async () => buildPageHtml(slug, 25) };
    });
    global.fetch = fetchMock;

    const jobs = await source.fetchJobs({ jobTitle: 'Backend Developer' });

    expect(jobs).toHaveLength(180);
    expect(fetchMock).toHaveBeenCalledTimes(9);
  });

  it('halts category parsing early when listings older than 48 hours are reached', async () => {
    const pageHtml = `<ul>
      ${Array.from(
        { length: 5 },
        (_, i) => `
        <li data-js-job>
          <h2><a href="/en/jobs/fresh-cat-${i}/">Fresh Dev ${i}</a></h2>
          <span class="date">1 day ago</span>
        </li>`,
      ).join('')}
      <li data-js-job>
        <h2><a href="/en/jobs/stale-cat-1/">Stale Dev</a></h2>
        <span class="date">3 days ago</span>
      </li>
    </ul>`;

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: async () => pageHtml });
    global.fetch = fetchMock;

    const jobs = await source.fetchJobs({ jobTitle: 'Developer' });

    expect(jobs).toHaveLength(5);
    expect(jobs.some((j) => j.title === 'Stale Dev')).toBe(false);
  });

  it('collects across all 9 tech category URLs and 2 internship feeds on background runs', async () => {
    const seenCategories = new Set<string>();
    const seenInternFeeds = new Set<string>();
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const rawUrl = String(url);
      const parsed = new URL(rawUrl);
      if (
        rawUrl.includes('remote-internship-jobs') ||
        rawUrl.includes('software-development-intern-jobs')
      ) {
        seenInternFeeds.add(parsed.pathname);
        return { ok: true, text: async () => '<ul></ul>' };
      }
      const slug = parsed.pathname.split('/').filter(Boolean).pop() || 'cat';
      seenCategories.add(parsed.pathname);
      const html = `<ul>${Array.from(
        { length: 9 },
        (_, i) => `
        <li data-js-job>
          <h2><a href="/en/jobs/${encodeURIComponent(slug)}-${i}/">${slug} Role ${i}</a></h2>
          <span class="date">4 hours ago</span>
        </li>`,
      ).join('')}</ul>`;
      return { ok: true, text: async () => html };
    });

    const jobs = await source.fetchJobs();

    expect(seenCategories.size).toBe(9);
    expect(seenInternFeeds.size).toBe(2);
    expect(jobs).toHaveLength(81);
  });
});

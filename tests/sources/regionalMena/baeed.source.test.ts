import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BaeedJobSource } from '../../../src/modules/jobs/sources/regionalMena/baeed.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';
import { ExperienceLevel, WorkType } from '../../../src/shared/types/job.js';
import { loadSourceFixture } from '../../helpers/fixtureLoader.js';
import logger from '../../../src/shared/utils/logger.js';

describe('BaeedJobSource (TASK-25.2: Arabic Remote Jobs)', () => {
  let source: BaeedJobSource;

  beforeEach(() => {
    source = new BaeedJobSource();
    vi.restoreAllMocks();
  });

  it('should have type BAEED', () => {
    expect(source.type).toBe(JobSourceType.BAEED);
  });

  it('should parse Baeed HTML fixture and extract Arabic remote jobs correctly', async () => {
    const fixtureHtml = loadSourceFixture('baeed.html');

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => fixtureHtml,
    });

    const jobs = await source.fetchJobs({
      jobTitle: 'مطور',
      experienceLevel: ExperienceLevel.SENIOR,
    });

    expect(jobs).toHaveLength(2);

    // Job 1: Complete fields, relative link converted to absolute, 100% remote
    const job1 = jobs[0];
    expect(job1).toMatchObject({
      title: 'مطور ويب متكامل (Full-Stack Developer) Node.js & React',
      company: 'شركة إبتكار للتقنية',
      source: JobSourceType.BAEED,
      applicationUrl: 'https://baaeed.com/jobs/fullstack-engineer-node-react-101',
      url: 'https://baaeed.com/jobs/fullstack-engineer-node-react-101',
      location: 'عن بعد (الوطن العربي)',
      country: undefined,
      remote: true,
      workType: WorkType.REMOTE,
      experienceLevel: ExperienceLevel.UNKNOWN,
    });
    expect(job1.description).toContain('React.js وتصميم واجهات برمجة التطبيقات APIs');
    expect(job1.publicationDate).toBeInstanceOf(Date);

    // Job 2: Absolute link preserved
    const job2 = jobs[1];
    expect(job2.title).toContain('مهندس عمليات برمجية أول');
    expect(job2.company).toBe('سحابة الشرق');
    expect(job2.applicationUrl).toBe('https://baaeed.com/jobs/senior-devops-engineer-102');
    expect(job2.remote).toBe(true);
  });

  it('should support global collection without query parameter', async () => {
    const fixtureHtml = loadSourceFixture('baeed.html');

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => fixtureHtml,
    });

    const jobs = await source.fetchJobs();
    expect(jobs).toHaveLength(2);
    expect(jobs[0].title).toBeTruthy();
  });

  it('should return empty array and log HTTP error + htmlLength on failure or 0-yield HTML', async () => {
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
      statusText: 'Bad Gateway',
      text: async () => '<html>Bad Gateway</html>',
    });
    const jobs = await source.fetchJobs({ jobTitle: 'developer' });
    expect(jobs).toEqual([]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('HTTP 502'));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('htmlLength=24'));

    warnSpy.mockClear();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '<html><table></table></html>',
    });
    const emptyJobs = await source.fetchJobs({ jobTitle: 'developer' });
    expect(emptyJobs).toEqual([]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('htmlLength=28'));
  });

  it('points to /categories/remote-programming-jobs and parses live Baaeed table DOM', async () => {
    const liveTableHtml = `
      <table class="w-100">
        <tr>
          <td class="td-w-100 baaeed-list__item--details">
            <div class="item__details px-0">
              <h3 class="card-title">
                <a href="https://baaeed.com/remote-jobs/acme-senior-backend">مطور باك اند أول</a>
              </h3>
              <ul class="baaeed-list__meta-items">
                <li><a href="https://baaeed.com/companies/acme">شركة أكمي</a></li>
                <li><time itemprop="datePosted" datetime="2 ديسمبر 2026">منذ 6 ساعات</time></li>
              </ul>
            </div>
            <div class="card-collapsed_details card-brief">
              <a href="https://baaeed.com/remote-jobs/acme-senior-backend" class="details-url">
                تطوير خدمات API باستخدام Node.js و PostgreSQL عن بعد.
              </a>
            </div>
          </td>
        </tr>
      </table>
    `;

    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => liveTableHtml,
    });
    global.fetch = fetchSpy;

    const jobs = await source.fetchJobs({ jobTitle: 'Backend' });
    expect(String(fetchSpy.mock.calls[0][0])).toContain(
      'https://baaeed.com/categories/remote-programming-jobs',
    );
    const requestHeaders = fetchSpy.mock.calls[0][1]?.headers as Record<string, string>;
    expect(requestHeaders.Accept).toMatch(/^text\/html/);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: 'مطور باك اند أول',
      company: 'شركة أكمي',
      source: JobSourceType.BAEED,
      applicationUrl: 'https://baaeed.com/remote-jobs/acme-senior-backend',
      remote: true,
      workType: WorkType.REMOTE,
    });
    expect(jobs[0].description).toContain('Node.js');

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify({ collection: [{ id: 1, rendered: liveTableHtml }] }),
    });
    const unwrappedJobs = await source.fetchJobs({ jobTitle: 'Backend' });
    expect(unwrappedJobs).toHaveLength(1);
    expect(unwrappedJobs[0].title).toBe('مطور باك اند أول');
  });

  it('paginates 4 pages (92 jobs), halts at 48h cutoff, and splits across 10 specializations', async () => {
    const makeCards = (prefix: string, count: number, dateText = 'منذ 5 ساعات'): string =>
      Array.from(
        { length: count },
        (_, i) => `
        <div class="job-item">
          <h2><a href="/jobs/${prefix}-${i}">${prefix} Remote Role ${i}</a></h2>
          <div class="company-name">شركة بعيد</div>
          <span class="date">${dateText}</span>
        </div>`,
      ).join('');

    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const match = /[?&]page=(\d+)/.exec(url);
      const page = match ? Number(match[1]) : 1;
      return { ok: true, text: async () => (page <= 4 ? makeCards(`p${page}`, 23) : '') };
    });
    const jobs = await source.fetchJobs({ jobTitle: 'Backend' });
    expect(jobs).toHaveLength(92);

    const earlyStopFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('page=2')) {
        return { ok: true, text: async () => makeCards('old', 2, 'منذ 4 أيام') };
      }
      return { ok: true, text: async () => makeCards('fresh', 5, 'منذ ساعتين') };
    });
    global.fetch = earlyStopFetch;
    const freshJobs = await source.fetchJobs({ jobTitle: 'Backend' });
    expect(freshJobs).toHaveLength(5);
    expect(earlyStopFetch.mock.calls.some(([u]) => String(u).includes('page=3'))).toBe(false);

    const seenQueries = new Set<string>();
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(String(url));
      const q = parsed.searchParams.get('q') || '';
      const page = Number(parsed.searchParams.get('page') || '1');
      seenQueries.add(q);
      if (page > 1) return { ok: true, text: async () => '' };
      return { ok: true, text: async () => makeCards(q, 9) };
    });
    const splitJobs = await source.fetchJobs();
    expect(seenQueries.size).toBe(10);
    expect(splitJobs).toHaveLength(90);
  });
});

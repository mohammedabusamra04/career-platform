import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WuzzufJobSource } from '../../src/modules/jobs/sources/wuzzuf.source.js';
import { JobSourceType } from '../../src/modules/jobs/job.types.js';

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

  it('should return empty array on failure', async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error('Blocked'));
    const jobs = await source.fetchJobs({ jobTitle: 'developer' });
    expect(jobs).toEqual([]);
  });

  it('paginates across 4 pages (88 jobs), stops at 48h cutoff, and splits across 10 specializations', async () => {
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
      const startMatch = /[?&]start=(\d+)/.exec(url);
      const start = startMatch ? Number(startMatch[1]) : 0;
      if (start <= 3) {
        return { ok: true, text: async () => makeCards(`p${start + 1}`, 22) };
      }
      return { ok: true, text: async () => '' };
    });

    const paginatedJobs = await source.fetchJobs({ jobTitle: 'Backend Developer' });
    expect(paginatedJobs).toHaveLength(88);

    const earlyStopFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('start=1')) {
        return { ok: true, text: async () => makeCards('old', 3, '4 days ago') };
      }
      return { ok: true, text: async () => makeCards('fresh', 10, '12 hours ago') };
    });
    global.fetch = earlyStopFetch;
    const freshJobs = await source.fetchJobs({ jobTitle: 'Backend Developer' });
    expect(freshJobs).toHaveLength(10);
    expect(earlyStopFetch.mock.calls.some(([u]) => String(u).includes('start=2'))).toBe(false);

    const seenQueries = new Set<string>();
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(String(url));
      const q = parsed.searchParams.get('q') || '';
      const start = Number(parsed.searchParams.get('start') || '0');
      seenQueries.add(q);
      if (start > 0) return { ok: true, text: async () => '' };
      return { ok: true, text: async () => makeCards(q, 9) };
    });
    const multiStackJobs = await source.fetchJobs();
    expect(seenQueries.size).toBe(10);
    expect(multiStackJobs).toHaveLength(90);
  });
});

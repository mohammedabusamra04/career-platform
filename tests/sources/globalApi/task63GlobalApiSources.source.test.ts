import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HimalayasJobSource } from '../../../src/modules/jobs/sources/globalApi/himalayas.source.js';
import { JobicyJobSource } from '../../../src/modules/jobs/sources/globalApi/jobicy.source.js';
import { RemoteOkJobSource } from '../../../src/modules/jobs/sources/globalApi/remoteOk.source.js';
import {
  RealWorkFromAnywhereJobSource,
  REAL_WORK_FROM_ANYWHERE_FEEDS,
} from '../../../src/modules/jobs/sources/globalApi/realWorkFromAnywhere.source.js';
import { FourDayWeekJobSource } from '../../../src/modules/jobs/sources/globalApi/fourDayWeek.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';
import { ExperienceLevel, RemoteScope } from '../../../src/shared/types/domain.types.js';

describe('TASK-63 Global API & RSS Sources', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('HimalayasJobSource', () => {
    it('fetches worldwide API jobs, enforces locationRestrictions & timezoneRestrictions, and preserves categories/salary', async () => {
      const apiPayload = {
        jobs: [
          {
            title: 'Senior Backend Engineer',
            companyName: 'CloudScale',
            locationRestrictions: [],
            timezoneRestrictions: [],
            categories: ['Backend', 'Node.js'],
            minSalary: 90000,
            maxSalary: 130000,
            currency: 'USD',
            description: '<p>Full distributed backend engineering role with PostgreSQL.</p>',
            pubDate: Math.floor(Date.now() / 1000),
            applicationLink: 'https://himalayas.app/companies/cloudscale/jobs/backend',
            guid: 'https://himalayas.app/companies/cloudscale/jobs/backend',
          },
          {
            title: 'US-Only Backend Engineer',
            companyName: 'LockedCo',
            locationRestrictions: ['United States'],
            timezoneRestrictions: [-5],
            categories: ['Backend'],
            description: '<p>US residents only.</p>',
            guid: 'https://himalayas.app/companies/lockedco/jobs/1',
          },
        ],
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => apiPayload,
      });

      const source = new HimalayasJobSource();
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.HIMALAYAS);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Senior Backend Engineer',
        company: 'CloudScale',
        source: JobSourceType.HIMALAYAS,
        location: 'Remote (Worldwide)',
        remote: true,
        remoteScope: RemoteScope.WORLDWIDE,
        salaryMin: 90000,
        salaryMax: 130000,
        currency: 'USD',
        experienceLevel: ExperienceLevel.UNKNOWN,
      });
      expect(jobs[0].skills).toContain('Backend');
    });

    it('falls back to /jobs/rss when JSON API fails', async () => {
      const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0"><channel><item>
          <title>Fullstack TypeScript Engineer</title>
          <link>https://himalayas.app/jobs/fullstack-ts</link>
          <description><![CDATA[<p>Build worldwide remote SaaS products in TypeScript.</p>]]></description>
          <category>Fullstack</category>
          <pubDate>${new Date().toUTCString()}</pubDate>
        </item></channel></rss>`;

      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (String(url).includes('/jobs/api')) {
          return { ok: false, status: 503, statusText: 'Unavailable' };
        }
        return { ok: true, text: async () => rssXml };
      });

      const source = new HimalayasJobSource();
      const jobs = await source.fetchJobs();

      expect(jobs).toHaveLength(1);
      expect(jobs[0].title).toBe('Fullstack TypeScript Engineer');
      expect(jobs[0].source).toBe(JobSourceType.HIMALAYAS);
    });
  });

  describe('JobicyJobSource', () => {
    it('preserves jobGeo, jobLevel, jobIndustry, and full jobDescription from v2 API', async () => {
      const payload = {
        jobs: [
          {
            id: 42,
            url: 'https://jobicy.com/jobs/42-devops',
            jobTitle: 'DevOps Platform Engineer',
            companyName: 'GlobalOps',
            jobIndustry: ['DevOps & SysAdmin', 'Cloud'],
            jobGeo: 'Anywhere',
            jobLevel: 'Senior',
            jobDescription: '<p>Full Kubernetes, Terraform, and AWS automation role.</p>',
            pubDate: new Date().toISOString(),
          },
        ],
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => payload,
      });

      const source = new JobicyJobSource();
      const jobs = await source.fetchJobs();

      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'DevOps Platform Engineer',
        company: 'GlobalOps',
        source: JobSourceType.JOBICY,
        location: 'Anywhere',
        remoteScope: RemoteScope.WORLDWIDE,
        skills: ['DevOps & SysAdmin', 'Cloud'],
        experienceLevel: ExperienceLevel.UNKNOWN,
      });
      expect(jobs[0].description).toContain('Level: Senior');
      expect(jobs[0].description).toContain('Kubernetes, Terraform');
    });
  });

  describe('RemoteOkJobSource', () => {
    it('skips metadata index 0 and preserves location, tags, salary, and cleaned description', async () => {
      const payload = [
        { legal: 'API Terms of Service metadata item at index 0' },
        {
          id: '1138943',
          slug: 'senior-go-engineer-1138943',
          epoch: Math.floor(Date.now() / 1000),
          company: 'AcmeCloud',
          position: 'Senior Go Backend Engineer',
          tags: ['golang', 'postgresql', 'docker'],
          location: 'Worldwide',
          salary_min: 100000,
          salary_max: 140000,
          description:
            '<p>Distributed systems in Go. Apply at https://boards.greenhouse.io/acme/jobs/1</p>',
          url: 'https://remoteok.com/remote-jobs/senior-go-engineer-1138943',
          apply_url: 'https://remoteok.com/l/1138943',
        },
      ];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => payload,
      });

      const source = new RemoteOkJobSource();
      const jobs = await source.fetchJobs();

      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Senior Go Backend Engineer',
        company: 'AcmeCloud',
        source: JobSourceType.REMOTE_OK,
        url: 'https://remoteok.com/remote-jobs/senior-go-engineer-1138943',
        applicationUrl: 'https://boards.greenhouse.io/acme/jobs/1',
        location: 'Worldwide',
        remoteScope: RemoteScope.WORLDWIDE,
        skills: ['golang', 'postgresql', 'docker'],
        salaryMin: 100000,
        salaryMax: 140000,
      });
    });
  });

  describe('RealWorkFromAnywhereJobSource', () => {
    it('fetches all 6 category RSS feeds, deduplicates by URL, and tags all jobs Anywhere in the World', async () => {
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0"><channel><item>
          <title>Backend Node.js Engineer at RemoteFirst</title>
          <link>https://www.realworkfromanywhere.com/jobs/backend-nodejs-1</link>
          <description><![CDATA[<p>Work from anywhere engineering APIs with TypeScript and Postgres.</p>]]></description>
          <category>Backend</category>
          <pubDate>${new Date().toUTCString()}</pubDate>
        </item></channel></rss>`;

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => xml,
      });
      global.fetch = fetchMock;

      const source = new RealWorkFromAnywhereJobSource();
      const jobs = await source.fetchJobs();

      expect(fetchMock).toHaveBeenCalledTimes(REAL_WORK_FROM_ANYWHERE_FEEDS.length);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Backend Node.js Engineer',
        company: 'RemoteFirst',
        source: JobSourceType.REAL_WORK_FROM_ANYWHERE,
        location: 'Anywhere in the World',
        remote: true,
        remoteScope: RemoteScope.WORLDWIDE,
      });
    });
  });

  describe('FourDayWeekJobSource', () => {
    it('scrapes worldwide-only listings with salary, seniority, and category while dropping locked entries', async () => {
      const html = `
        <html><body>
          <div class="job-card">
            <h2><a href="/remote-job/staff-react-engineer-1">Staff React Engineer</a></h2>
            <span class="company-name">AsyncCo</span>
            <span class="location">Worldwide</span>
            <span class="salary">$120k - $150k</span>
            <span class="seniority">Senior</span>
            <span class="category">Frontend</span>
          </div>
          <div class="job-card">
            <h2><a href="/remote-job/us-locked-2">Platform Engineer</a></h2>
            <span class="company-name">USCorp</span>
            <span class="location">US Only (EST timezone)</span>
            <span class="salary">$140k</span>
          </div>
        </body></html>
      `;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => html,
      });

      const source = new FourDayWeekJobSource();
      const jobs = await source.fetchJobs();

      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Staff React Engineer',
        company: 'AsyncCo',
        source: JobSourceType.FOUR_DAY_WEEK,
        url: 'https://4dayweek.io/remote-job/staff-react-engineer-1',
        location: 'Worldwide (4-Day Week)',
        remote: true,
        remoteScope: RemoteScope.WORLDWIDE,
        salaryMin: 120000,
        salaryMax: 150000,
        currency: 'USD',
      });
      expect(jobs[0].description).toContain('Seniority: Senior');
      expect(jobs[0].description).toContain('Category: Frontend');
    });
  });
});

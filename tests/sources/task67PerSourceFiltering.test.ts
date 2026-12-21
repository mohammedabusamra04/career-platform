import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
} from '../../src/modules/jobs/sources/core/regionalJobSupport.js';
import { YabneeJobSource } from '../../src/modules/jobs/sources/regionalMena/yabnee.source.js';
import { BrightGazaJobSource } from '../../src/modules/jobs/sources/regionalMena/brightGaza.source.js';
import { GGatewayJobSource } from '../../src/modules/jobs/sources/regionalMena/ggateway.source.js';
import { RemotiveJobSource } from '../../src/modules/jobs/sources/globalApi/remotive.source.js';
import { RemoteOkJobSource } from '../../src/modules/jobs/sources/globalApi/remoteOk.source.js';
import { TeamtailorJobSource } from '../../src/modules/jobs/sources/atsBoards/teamtailor.source.js';
import { FourDayWeekJobSource } from '../../src/modules/jobs/sources/globalApi/fourDayWeek.source.js';
import { WorkingNomadsJobSource } from '../../src/modules/jobs/sources/aggregators/workingNomads.source.js';
import { HimalayasJobSource } from '../../src/modules/jobs/sources/globalApi/himalayas.source.js';
import { JobicyJobSource } from '../../src/modules/jobs/sources/globalApi/jobicy.source.js';
import { WorkableJobSource } from '../../src/modules/jobs/sources/atsBoards/workable.source.js';

describe('TASK-67 Per-Source Native Filtering & Closed-Job Guards', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('regionalJobSupport guards', () => {
    it('rejects non-tech roles including Product Manager, Senior Accountant, CEO, and closed markers', () => {
      expect(isAllowedTechCategory(['Senior Accountant'])).toBe(false);
      expect(isAllowedTechCategory(['Product Manager'])).toBe(false);
      expect(isAllowedTechCategory(['Sr. Product Manager'])).toBe(false);
      expect(isAllowedTechCategory(['CEO'])).toBe(false);
      expect(isAllowedTechCategory(['Project Manager'])).toBe(false);
      expect(isAllowedTechCategory(['Business Development'])).toBe(false);
      expect(isAllowedTechCategory(['Operations'])).toBe(false);

      expect(isClosedOrExpiredListing('Senior ML Backend Engineer Closed Nov 12, 2026')).toBe(true);
      expect(isClosedOrExpiredListing('وظيفة مغلقة - مهندس برمجيات')).toBe(true);
      expect(isInvalidScrapedTitle('Senior ML Engineer Closed Nov 12, 2026')).toBe(true);
    });

    it('accepts valid English and Arabic engineering titles', () => {
      expect(isAllowedTechCategory(['Senior Full-Stack Software Engineer'])).toBe(true);
      expect(isAllowedTechCategory(['Backend Developer'])).toBe(true);
      expect(isAllowedTechCategory(['مهندس برمجيات عن بعد'])).toBe(true);
      expect(isAllowedTechCategory(['مطور تطبيقات Flutter'])).toBe(true);
      expect(isAllowedTechCategory(['Solutions Engineer'])).toBe(true);
      expect(isAllowedTechCategory(['Product Designer'])).toBe(true);
      expect(isAllowedTechCategory(['Senior Node.js Backend Engineer'])).toBe(true);
      expect(isAllowedTechCategory(['Senior SecOps Engineer'])).toBe(true);
      expect(isAllowedTechCategory(['Senior Infra Engineer: Observability'])).toBe(true);
      expect(isAllowedTechCategory(['Principal Data Analytics & Insights Architect'])).toBe(true);
      expect(isClosedOrExpiredListing('Senior Backend Engineer - Remote')).toBe(false);
    });

    it('rejects unambiguous non-tech root tokens even when combined with tech keywords', () => {
      const nonTechTitles = [
        'Sales Development Representative',
        'Senior Sales Lead',
        'DevOps Sales Manager',
        'Chief Customer Officer',
        'Chief Revenue Officer',
        'Global Marketing Lead',
        'Senior Accountant',
        'Legal Counsel',
        'HR Business Partner',
      ];

      for (const title of nonTechTitles) {
        expect(isAllowedTechCategory([title]), `Expected "${title}" to be rejected`).toBe(false);
      }
    });
  });

  describe('YabneeJobSource', () => {
    it('drops non-tech and closed roles on JSON-LD path', async () => {
      const today = new Date().toISOString();
      const html = `
        <script type="application/ld+json">
        [
          {
            "@type": "JobPosting",
            "title": "Senior Backend Engineer",
            "url": "https://www.yabnee.dev/jobs/1",
            "datePosted": "${today}",
            "hiringOrganization": { "name": "Salla" }
          },
          {
            "@type": "JobPosting",
            "title": "Senior Accountant",
            "url": "https://www.yabnee.dev/jobs/2",
            "datePosted": "${today}",
            "hiringOrganization": { "name": "Salla" }
          },
          {
            "@type": "JobPosting",
            "title": "Product Manager",
            "url": "https://www.yabnee.dev/jobs/3",
            "datePosted": "${today}",
            "hiringOrganization": { "name": "Salla" }
          },
          {
            "@type": "JobPosting",
            "title": "Senior ML Backend Engineer Closed Nov 12, 2026",
            "url": "https://www.yabnee.dev/jobs/4",
            "datePosted": "${today}",
            "hiringOrganization": { "name": "Salla" }
          }
        ]
        </script>
      `;

      global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => html });
      const source = new YabneeJobSource(['https://www.yabnee.dev/companies/salla']);
      const jobs = await source.fetchJobs();

      expect(jobs).toHaveLength(1);
      expect(jobs[0].title).toBe('Senior Backend Engineer');
    });

    it('drops closed cards and isolates clean headings on HTML fallback', async () => {
      const html = `
        <div class="job-card">
          <a href="/jobs/open-1"><h3>Frontend Engineer</h3><span class="location">Remote (MENA)</span></a>
        </div>
        <div class="job-card">
          <a href="/jobs/closed-1"><h3>Backend Engineer</h3><span>Closed Nov 12, 2026</span></a>
        </div>
      `;

      global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => html });
      const source = new YabneeJobSource(['https://www.yabnee.dev/']);
      const jobs = await source.fetchJobs();

      expect(jobs).toHaveLength(1);
      expect(jobs[0].title).toBe('Frontend Engineer');
    });
  });

  describe('BrightGazaJobSource and GGatewayJobSource JSON-LD guards', () => {
    it('filters non-tech JSON-LD roles in BrightGaza', async () => {
      const today = new Date().toISOString();
      const html = `
        <script type="application/ld+json">
        [
          { "@type": "JobPosting", "title": "React Developer", "url": "/jobs/1", "datePosted": "${today}" },
          { "@type": "JobPosting", "title": "Senior Accountant", "url": "/jobs/2", "datePosted": "${today}" }
        ]
        </script>
      `;
      global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => html });
      const jobs = await new BrightGazaJobSource().fetchJobs();
      expect(jobs.map((j) => j.title)).toEqual(['React Developer']);
    });

    it('filters non-tech JSON-LD roles in GGateway', async () => {
      const today = new Date().toISOString();
      const html = `
        <script type="application/ld+json">
        [
          { "@type": "JobPosting", "title": "مطور باك إند", "url": "/jobs/1", "datePosted": "${today}" },
          { "@type": "JobPosting", "title": "Product Manager", "url": "/jobs/2", "datePosted": "${today}" }
        ]
        </script>
      `;
      global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => html });
      const jobs = await new GGatewayJobSource().fetchJobs();
      expect(jobs.map((j) => j.title)).toEqual(['مطور باك إند']);
    });
  });

  describe('RemotiveJobSource and RemoteOkJobSource', () => {
    it('scopes Remotive request to software-dev category and filters non-tech category', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          jobs: [
            {
              id: 1,
              url: 'https://remotive.com/jobs/1',
              title: 'Backend Engineer',
              company_name: 'Acme',
              category: 'Software Development',
              job_type: 'full_time',
              publication_date: new Date().toISOString(),
              candidate_required_location: 'Worldwide',
              description: 'Node.js role',
            },
            {
              id: 2,
              url: 'https://remotive.com/jobs/2',
              title: 'Sales Representative',
              company_name: 'Acme',
              category: 'Sales',
              job_type: 'full_time',
              publication_date: new Date().toISOString(),
              candidate_required_location: 'Worldwide',
              description: 'Quota role',
            },
          ],
        }),
      });
      global.fetch = fetchMock;

      const jobs = await new RemotiveJobSource().fetchJobs({ jobTitle: 'Engineer' });
      expect(String(fetchMock.mock.calls[0][0])).toContain('category=software-dev');
      expect(jobs).toHaveLength(1);
    });

    it('filters RemoteOK items by native tags and position', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [
          { legal: 'notice' },
          {
            id: 1,
            position: 'Senior Accountant',
            company: 'Ledger',
            tags: ['finance', 'accounting'],
            url: 'https://remoteok.com/1',
          },
          {
            id: 2,
            position: 'TypeScript Engineer',
            company: 'DevCo',
            tags: ['typescript', 'backend'],
            url: 'https://remoteok.com/2',
          },
        ],
      });

      const jobs = await new RemoteOkJobSource().fetchJobs();
      expect(jobs.map((j) => j.title)).toEqual(['TypeScript Engineer']);
    });
  });

  describe('Teamtailor, FourDayWeek, WorkingNomads', () => {
    it('filters Teamtailor HTML cards by department', async () => {
      const html = `
        <li data-job-id="1">
          <a href="/jobs/1"><span>Lead Engineer</span></a>
          <span class="department">Engineering</span>
          <span class="location">Remote</span>
        </li>
        <li data-job-id="2">
          <a href="/jobs/2"><span>Operations Specialist</span></a>
          <span class="department">Operations</span>
          <span class="location">Remote</span>
        </li>
      `;
      global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => html });
      const jobs = await new TeamtailorJobSource(['foothill']).fetchJobs();
      expect(jobs.map((j) => j.title)).toEqual(['Lead Engineer']);
    });

    it('filters FourDayWeek HTML cards by both category and title even when category is missing or hybrid', async () => {
      const html = `
        <div class="job-card">
          <h3><a href="/remote-job/1">Node.js Engineer</a></h3>
          <span class="category">Engineering</span>
        </div>
        <div class="job-card">
          <h3><a href="/remote-job/2">Sr. Product Manager</a></h3>
          <span class="category">Product Management</span>
        </div>
        <div class="job-card">
          <h3><a href="/remote-job/3">DevOps Sales Manager</a></h3>
          <span class="category">Engineering</span>
        </div>
        <div class="job-card">
          <h3><a href="/remote-job/4">Product Manager</a></h3>
          <span class="category">Technology, AI, Products & PMO</span>
        </div>
        <div class="job-card">
          <h3><a href="/remote-job/5">Global Marketing Lead</a></h3>
        </div>
        <div class="job-card">
          <h3><a href="/remote-job/6">Product Designer</a></h3>
          <span class="category">Design</span>
        </div>
        <div class="job-card">
          <h3><a href="/remote-job/7">Solutions Engineer</a></h3>
        </div>
      `;
      global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => html });
      const jobs = await new FourDayWeekJobSource().fetchJobs();
      expect(jobs.map((j) => j.title)).toEqual([
        'Node.js Engineer',
        'Product Designer',
        'Solutions Engineer',
      ]);
    });

    it('rejects non-tech roles on FourDayWeek JSON-LD path including root-token matches', async () => {
      const today = new Date().toISOString();
      const html = `
        <script type="application/ld+json">
        [
          { "@type": "JobPosting", "title": "Senior Node.js Backend Engineer", "url": "/remote-job/1", "datePosted": "${today}" },
          { "@type": "JobPosting", "title": "Sales Development Representative", "url": "/remote-job/2", "datePosted": "${today}" },
          { "@type": "JobPosting", "title": "Chief Customer Officer", "url": "/remote-job/3", "datePosted": "${today}" },
          { "@type": "JobPosting", "title": "DevOps Sales Manager", "url": "/remote-job/4", "datePosted": "${today}" },
          { "@type": "JobPosting", "title": "Legal Counsel", "url": "/remote-job/5", "datePosted": "${today}" },
          { "@type": "JobPosting", "title": "HR Business Partner", "url": "/remote-job/6", "datePosted": "${today}" },
          { "@type": "JobPosting", "title": "Product Designer", "url": "/remote-job/7", "datePosted": "${today}" }
        ]
        </script>
      `;
      global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => html });
      const jobs = await new FourDayWeekJobSource().fetchJobs();
      expect(jobs.map((j) => j.title)).toEqual([
        'Senior Node.js Backend Engineer',
        'Product Designer',
      ]);
    });

    it('filters WorkingNomads JSON-LD roles for non-tech and closed postings', async () => {
      const today = new Date().toISOString();
      const html = `
        <script type="application/ld+json">
        [
          { "@type": "JobPosting", "title": "DevOps Engineer", "url": "/jobs/1", "datePosted": "${today}" },
          { "@type": "JobPosting", "title": "CEO", "url": "/jobs/2", "datePosted": "${today}" }
        ]
        </script>
      `;
      global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => html });
      const jobs = await new WorkingNomadsJobSource().fetchJobs();
      expect(jobs.map((j) => j.title)).toEqual(['DevOps Engineer']);
    });
  });

  describe('Fallback guards in Himalayas, Jobicy, Workable', () => {
    it('filters Himalayas RSS fallback entries by category and title', async () => {
      const rss = `
        <rss><channel>
          <item>
            <title>Backend Engineer</title>
            <link>https://himalayas.app/jobs/1</link>
            <category>Engineering</category>
            <description>Remote role</description>
          </item>
          <item>
            <title>Senior Accountant</title>
            <link>https://himalayas.app/jobs/2</link>
            <category>Accounting</category>
            <description>Remote role</description>
          </item>
        </channel></rss>
      `;
      global.fetch = vi
        .fn()
        .mockResolvedValueOnce({ ok: false })
        .mockResolvedValueOnce({ ok: true, text: async () => rss });

      const jobs = await new HimalayasJobSource().fetchJobs();
      expect(jobs.map((j) => j.title)).toEqual(['Backend Engineer']);
    });

    it('filters Jobicy RSS fallback entries by category and title', async () => {
      const rss = `
        <rss><channel>
          <item>
            <title>Fullstack Engineer</title>
            <link>https://jobicy.com/jobs/1</link>
            <category>Software Engineering</category>
            <description>Remote role</description>
          </item>
          <item>
            <title>Product Manager</title>
            <link>https://jobicy.com/jobs/2</link>
            <category>Product Management</category>
            <description>Remote role</description>
          </item>
        </channel></rss>
      `;
      global.fetch = vi
        .fn()
        .mockResolvedValueOnce({ ok: false })
        .mockResolvedValueOnce({ ok: true, text: async () => rss });

      const jobs = await new JobicyJobSource().fetchJobs();
      expect(jobs.map((j) => j.title)).toEqual(['Fullstack Engineer']);
    });

    it('filters Workable HTML fallback entries by department and closed status', async () => {
      const html = `
        <li data-ui="job">
          <h3><a href="/foodics/j/1">Backend Developer</a></h3>
          <span data-ui="job-department">Engineering</span>
          <span data-ui="job-workplace">Remote</span>
        </li>
        <li data-ui="job">
          <h3><a href="/foodics/j/2">Product Manager</a></h3>
          <span data-ui="job-department">Product Management</span>
          <span data-ui="job-workplace">Remote</span>
        </li>
        <li data-ui="job">
          <h3><a href="/foodics/j/3">Frontend Developer</a></h3>
          <span data-ui="job-department">Engineering</span>
          <span>Closed Nov 12, 2026</span>
        </li>
      `;
      global.fetch = vi
        .fn()
        .mockResolvedValueOnce({ ok: false })
        .mockResolvedValueOnce({ ok: true, text: async () => html });

      const jobs = await new WorkableJobSource(['foodics']).fetchJobs();
      expect(jobs.map((j) => j.title)).toEqual(['Backend Developer']);
    });
  });
});

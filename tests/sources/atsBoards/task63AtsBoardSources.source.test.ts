import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  DEFAULT_WORKABLE_BOARDS,
  WorkableJobSource,
} from '../../../src/modules/jobs/sources/atsBoards/workable.source.js';
import {
  DEFAULT_TEAMTAILOR_BOARDS,
  TeamtailorJobSource,
} from '../../../src/modules/jobs/sources/atsBoards/teamtailor.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';
import { RemoteScope } from '../../../src/shared/types/domain.types.js';
import { WorkType } from '../../../src/shared/types/job.js';

describe('TASK-63 Shared ATS Board Adapters (Workable & Teamtailor)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('WorkableJobSource', () => {
    it('collects configurable boards [lucidya, foodics], preserving workplaceType and Saudi country restrictions', async () => {
      const lucidyaPayload = {
        results: [
          {
            shortcode: 'EBC77D72AE',
            title: '10x Backend Software Engineer - Saudi National',
            remote: false,
            workplace: 'on_site',
            location: { city: 'Riyadh', country: 'Saudi Arabia', countryCode: 'SA' },
            department: ['Engineering'],
            published: new Date().toISOString(),
          },
        ],
      };
      const foodicsPayload = {
        results: [
          {
            shortcode: 'REMOTE99',
            title: 'Senior DevOps Engineer',
            remote: true,
            workplace: 'remote',
            location: { city: '', country: 'Egypt', countryCode: 'EG' },
            department: ['Platform'],
            published: new Date().toISOString(),
          },
        ],
      };

      global.fetch = vi.fn().mockImplementation(async (url: string) => ({
        ok: true,
        json: async () => (String(url).includes('/lucidya/') ? lucidyaPayload : foodicsPayload),
      }));

      const source = new WorkableJobSource(['lucidya', 'foodics']);
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.WORKABLE);
      expect(jobs).toHaveLength(2);
      expect(jobs[0]).toMatchObject({
        title: '10x Backend Software Engineer - Saudi National',
        company: 'Lucidya',
        country: 'SA',
        remoteScope: RemoteScope.COUNTRY,
        workType: WorkType.ON_SITE,
        url: 'https://apply.workable.com/lucidya/j/EBC77D72AE/',
      });
      expect(jobs[1]).toMatchObject({
        title: 'Senior DevOps Engineer',
        company: 'Foodics',
        country: 'EG',
        remote: true,
        workType: WorkType.REMOTE,
      });
    });

    it('falls back to HTML scraping when Workable JSON API fails', async () => {
      const html = `
        <ul>
          <li data-ui="job">
            <h3><a href="/lucidya/j/HTML123/">Frontend React Engineer</a></h3>
            <span data-ui="job-workplace">Hybrid</span>
            <span data-ui="job-location">Riyadh, Saudi Arabia</span>
          </li>
        </ul>
      `;

      global.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          return { ok: false, status: 404, statusText: 'Not Found' };
        }
        return { ok: true, text: async () => html };
      });

      const source = new WorkableJobSource(['lucidya']);
      const jobs = await source.fetchJobs();

      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Frontend React Engineer',
        workType: WorkType.HYBRID,
        country: 'SA',
        url: 'https://apply.workable.com/lucidya/j/HTML123/',
      });
    });
  });

  describe('TeamtailorJobSource', () => {
    it('extracts jobs from Foothill Teamtailor via Schema.org JSON-LD and HTML fallback', async () => {
      const html = `
        <html><head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "JobPosting",
              "title": "Senior QA Automation Engineer",
              "url": "https://foothill.na.teamtailor.com/jobs/5544-qa-automation",
              "hiringOrganization": { "name": "Foothill Technology Solutions" },
              "jobLocation": { "address": { "addressLocality": "Nablus", "addressCountry": "PS" } },
              "jobLocationType": "TELECOMMUTE",
              "datePosted": "${new Date().toISOString()}"
            }
          </script>
        </head><body></body></html>
      `;

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => html,
      });
      global.fetch = fetchMock;

      const source = new TeamtailorJobSource(['foothill']);
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.TEAMTAILOR);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://foothill.na.teamtailor.com/jobs',
        expect.any(Object),
      );
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Senior QA Automation Engineer',
        company: 'Foothill Technology Solutions',
        country: 'PS',
        remote: true,
        url: 'https://foothill.na.teamtailor.com/jobs/5544-qa-automation',
      });
    });
  });

  describe('Expansion boards & hybrid-department filtering', () => {
    it('includes all verified MENA/remote Workable and Teamtailor expansion boards by default', () => {
      expect(DEFAULT_WORKABLE_BOARDS).toEqual(
        expect.arrayContaining([
          'lucidya',
          'foodics',
          'squadio23',
          'mozn-ai',
          'open-252',
          'remotebase',
          'arabicai',
          'workmotion',
          'bask-health-1',
          'mrsool-3',
          'sihamco',
          'mullers-solutions-1',
          'robustagroup',
          '99brightminds',
          'parcelat',
        ]),
      );
      expect(DEFAULT_TEAMTAILOR_BOARDS).toEqual(
        expect.arrayContaining([
          'foothill',
          'virtasant',
          'printfulinc',
          'worksterjobs',
          'propertyfinder',
        ]),
      );
    });

    it('blocks non-tech roles inside hybrid Workable departments while keeping real tech roles', async () => {
      const arabicAiPayload = {
        results: [
          {
            shortcode: 'LEG1',
            title: 'Head of Legal',
            remote: true,
            workplace: 'remote',
            department: ['Technology, AI, Products & PMO'],
            published: new Date().toISOString(),
          },
          {
            shortcode: 'PM1',
            title: 'Senior Product Manager',
            remote: true,
            workplace: 'remote',
            department: ['Technology, AI, Products & PMO'],
            published: new Date().toISOString(),
          },
          {
            shortcode: 'SALE1',
            title: 'Presales Representative, Focal',
            remote: true,
            workplace: 'remote',
            department: ['Commercial'],
            published: new Date().toISOString(),
          },
          {
            shortcode: 'AI1',
            title: 'Senior AI Engineer',
            remote: true,
            workplace: 'remote',
            location: { city: '', country: 'Jordan', countryCode: 'JO' },
            department: ['Technology, AI, Products & PMO'],
            published: new Date().toISOString(),
          },
        ],
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => arabicAiPayload,
      });

      const source = new WorkableJobSource(['arabicai']);
      const jobs = await source.fetchJobs();

      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Senior AI Engineer',
        company: 'Arabicai',
        remote: true,
        workType: WorkType.REMOTE,
      });
    });
  });
});

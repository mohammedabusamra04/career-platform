import { describe, it, expect, vi, beforeEach } from 'vitest';
import { For9aJobSource } from '../../../src/modules/jobs/sources/regionalMena/for9a.source.js';
import { AkhtabootJobSource } from '../../../src/modules/jobs/sources/regionalMena/akhtaboot.source.js';
import { GulfTalentJobSource } from '../../../src/modules/jobs/sources/regionalMena/gulftalent.source.js';
import { JobMatchPalestineJobSource } from '../../../src/modules/jobs/sources/regionalMena/jobmatchPalestine.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';
import { ExperienceLevel } from '../../../src/shared/types/domain.types.js';
import { loadSourceFixture } from '../../helpers/fixtureLoader.js';

describe('TASK-59: Free Arab Remote & Regional Job Sources', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('For9aJobSource', () => {
    it('extracts normalized jobs and remote internships from For9a HTML', async () => {
      const fixture = loadSourceFixture('for9a.html');
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => fixture,
      });

      const source = new For9aJobSource();
      const jobs = await source.fetchJobs({ jobTitle: 'Backend' });

      expect(source.type).toBe(JobSourceType.FOR9A);
      expect(jobs).toHaveLength(3);
      expect(jobs[0]).toMatchObject({
        title: 'Senior Backend Engineer',
        company: 'Jordan Cloud Co',
        source: JobSourceType.FOR9A,
        applicationUrl:
          'https://www.for9a.com/opportunities/jobs/senior-backend-engineer-amman-101',
        location: 'Amman, Jordan',
        experienceLevel: ExperienceLevel.UNKNOWN,
      });
      expect(jobs[1].remote).toBe(true);
      expect(jobs.some((j) => /intern/i.test(j.title))).toBe(true);
    });

    it('supports Schema.org JobPosting JSON-LD extraction on For9a pages', async () => {
      const jsonLdHtml = `
        <html><head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "JobPosting",
              "title": "Cloud DevOps Engineer",
              "url": "https://www.for9a.com/opportunities/jobs/cloud-devops-999",
              "hiringOrganization": { "name": "MENA Cloud" },
              "jobLocation": { "address": { "addressLocality": "Amman", "addressCountry": "JO" } },
              "jobLocationType": "TELECOMMUTE",
              "datePosted": "${new Date().toISOString()}",
              "description": "<p>Kubernetes and Terraform role.</p>"
            }
          </script>
        </head><body></body></html>
      `;
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => jsonLdHtml,
      });

      const source = new For9aJobSource();
      const jobs = await source.fetchJobs({ jobTitle: 'DevOps' });

      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Cloud DevOps Engineer',
        company: 'MENA Cloud',
        remote: true,
        source: JobSourceType.FOR9A,
      });
    });

    it('returns empty array gracefully on network failure', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('Network down'));
      const source = new For9aJobSource();
      const jobs = await source.fetchJobs({ jobTitle: 'Backend' });
      expect(jobs).toEqual([]);
    });
  });

  describe('AkhtabootJobSource', () => {
    it('extracts normalized jobs and trainee/internship listings from Akhtaboot HTML', async () => {
      const fixture = loadSourceFixture('akhtaboot.html');
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => fixture,
      });

      const source = new AkhtabootJobSource();
      const jobs = await source.fetchJobs({ jobTitle: 'Developer' });

      expect(source.type).toBe(JobSourceType.AKHTABOOT);
      expect(jobs).toHaveLength(3);
      expect(jobs[0]).toMatchObject({
        title: 'Senior Fullstack Developer',
        company: 'ZenHR Solutions',
        source: JobSourceType.AKHTABOOT,
        applicationUrl:
          'https://www.akhtaboot.com/en/jordan/jobs/senior-fullstack-developer-167907',
        location: 'Amman, Jordan',
        experienceLevel: ExperienceLevel.UNKNOWN,
      });
      expect(jobs[1].remote).toBe(true);
      expect(jobs.some((j) => /trainee|intern/i.test(j.title))).toBe(true);
    });

    it('returns empty array gracefully on HTTP 403 error', async () => {
      global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 403, text: async () => '' });
      const source = new AkhtabootJobSource();
      const jobs = await source.fetchJobs({ jobTitle: 'Developer' });
      expect(jobs).toEqual([]);
    });
  });

  describe('GulfTalentJobSource', () => {
    it('extracts normalized GCC jobs from GulfTalent HTML without synthetic defaults', async () => {
      const fixture = loadSourceFixture('gulftalent.html');
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => fixture,
      });

      const source = new GulfTalentJobSource();
      const jobs = await source.fetchJobs({ jobTitle: 'Backend' });

      expect(source.type).toBe(JobSourceType.GULF_TALENT);
      expect(jobs).toHaveLength(2);
      expect(jobs[0]).toMatchObject({
        title: 'Platform Backend Engineer',
        company: 'Gulf Digital Bank',
        source: JobSourceType.GULF_TALENT,
        applicationUrl: 'https://www.gulftalent.com/uae/jobs/platform-backend-engineer-401122',
        location: 'Dubai, UAE',
        experienceLevel: ExperienceLevel.UNKNOWN,
      });
      expect(jobs[0].country).not.toBe(jobs[0].location);
      expect(jobs[1].remote).toBe(true);
    });
  });

  describe('JobMatchPalestineJobSource', () => {
    it('extracts normalized Palestinian/regional jobs from HTML listings', async () => {
      const fixture = loadSourceFixture('jobmatchPalestine.html');
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => fixture,
      });

      const source = new JobMatchPalestineJobSource();
      const jobs = await source.fetchJobs({ jobTitle: 'Backend' });

      expect(source.type).toBe(JobSourceType.JOBMATCH_PALESTINE);
      expect(jobs).toHaveLength(2);
      expect(jobs[0]).toMatchObject({
        title: 'Backend Node.js Engineer',
        company: 'Ramallah Tech Systems',
        source: JobSourceType.JOBMATCH_PALESTINE,
        applicationUrl: 'https://jobmatch.ps/jobs/backend-nodejs-engineer-551',
        location: 'Ramallah, Palestine',
        remote: true,
        experienceLevel: ExperienceLevel.UNKNOWN,
      });
      expect(jobs[1].title).toBe('UI/UX Product Designer');
    });

    it('also supports JSON API payload responses from JobMatch Palestine', async () => {
      const jsonPayload = JSON.stringify({
        data: [
          {
            id: 77,
            title: 'Full Stack TypeScript Engineer',
            company_name: 'Gaza Remote Studio',
            location: 'Gaza, Palestine',
            remote: true,
            url: 'https://jobmatch.ps/jobs/fullstack-ts-77',
            published_at: new Date().toISOString(),
            description: 'Build SaaS products remotely.',
          },
        ],
      });

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => jsonPayload,
      });

      const source = new JobMatchPalestineJobSource();
      const jobs = await source.fetchJobs({ jobTitle: 'Full Stack' });

      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Full Stack TypeScript Engineer',
        company: 'Gaza Remote Studio',
        source: JobSourceType.JOBMATCH_PALESTINE,
        remote: true,
      });
    });
  });
});

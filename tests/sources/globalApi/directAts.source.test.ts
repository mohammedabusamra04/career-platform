import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GreenhouseJobSource } from '../../../src/modules/jobs/sources/globalApi/greenhouse.source.js';
import { LeverJobSource } from '../../../src/modules/jobs/sources/globalApi/lever.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';
import { ExperienceLevel, WorkType } from '../../../src/shared/types/domain.types.js';
import { loadSourceJsonFixture } from '../../helpers/fixtureLoader.js';

describe('TASK-59: Direct Free ATS Portals (Greenhouse & Lever)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('GreenhouseJobSource', () => {
    it('fetches public Greenhouse board JSON without paid aggregator keys and excludes internships', async () => {
      const fixture = loadSourceJsonFixture('greenhouse.json');
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => fixture,
      });
      global.fetch = fetchMock;

      const source = new GreenhouseJobSource(['acmecloud']);
      const jobs = await source.fetchJobs({ jobTitle: 'Backend' });

      expect(source.type).toBe(JobSourceType.GREENHOUSE);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://boards-api.greenhouse.io/v1/boards/acmecloud/jobs?content=true',
        expect.any(Object),
      );
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Senior Backend Engineer (MENA Remote)',
        company: 'Acmecloud',
        source: JobSourceType.GREENHOUSE,
        applicationUrl: 'https://boards.greenhouse.io/acmecloud/jobs/900101',
        url: 'https://boards.greenhouse.io/acmecloud/jobs/900101',
        location: 'Remote - MENA / Dubai',
        remote: true,
        experienceLevel: ExperienceLevel.UNKNOWN,
      });
      expect(jobs[0].description).toContain('TypeScript, Node.js, and PostgreSQL');
      expect(jobs[0].description).not.toContain('<p>');
    });

    it('gracefully skips failed or 404 boards and continues collecting remaining boards', async () => {
      const fixture = loadSourceJsonFixture('greenhouse.json');
      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (String(url).includes('missing-board')) {
          return { ok: false, status: 404, statusText: 'Not Found' };
        }
        return { ok: true, json: async () => fixture };
      });

      const source = new GreenhouseJobSource(['missing-board', 'acmecloud']);
      const jobs = await source.fetchJobs();

      expect(jobs).toHaveLength(2);
      expect(jobs[0].company).toBe('Acmecloud');
    });
  });

  describe('LeverJobSource', () => {
    it('fetches public Lever postings JSON without paid aggregator keys and excludes internships', async () => {
      const fixture = loadSourceJsonFixture('lever.json');
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => fixture,
      });
      global.fetch = fetchMock;

      const source = new LeverJobSource(['menatech']);
      const jobs = await source.fetchJobs({ jobTitle: 'Full Stack' });

      expect(source.type).toBe(JobSourceType.LEVER);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.lever.co/v0/postings/menatech?mode=json',
        expect.any(Object),
      );
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Staff Full Stack Engineer',
        company: 'Menatech',
        source: JobSourceType.LEVER,
        applicationUrl: 'https://jobs.lever.co/menatech/lever-1111-aaaa/apply',
        url: 'https://jobs.lever.co/menatech/lever-1111-aaaa',
        location: 'Remote, EMEA / MENA',
        remote: true,
        experienceLevel: ExperienceLevel.UNKNOWN,
      });
      expect(jobs[0].workType).toBe('remote');
      expect(jobs.some((j) => /intern/i.test(j.title))).toBe(false);
    });

    it('returns empty array gracefully on network errors', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('Timeout'));
      const source = new LeverJobSource(['menatech']);
      const jobs = await source.fetchJobs({ jobTitle: 'Engineer' });
      expect(jobs).toEqual([]);
    });
  });
});

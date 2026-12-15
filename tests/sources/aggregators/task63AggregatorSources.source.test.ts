import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WorkingNomadsJobSource } from '../../../src/modules/jobs/sources/aggregators/workingNomads.source.js';
import { DailyRemoteJobSource } from '../../../src/modules/jobs/sources/aggregators/dailyRemote.source.js';
import { JobgetherJobSource } from '../../../src/modules/jobs/sources/aggregators/jobgether.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';
import { RemoteScope } from '../../../src/shared/types/domain.types.js';

describe('TASK-63 Global Aggregator Sources (Strict Geo-Filtering)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('WorkingNomadsJobSource', () => {
    it('fetches Anywhere and Middle East feeds, preserving tags and dropping US-only listings', async () => {
      const anywhereHtml = `
        <div class="jobs-list">
          <div class="job-wrapper">
            <h3><a href="/jobs/101-backend-go">Backend Go Engineer</a></h3>
            <span class="company">NomadScale</span>
            <span class="location">Anywhere</span>
          </div>
          <div class="job-wrapper">
            <h3><a href="/jobs/102-us-only">US Only Java Dev</a></h3>
            <span class="company">LocalUS</span>
            <span class="location">USA Only</span>
          </div>
        </div>
      `;
      const menaHtml = `
        <div class="jobs-list">
          <div class="job-wrapper">
            <h3><a href="/jobs/201-devops-emea">Cloud DevOps Engineer</a></h3>
            <span class="company">EmeaTech</span>
            <span class="location">EMEA / Middle East</span>
          </div>
        </div>
      `;

      global.fetch = vi.fn().mockImplementation(async (url: string) => ({
        ok: true,
        text: async () => (String(url).includes('middle-east') ? menaHtml : anywhereHtml),
      }));

      const source = new WorkingNomadsJobSource();
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.WORKING_NOMADS);
      expect(jobs).toHaveLength(2);
      expect(jobs[0]).toMatchObject({
        title: 'Backend Go Engineer',
        location: 'Anywhere',
        remoteScope: RemoteScope.WORLDWIDE,
      });
      expect(jobs[1]).toMatchObject({
        title: 'Cloud DevOps Engineer',
        location: 'EMEA / Middle East',
        remoteScope: RemoteScope.REGION,
      });
    });
  });

  describe('DailyRemoteJobSource', () => {
    it('keeps only Worldwide and Palestine listings and excludes US-locked roles', async () => {
      const html = `
        <article class="card">
          <h2><a href="/remote-job/backend-worldwide-1">Backend TypeScript Engineer</a></h2>
          <span class="company-name">GlobalDevs</span>
          <span class="location">Worldwide</span>
        </article>
        <article class="card">
          <h2><a href="/remote-job/frontend-ps-2">Frontend React Engineer</a></h2>
          <span class="company-name">PalestineRemote</span>
          <span class="location">Palestine</span>
        </article>
        <article class="card">
          <h2><a href="/remote-job/us-locked-3">Senior Python Engineer</a></h2>
          <span class="company-name">StatesCo</span>
          <span class="location">United States</span>
        </article>
      `;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => html,
      });

      const source = new DailyRemoteJobSource();
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.DAILY_REMOTE);
      expect(jobs).toHaveLength(2);
      expect(jobs.map((j) => j.title)).toEqual([
        'Backend TypeScript Engineer',
        'Frontend React Engineer',
      ]);
      expect(jobs[0].remoteScope).toBe(RemoteScope.WORLDWIDE);
      expect(jobs[1].country).toBe('PS');
    });
  });

  describe('JobgetherJobSource', () => {
    it('keeps Remote — Anywhere and Remote — EMEA roles while excluding country-locked listings', async () => {
      const html = `
        <div class="offer-card">
          <h3><a href="/offer/11-fullstack">Senior Fullstack Engineer</a></h3>
          <span class="company-name">OpenTeam</span>
          <span class="location">Remote — Anywhere</span>
        </div>
        <div class="offer-card">
          <h3><a href="/offer/12-data">Data Engineer</a></h3>
          <span class="company-name">EmeaData</span>
          <span class="location">Remote — EMEA</span>
        </div>
        <div class="offer-card">
          <h3><a href="/offer/13-france">Embedded Engineer</a></h3>
          <span class="company-name">ParisLab</span>
          <span class="location">Remote — France</span>
        </div>
      `;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => html,
      });

      const source = new JobgetherJobSource();
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.JOBGETHER);
      expect(jobs).toHaveLength(2);
      expect(jobs[0].remoteScope).toBe(RemoteScope.WORLDWIDE);
      expect(jobs[1].remoteScope).toBe(RemoteScope.REGION);
    });
  });
});

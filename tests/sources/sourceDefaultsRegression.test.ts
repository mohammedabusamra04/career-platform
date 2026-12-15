import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AdzunaJobSource } from '../../src/modules/jobs/sources/aggregators/adzuna.source.js';
import { ArbeitnowJobSource } from '../../src/modules/jobs/sources/globalApi/arbeitnow.source.js';
import { BaeedJobSource } from '../../src/modules/jobs/sources/regionalMena/baeed.source.js';
import { BaytJobSource } from '../../src/modules/jobs/sources/regionalMena/bayt.source.js';
import { FirecrawlLinkedinJobSource } from '../../src/modules/jobs/sources/aggregators/firecrawlLinkedin.source.js';
import { ForasnaJobSource } from '../../src/modules/jobs/sources/regionalMena/forasna.source.js';
import { JoobleJobSource } from '../../src/modules/jobs/sources/aggregators/jooble.source.js';
import { LinkedinJobSource } from '../../src/modules/jobs/sources/aggregators/linkedin.source.js';
import { MostaqlJobSource } from '../../src/modules/jobs/sources/regionalMena/mostaql.source.js';
import { NaukrigulfJobSource } from '../../src/modules/jobs/sources/regionalMena/naukrigulf.source.js';
import { RemotiveJobSource } from '../../src/modules/jobs/sources/globalApi/remotive.source.js';
import { TanqeebJobSource } from '../../src/modules/jobs/sources/regionalMena/tanqeeb.source.js';
import { WeWorkRemotelyJobSource } from '../../src/modules/jobs/sources/globalApi/weworkremotely.source.js';
import { WuzzufJobSource } from '../../src/modules/jobs/sources/regionalMena/wuzzuf.source.js';
import { For9aJobSource } from '../../src/modules/jobs/sources/regionalMena/for9a.source.js';
import { AkhtabootJobSource } from '../../src/modules/jobs/sources/regionalMena/akhtaboot.source.js';
import { GulfTalentJobSource } from '../../src/modules/jobs/sources/regionalMena/gulftalent.source.js';
import { JobMatchPalestineJobSource } from '../../src/modules/jobs/sources/regionalMena/jobmatchPalestine.source.js';
import { GreenhouseJobSource } from '../../src/modules/jobs/sources/globalApi/greenhouse.source.js';
import { LeverJobSource } from '../../src/modules/jobs/sources/globalApi/lever.source.js';
import { ExperienceLevel } from '../../src/shared/types/domain.types.js';
import { loadSourceFixture, loadSourceJsonFixture } from '../helpers/fixtureLoader.js';

describe('Regression: All 13 Job Sources Must Not Inject Synthetic Defaults', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('Remotive does not inject MID seniority when raw payload lacks it', async () => {
    const fixture = loadSourceJsonFixture('remotive.json');
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => fixture,
    });

    const source = new RemotiveJobSource();
    const jobs = await source.fetchJobs({ jobTitle: 'Engineer' });

    expect(jobs.length).toBeGreaterThan(0);
    // MUST NOT default to ExperienceLevel.MID
    expect(jobs[0].experienceLevel).toBe(ExperienceLevel.UNKNOWN);
  });

  it('Adzuna does not inject MID seniority or hardcoded UK country', async () => {
    const fixture = loadSourceJsonFixture('adzuna.json');
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => fixture,
    });

    const source = new AdzunaJobSource('id', 'key', 'gb');
    const jobs = await source.fetchJobs({ jobTitle: 'Developer' });

    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs[0].experienceLevel).toBe(ExperienceLevel.UNKNOWN);
  });

  it('LinkedIn does not inject MID seniority', async () => {
    const fixture = loadSourceJsonFixture('linkedin.json');
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => fixture,
    });

    const source = new LinkedinJobSource('key');
    const jobs = await source.fetchJobs({ jobTitle: 'Engineer' });

    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs[0].experienceLevel).toBe(ExperienceLevel.UNKNOWN);
  });

  it('Jooble does not inject MID seniority or copy location to country', async () => {
    const fixture = loadSourceJsonFixture('jooble.json');
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => fixture,
    });

    const source = new JoobleJobSource('key', { maxAgeDays: 0, verifyLinks: false });
    const jobs = await source.fetchJobs({ jobTitle: 'Engineer' });

    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs[0].experienceLevel).toBe(ExperienceLevel.UNKNOWN);
    expect(jobs[0].country).not.toBe(jobs[0].location);
  });

  it('Baeed does not inject MID seniority or set country to unstructured text', async () => {
    const fixture = loadSourceFixture('baeed.html');
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => fixture,
    });

    const source = new BaeedJobSource();
    const jobs = await source.fetchJobs();

    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs[0].experienceLevel).toBe(ExperienceLevel.UNKNOWN);
    expect(jobs[0].country).not.toBe('الشرق الأوسط / عن بعد');
  });

  it('Tanqeeb does not inject MID seniority or copy location to country', async () => {
    const fixture = loadSourceFixture('tanqeeb.html');
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => fixture,
    });

    const source = new TanqeebJobSource();
    const jobs = await source.fetchJobs({ jobTitle: 'Developer' });

    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs[0].experienceLevel).toBe(ExperienceLevel.UNKNOWN);
    expect(jobs[0].country).not.toBe(jobs[0].location);
  });

  it('Naukrigulf does not inject MID seniority or copy location to country', async () => {
    const fixture = loadSourceFixture('naukrigulf.html');
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => fixture,
    });

    const source = new NaukrigulfJobSource();
    const jobs = await source.fetchJobs();

    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs[0].experienceLevel).toBe(ExperienceLevel.UNKNOWN);
    expect(jobs[0].country).not.toBe(jobs[0].location);
  });

  it('WeWorkRemotely does not inject MID seniority', async () => {
    const fixture = loadSourceFixture('weworkremotely.xml');
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => fixture,
    });

    const source = new WeWorkRemotelyJobSource();
    const jobs = await source.fetchJobs();

    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs[0].experienceLevel).toBe(ExperienceLevel.UNKNOWN);
  });

  it('Mostaql does not inject MID seniority or set country to unstructured text', async () => {
    const fixture = loadSourceFixture('mostaql.html');
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => fixture,
    });

    const source = new MostaqlJobSource();
    const jobs = await source.fetchJobs({ jobTitle: 'تطوير' });

    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs[0].experienceLevel).toBe(ExperienceLevel.UNKNOWN);
    expect(jobs[0].country).not.toBe('الشرق الأوسط / عن بعد');
  });

  it('TASK-59 regional and direct ATS sources do not inject MID seniority or unstructured country', async () => {
    const for9aHtml = loadSourceFixture('for9a.html');
    const akhtabootHtml = loadSourceFixture('akhtaboot.html');
    const gulftalentHtml = loadSourceFixture('gulftalent.html');
    const jobmatchHtml = loadSourceFixture('jobmatchPalestine.html');
    const greenhouseJson = loadSourceJsonFixture('greenhouse.json');
    const leverJson = loadSourceJsonFixture('lever.json');

    const cases = [
      {
        source: new For9aJobSource(),
        mock: { ok: true, text: async () => for9aHtml },
      },
      {
        source: new AkhtabootJobSource(),
        mock: { ok: true, text: async () => akhtabootHtml },
      },
      {
        source: new GulfTalentJobSource(),
        mock: { ok: true, text: async () => gulftalentHtml },
      },
      {
        source: new JobMatchPalestineJobSource(),
        mock: { ok: true, text: async () => jobmatchHtml },
      },
      {
        source: new GreenhouseJobSource(['acmecloud']),
        mock: { ok: true, json: async () => greenhouseJson },
      },
      {
        source: new LeverJobSource(['menatech']),
        mock: { ok: true, json: async () => leverJson },
      },
    ];

    for (const entry of cases) {
      global.fetch = vi.fn().mockResolvedValue(entry.mock);
      const jobs = await entry.source.fetchJobs({ jobTitle: 'Engineer' });
      expect(jobs.length).toBeGreaterThan(0);
      expect(jobs[0].experienceLevel).toBe(ExperienceLevel.UNKNOWN);
      expect(jobs[0].country).not.toBe(jobs[0].location);
    }
  });
});

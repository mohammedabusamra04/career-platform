import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BaytJobSource } from '../../src/modules/jobs/sources/regionalMena/bayt.source.js';
import { WuzzufJobSource } from '../../src/modules/jobs/sources/regionalMena/wuzzuf.source.js';
import { ForasnaJobSource } from '../../src/modules/jobs/sources/regionalMena/forasna.source.js';
import { For9aJobSource } from '../../src/modules/jobs/sources/regionalMena/for9a.source.js';
import { GreenhouseJobSource } from '../../src/modules/jobs/sources/globalApi/greenhouse.source.js';
import { LeverJobSource } from '../../src/modules/jobs/sources/globalApi/lever.source.js';
import {
  AshbyJobSource,
  DEFAULT_ASHBY_BOARDS,
} from '../../src/modules/jobs/sources/globalApi/ashby.source.js';
import { JobSourceType } from '../../src/modules/jobs/job.types.js';
import { ExperienceLevel } from '../../src/shared/types/job.js';
import { JobCollectionService } from '../../src/modules/jobs/job.collection.service.js';
import { JobSourceCoordinator } from '../../src/modules/jobs/sources/core/jobSourceCoordinator.js';
import { loadSourceFixture, loadSourceJsonFixture } from '../helpers/fixtureLoader.js';

describe('TASK-61 (RED/GREEN): Free Arab & Global Internship Ingestion (Zero-Paywall)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('BaytJobSource fetches dedicated internship feeds and excludes paywalled links', async () => {
    const baytInternHtml = `
      <ul>
        <li data-js-job>
          <h2><a href="/en/jobs/remote-software-intern-991/">Remote Software Engineering Intern</a></h2>
          <b class="t-nowrap">MENA Cloud</b>
          <span class="t-mute">Remote - Arab World</span>
          <span class="date">3 hours ago</span>
        </li>
        <li data-js-job>
          <h2><a href="https://lensa.com/jobs/paywalled-intern-992">Paywalled Intern</a></h2>
          <b class="t-nowrap">Lensa Middleman</b>
          <span class="t-mute">Remote</span>
          <span class="date">3 hours ago</span>
        </li>
      </ul>
    `;

    const fetchedUrls: string[] = [];
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const str = String(url);
      fetchedUrls.push(str);
      if (str.includes('page=2')) {
        return { ok: true, text: async () => '<ul></ul>' };
      }
      return { ok: true, text: async () => baytInternHtml };
    });

    const source = new BaytJobSource();
    const jobs = await source.fetchJobs({
      jobTitle: '',
      experienceLevel: ExperienceLevel.INTERN,
    });

    expect(fetchedUrls.some((u) => u.includes('remote-internship-jobs'))).toBe(true);
    expect(fetchedUrls.some((u) => u.includes('software-development-intern-jobs'))).toBe(true);
    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs.some((j) => j.title === 'Remote Software Engineering Intern')).toBe(true);
    expect(jobs.some((j) => j.url.includes('lensa.com'))).toBe(false);
  });

  it('WuzzufJobSource and ForasnaJobSource target Student/Internship feeds when INTERN is queried', async () => {
    const wuzzufUrls: string[] = [];
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      wuzzufUrls.push(String(url));
      return {
        ok: true,
        text: async () => `
          <div class="css-1gatmva">
            <h2><a href="/jobs/p/intern-backend-1">Backend Engineering Intern</a></h2>
            <a class="css-ipsyv7">Cairo Labs</a>
            <span class="css-5wys0k">Cairo, Egypt</span>
          </div>
        `,
      };
    });

    const wuzzuf = new WuzzufJobSource();
    const wuzzufJobs = await wuzzuf.fetchJobs({
      jobTitle: '',
      experienceLevel: ExperienceLevel.INTERN,
    });
    expect(wuzzufUrls.some((u) => /student|internship/i.test(u))).toBe(true);
    expect(wuzzufJobs.some((j) => j.title === 'Backend Engineering Intern')).toBe(true);

    const forasnaUrls: string[] = [];
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      forasnaUrls.push(String(url));
      return {
        ok: true,
        text: async () => `
          <div class="job-card">
            <h2><a href="/jobs/intern-frontend-2">Frontend Intern</a></h2>
            <span class="company">Giza Tech</span>
            <span class="location">Giza, Egypt</span>
          </div>
        `,
      };
    });

    const forasna = new ForasnaJobSource();
    const forasnaJobs = await forasna.fetchJobs({
      jobTitle: '',
      experienceLevel: ExperienceLevel.INTERN,
    });
    expect(forasnaUrls.some((u) => /intern|تدريب/i.test(decodeURIComponent(u)))).toBe(true);
    expect(forasnaJobs.some((j) => j.title === 'Frontend Intern')).toBe(true);
  });

  it('For9aJobSource, GreenhouseJobSource, and LeverJobSource now ingest internships instead of dropping them', async () => {
    const for9aFixture = loadSourceFixture('for9a.html');
    const ghFixture = loadSourceJsonFixture('greenhouse.json');
    const leverFixture = loadSourceJsonFixture('lever.json');

    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => for9aFixture });
    const for9aJobs = await new For9aJobSource().fetchJobs({
      jobTitle: 'Software',
      experienceLevel: ExperienceLevel.INTERN,
    });
    expect(for9aJobs.some((j) => /internship/i.test(j.title))).toBe(true);

    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ghFixture });
    const ghJobs = await new GreenhouseJobSource(['acmecloud']).fetchJobs({
      jobTitle: 'Software',
    });
    expect(ghJobs.some((j) => /intern/i.test(j.title))).toBe(true);

    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => leverFixture });
    const leverJobs = await new LeverJobSource(['menatech']).fetchJobs({ jobTitle: 'Backend' });
    expect(leverJobs.some((j) => /intern/i.test(j.title))).toBe(true);
  });

  it('AshbyJobSource fetches free public Ashby ATS board JSON including remote internships', async () => {
    const ashbyPayload = {
      jobs: [
        {
          id: 'ashby-1',
          title: 'Backend Software Engineer Intern (Remote)',
          location: 'Remote - Worldwide',
          isRemote: true,
          employmentType: 'Intern',
          jobUrl: 'https://jobs.ashbyhq.com/linear/ashby-1',
          applyUrl: 'https://jobs.ashbyhq.com/linear/ashby-1/application',
          publishedAt: new Date().toISOString(),
          descriptionPlain: 'TypeScript and Node.js summer internship.',
        },
      ],
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ashbyPayload,
    });
    global.fetch = fetchMock;

    const ashby = new AshbyJobSource(['linear']);
    const jobs = await ashby.fetchJobs({ jobTitle: 'Backend' });

    expect(ashby.type).toBe(JobSourceType.ASHBY);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.ashbyhq.com/posting-api/job-board/linear',
      expect.any(Object),
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: 'Backend Software Engineer Intern (Remote)',
      company: 'Linear',
      source: JobSourceType.ASHBY,
      remote: true,
      url: 'https://jobs.ashbyhq.com/linear/ashby-1',
      applicationUrl: 'https://jobs.ashbyhq.com/linear/ashby-1/application',
    });
  });

  it('DEFAULT_ASHBY_BOARDS includes Batch 1 slugs and single-encodes spaces once', async () => {
    expect(DEFAULT_ASHBY_BOARDS).toEqual(
      expect.arrayContaining([
        'linear',
        'vercel',
        'supabase',
        'posthog',
        'resend',
        'qdrant.tech',
        'scale army careers',
      ]),
    );

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ jobs: [] }),
    });
    global.fetch = fetchMock;

    await new AshbyJobSource(['scale army careers']).fetchJobs();
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.ashbyhq.com/posting-api/job-board/scale%20army%20careers',
      expect.any(Object),
    );
  });

  it('JobCollectionService.ingestJobs unwraps Google Alerts links and drops paywalled internship URLs', async () => {
    const coordinator = new JobSourceCoordinator([]);
    const persisted: Array<{ url: string; source: string }> = [];
    const repoStub = {
      upsertJobWithResult: vi.fn(async (input) => {
        persisted.push({ url: input.url, source: input.source });
        return { job: { id: `job-${persisted.length}`, ...input }, isNew: true };
      }),
    } as any;

    const service = new JobCollectionService(coordinator, repoStub);
    const result = await service.ingestJobs([
      {
        title: 'Backend Engineering Intern (Remote)',
        company: 'Acme Cloud',
        location: 'Remote',
        url: 'https://www.google.com/url?rct=j&sa=t&url=https://boards.greenhouse.io/acme/jobs/123&ct=ga',
        description: 'Remote backend Node.js internship.',
        source: 'google_alerts',
      },
      {
        title: 'Frontend Intern (Remote)',
        company: 'Paywall Co',
        location: 'Remote',
        url: 'https://www.google.com/url?url=https://jobright.ai/jobs/intern-999',
        description: 'React internship.',
        source: 'google_alerts',
      },
    ]);

    expect(result.inserted).toBe(1);
    expect(persisted).toEqual([
      {
        url: 'https://boards.greenhouse.io/acme/jobs/123',
        source: JobSourceType.GOOGLE_ALERTS,
      },
    ]);
  });
});

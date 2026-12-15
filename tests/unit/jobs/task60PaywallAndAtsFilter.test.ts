import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isPaywalledOrMiddlemanUrl,
  extractDirectAtsUrl,
} from '../../../src/modules/jobs/sanitization/urlSanitizer.js';
import { verifyJobLinkLiveness } from '../../../src/modules/jobs/job.linkVerifier.js';
import { validateJob } from '../../../src/modules/jobs/job.validator.js';
import { RemotiveJobSource } from '../../../src/modules/jobs/sources/globalApi/remotive.source.js';
import { WeWorkRemotelyJobSource } from '../../../src/modules/jobs/sources/globalApi/weworkremotely.source.js';
import { ArbeitnowJobSource } from '../../../src/modules/jobs/sources/globalApi/arbeitnow.source.js';
import { AdzunaJobSource } from '../../../src/modules/jobs/sources/aggregators/adzuna.source.js';
import { JobSourceType, type Job } from '../../../src/modules/jobs/job.types.js';
import { ExperienceLevel, WorkType } from '../../../src/shared/types/job.js';

describe('TASK-60 Pillar 2: Zero-Paywall Filtering & Direct ATS Link Extraction', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('detects all paywalled and forced-signup middleman URLs', () => {
    const blocked = [
      'https://lensa.com/job/backend-engineer-123',
      'https://www.jobright.ai/jobs/info/abc',
      'https://www.flexjobs.com/publicjobs/senior-dev',
      'https://jobleads.com/registration/job/55',
      'https://www.bebee.com/job/xyz',
      'https://www.ziprecruiter.com/c/company/Job/role',
      'https://remotive.com/accelerator/remote-jobs/123',
    ];

    for (const url of blocked) {
      expect(isPaywalledOrMiddlemanUrl(url)).toBe(true);
    }

    expect(isPaywalledOrMiddlemanUrl('https://boards.greenhouse.io/acme/jobs/123')).toBe(false);
    expect(isPaywalledOrMiddlemanUrl('https://jobs.lever.co/acme/abc-123')).toBe(false);
    expect(isPaywalledOrMiddlemanUrl('https://remotive.com/remote-jobs/dev/node-123')).toBe(false);
  });

  it('rejects paywalled URLs in verifyJobLinkLiveness without probing and rejects redirects to paywalls', async () => {
    const fetchSpy = vi.fn();
    global.fetch = fetchSpy;

    const directBlocked = await verifyJobLinkLiveness('https://www.flexjobs.com/jobs/123');
    expect(directBlocked.isAlive).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    global.fetch = vi.fn().mockResolvedValue({
      status: 200,
      url: 'https://remotive.com/accelerator/subscribe',
      text: async () => '<html><body>Join Remotive Accelerator</body></html>',
    });

    const redirectedBlocked = await verifyJobLinkLiveness('https://example.com/apply/1');
    expect(redirectedBlocked.isAlive).toBe(false);
  });

  it('rejects paywalled URLs in validateJob', () => {
    const baseJob: Job = {
      title: 'Backend Engineer',
      company: 'Acme',
      source: JobSourceType.JOOBLE,
      url: 'https://www.lensa.com/job/123',
      applicationUrl: 'https://www.lensa.com/job/123',
      skills: [],
      publicationDate: new Date(),
      scrapedAt: new Date(),
      workType: WorkType.REMOTE,
      experienceLevel: ExperienceLevel.MID,
    };

    expect(validateJob(baseJob)).toBe(false);
  });

  it('extracts direct ATS links (Greenhouse, Lever, Ashby, Workable, Personio) from HTML/text', () => {
    expect(
      extractDirectAtsUrl(
        '<p>Apply directly at <a href="https://boards.greenhouse.io/acme/jobs/999?utm_source=wwr">Greenhouse</a></p>',
      ),
    ).toBe('https://boards.greenhouse.io/acme/jobs/999');

    expect(extractDirectAtsUrl('Apply: https://jobs.ashbyhq.com/linear/1234-5678')).toBe(
      'https://jobs.ashbyhq.com/linear/1234-5678',
    );

    expect(extractDirectAtsUrl('Link: https://acme.jobs.personio.de/job/12345')).toBe(
      'https://acme.jobs.personio.de/job/12345',
    );
  });

  it('prefers direct ATS links and extracts structured location in RemotiveJobSource', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        jobs: [
          {
            id: 1,
            url: 'https://remotive.com/remote-jobs/dev/backend-1',
            title: 'Backend Engineer',
            company_name: 'Acme',
            publication_date: new Date().toISOString(),
            candidate_required_location: 'USA Only',
            description: '<p>Apply here: <a href="https://jobs.lever.co/acme/uuid-1">Lever</a></p>',
          },
          {
            id: 2,
            url: 'https://remotive.com/accelerator/backend-2',
            title: 'Paywalled Role',
            company_name: 'PaywallCo',
            publication_date: new Date().toISOString(),
            candidate_required_location: 'Worldwide',
            description: '<p>Upgrade to apply</p>',
          },
        ],
      }),
    });

    const source = new RemotiveJobSource();
    const jobs = await source.fetchJobs({ jobTitle: 'Backend' });

    expect(jobs).toHaveLength(1);
    expect(jobs[0].applicationUrl).toBe('https://jobs.lever.co/acme/uuid-1');
    expect(jobs[0].country).toBe('US');
  });

  it('prefers direct ATS links and parses <region>/<country> in WeWorkRemotelyJobSource', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item>
          <title><![CDATA[Linear: Staff Backend Engineer]]></title>
          <link>https://weworkremotely.com/remote-jobs/linear-backend</link>
          <region>Anywhere in the World</region>
          <pubDate>${new Date().toUTCString()}</pubDate>
          <description><![CDATA[<p>Apply at <a href="https://jobs.ashbyhq.com/linear/role-1">Ashby</a></p>]]></description>
        </item>
      </channel></rss>`;

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => xml,
    });

    const source = new WeWorkRemotelyJobSource();
    const jobs = await source.fetchJobs({ jobTitle: 'Backend' });

    expect(jobs).toHaveLength(1);
    expect(jobs[0].applicationUrl).toBe('https://jobs.ashbyhq.com/linear/role-1');
    expect(jobs[0].remoteScope).toBe('WORLDWIDE');
  });

  it('prefers direct ATS links and normalizes country in ArbeitnowJobSource and AdzunaJobSource', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            title: 'TypeScript Engineer',
            company_name: 'BerlinCo',
            url: 'https://www.arbeitnow.com/view/ts-eng',
            remote: true,
            location: 'Berlin, Germany',
            description: '<p>Apply on https://berlinco.jobs.personio.de/job/42</p>',
            created_at: Math.floor(Date.now() / 1000),
          },
        ],
      }),
    });

    const arbeitnow = new ArbeitnowJobSource();
    const arbeitJobs = await arbeitnow.fetchJobs({ jobTitle: 'TypeScript' });
    expect(arbeitJobs).toHaveLength(1);
    expect(arbeitJobs[0].applicationUrl).toBe('https://berlinco.jobs.personio.de/job/42');
    expect(arbeitJobs[0].country).toBe('DE');

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          {
            title: 'Backend Engineer',
            company: { display_name: 'LondonTech' },
            location: { display_name: 'London, UK' },
            redirect_url: 'https://www.adzuna.co.uk/land/ad/1',
            created: new Date().toISOString(),
            description: 'Build APIs in London.',
          },
        ],
      }),
    });

    const adzuna = new AdzunaJobSource('id', 'key', 'gb');
    const adzunaJobs = await adzuna.fetchJobs({ jobTitle: 'Backend' });
    expect(adzunaJobs).toHaveLength(1);
    expect(adzunaJobs[0].country).toBe('GB');
  });
});

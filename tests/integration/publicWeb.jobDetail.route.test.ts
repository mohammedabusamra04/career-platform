import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import {
  ExperienceLevel,
  JobAnalysisStatus,
  JobStatus,
  RemoteScope,
  Specialization,
  WorkType,
} from '../../src/shared/types/domain.types.js';
import type { JobEntity } from '../../src/modules/jobs/repositories/job.repository.interface.js';
import { PublicJobsService } from '../../src/modules/publicWeb/publicJobs.service.js';
import { PublicHtmlRenderer } from '../../src/modules/publicWeb/publicHtml.renderer.js';
import { createPublicPagesRouter } from '../../src/modules/publicWeb/publicPages.route.js';

const BASE_TEMPLATE = `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <title>DeployMe — كل فرص التقنية، بمكان واحد</title>
    <meta name="description" content="وصف افتراضي" />
    <link rel="canonical" href="https://career-platform-6p7y.onrender.com/" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="DeployMe — كل فرص التقنية، بمكان واحد" />
    <meta property="og:description" content="وصف افتراضي" />
    <meta property="og:url" content="https://career-platform-6p7y.onrender.com/" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="DeployMe — كل فرص التقنية، بمكان واحد" />
    <meta name="twitter:description" content="وصف افتراضي" />
  </head>
  <body><div id="root"></div></body>
</html>`;

function makeJob(overrides: Partial<JobEntity> = {}): JobEntity {
  const now = new Date('2027-01-01T12:00:00.000Z');
  return {
    id: '41e24acb-9b2f-4c8d-8e1a-1234567890ab',
    deduplicationKey: 'dedup-1',
    semanticKey: 'sem-1',
    title: 'Senior Backend Engineer',
    company: 'Acme Cloud',
    source: 'remotive',
    url: 'https://example.com/jobs/1',
    applicationUrl: 'https://example.com/apply/1',
    location: 'Worldwide',
    country: null,
    remoteScope: RemoteScope.WORLDWIDE,
    primarySpecialization: Specialization.BACKEND,
    secondarySpecialization: null,
    experienceLevel: ExperienceLevel.SENIOR,
    workType: WorkType.FULL_TIME,
    description: 'Build distributed Node.js services.',
    skills: ['Node.js', 'TypeScript'],
    salaryMin: null,
    salaryMax: null,
    currency: null,
    publishedAt: now,
    scrapedAt: now,
    lastSeenAt: new Date('2027-01-01T18:30:00.000Z'),
    status: JobStatus.ACTIVE,
    analysisStatus: JobAnalysisStatus.READY,
    ...overrides,
  };
}

describe('TASK-82: SSR job detail route, per-route canonical, 404, and sitemap.xml', () => {
  let server: http.Server;
  let baseUrl: string;
  let jobs: JobEntity[];

  beforeEach(async () => {
    jobs = [
      makeJob(),
      makeJob({
        id: '99aabbcc-1111-2222-3333-444455556666',
        title: 'Expired Role',
        status: JobStatus.EXPIRED,
      }),
    ];

    const mockRepo: any = {
      findPublicJobByIdOrPrefix: vi.fn(async (token: string) => {
        const lower = token.toLowerCase();
        return (
          jobs.find((j) => j.id.toLowerCase() === lower || j.id.toLowerCase().startsWith(lower)) ??
          null
        );
      }),
      findActiveJobsForSitemap: vi.fn(async () =>
        jobs
          .filter((j) => j.status === JobStatus.ACTIVE)
          .map((j) => ({
            id: j.id,
            title: j.title,
            lastSeenAt: j.lastSeenAt,
            enrichedAt: j.enrichedAt ?? null,
            publishedAt: j.publishedAt,
          })),
      ),
    };

    const publicJobsService = new PublicJobsService({ jobRepository: mockRepo });
    const renderer = new PublicHtmlRenderer({
      baseUrl: 'https://career-platform-6p7y.onrender.com',
      templateProvider: () => BASE_TEMPLATE,
    });

    const app = express();
    app.use(
      createPublicPagesRouter({
        publicJobsService,
        htmlRenderer: renderer,
        baseUrl: 'https://career-platform-6p7y.onrender.com',
      }),
    );

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  });

  it('serves self-canonical URLs for / and /about', async () => {
    const homeRes = await fetch(`${baseUrl}/`);
    const homeHtml = await homeRes.text();
    expect(homeRes.status).toBe(200);
    expect(homeHtml).toContain(
      '<link rel="canonical" href="https://career-platform-6p7y.onrender.com/" />',
    );

    const aboutRes = await fetch(`${baseUrl}/about`);
    const aboutHtml = await aboutRes.text();
    expect(aboutRes.status).toBe(200);
    expect(aboutHtml).toContain(
      '<link rel="canonical" href="https://career-platform-6p7y.onrender.com/about" />',
    );
  });

  it('returns 200 with JobPosting JSON-LD, SSR <h1>, and canonical URL for an active job', async () => {
    const res = await fetch(`${baseUrl}/jobs/senior-backend-engineer-41e24acb`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toContain('Senior Backend Engineer');
    expect(html).toMatch(/<h1[^>]*>Senior Backend Engineer<\/h1>/);
    expect(html).toContain('Acme Cloud');
    expect(html).toContain(
      '<link rel="canonical" href="https://career-platform-6p7y.onrender.com/jobs/senior-backend-engineer-41e24acb" />',
    );
    expect(html).toContain('application/ld+json');
    expect(html).toContain('"@type":"JobPosting"');
    expect(html).toContain('"jobLocationType":"TELECOMMUTE"');
  });

  it('redirects (301) when a valid job short id is requested with a wrong slug', async () => {
    const res = await fetch(`${baseUrl}/jobs/totally-wrong-slug-41e24acb`, {
      redirect: 'manual',
    });
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('/jobs/senior-backend-engineer-41e24acb');
  });

  it('returns HTTP 404 for unknown or expired job ids', async () => {
    const unknownRes = await fetch(`${baseUrl}/jobs/missing-job-00000000`);
    expect(unknownRes.status).toBe(404);
    const unknownHtml = await unknownRes.text();
    expect(unknownHtml).toContain('noindex');

    const expiredRes = await fetch(`${baseUrl}/jobs/expired-role-99aabbcc`);
    expect(expiredRes.status).toBe(404);
  });

  it('omits JobPosting JSON-LD when a job lacks both location and remote signals instead of shipping invalid schema (TASK-83)', async () => {
    jobs.push(
      makeJob({
        id: '778899aa-1111-2222-3333-444455556666',
        title: 'Database Systems Engineer',
        company: 'Direct Employer',
        location: 'Not specified',
        country: null,
        remoteScope: RemoteScope.UNKNOWN,
        description: 'Architect low-latency database storage engines in Rust.',
      }),
    );

    const res = await fetch(`${baseUrl}/jobs/database-systems-engineer-778899aa`);
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).not.toContain('application/ld+json');
    expect(html).toContain('deployme-initial-job');
  });

  it('serves /sitemap.xml with active jobs and lastmod from lastSeenAt', async () => {
    const res = await fetch(`${baseUrl}/sitemap.xml`);
    const xml = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/xml');
    expect(xml).toContain('https://career-platform-6p7y.onrender.com/</loc>');
    expect(xml).toContain('https://career-platform-6p7y.onrender.com/about</loc>');
    expect(xml).toContain(
      'https://career-platform-6p7y.onrender.com/jobs/senior-backend-engineer-41e24acb</loc>',
    );
    expect(xml).toContain('<lastmod>2027-01-01T18:30:00.000Z</lastmod>');
    expect(xml).not.toContain('99aabbcc');
  });
});

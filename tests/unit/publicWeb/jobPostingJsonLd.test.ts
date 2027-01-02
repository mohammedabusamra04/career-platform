import { describe, expect, it } from 'vitest';
import {
  ExperienceLevel,
  JobAnalysisStatus,
  JobStatus,
  RemoteScope,
  Specialization,
  WorkType,
} from '../../../src/shared/types/domain.types.js';
import type { JobEntity } from '../../../src/modules/jobs/repositories/job.repository.interface.js';
import { buildJobPostingJsonLd } from '../../../src/modules/publicWeb/jobPostingJsonLd.js';

function makeJob(overrides: Partial<JobEntity> = {}): JobEntity {
  const publishedAt = new Date('2027-01-01T10:00:00.000Z');
  const lastSeenAt = new Date('2027-01-01T18:00:00.000Z');
  return {
    id: '41e24acb-9b2f-4c8d-8e1a-1234567890ab',
    deduplicationKey: 'dedup-1',
    semanticKey: 'sem-1',
    title: 'Senior Backend Engineer',
    company: 'Acme Cloud',
    source: 'remotive',
    url: 'https://example.com/jobs/1',
    applicationUrl: 'https://example.com/apply/1',
    location: 'Remote',
    country: null,
    remoteScope: RemoteScope.WORLDWIDE,
    primarySpecialization: Specialization.BACKEND,
    secondarySpecialization: null,
    experienceLevel: ExperienceLevel.SENIOR,
    workType: WorkType.FULL_TIME,
    description: '<p>Build resilient APIs with <strong>TypeScript</strong> and Postgres.</p>',
    skills: ['TypeScript', 'PostgreSQL'],
    salaryMin: null,
    salaryMax: null,
    currency: null,
    publishedAt,
    scrapedAt: publishedAt,
    lastSeenAt,
    status: JobStatus.ACTIVE,
    analysisStatus: JobAnalysisStatus.READY,
    ...overrides,
  };
}

describe('TASK-82: JobPosting JSON-LD builder', () => {
  it('builds valid Schema.org JobPosting with TELECOMMUTE for remote jobs and ISO validThrough', () => {
    const job = makeJob();
    const canonicalUrl =
      'https://career-platform-6p7y.onrender.com/jobs/senior-backend-engineer-41e24acb';
    const jsonLd = buildJobPostingJsonLd(job, canonicalUrl)!;

    expect(jsonLd).not.toBeNull();
    expect(jsonLd['@context']).toBe('https://schema.org');
    expect(jsonLd['@type']).toBe('JobPosting');
    expect(jsonLd.title).toBe('Senior Backend Engineer');
    expect(jsonLd.description).toBe('Build resilient APIs with TypeScript and Postgres.');
    expect(jsonLd.datePosted).toBe('2027-01-01T10:00:00.000Z');
    expect(jsonLd.employmentType).toBe('FULL_TIME');
    expect(jsonLd.hiringOrganization).toEqual({
      '@type': 'Organization',
      name: 'Acme Cloud',
    });
    expect(jsonLd.jobLocationType).toBe('TELECOMMUTE');
    expect(jsonLd.directApply).toBe(true);
    expect(jsonLd.url).toBe(canonicalUrl);
    expect(typeof jsonLd.validThrough).toBe('string');
    expect(Number.isNaN(Date.parse(String(jsonLd.validThrough)))).toBe(false);

    // Ensure no undefined values appear anywhere in the serialized payload
    const serialized = JSON.stringify(jsonLd);
    expect(serialized).not.toContain('undefined');
  });

  it('includes jobLocation for non-remote jobs and omits unknown employmentType instead of inventing it', () => {
    const job = makeJob({
      remoteScope: RemoteScope.COUNTRY,
      location: 'Ramallah',
      country: 'PS',
      workType: WorkType.UNKNOWN,
    });
    const jsonLd = buildJobPostingJsonLd(
      job,
      'https://career-platform-6p7y.onrender.com/jobs/senior-backend-engineer-41e24acb',
    )!;

    expect(jsonLd).not.toBeNull();
    expect(jsonLd.employmentType).toBeUndefined();
    expect(jsonLd.jobLocationType).toBeUndefined();
    expect(jsonLd.jobLocation).toEqual({
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Ramallah',
        addressCountry: 'PS',
      },
    });
  });

  it('infers employmentType and TELECOMMUTE from description when workType/remoteScope are UNKNOWN and ignores "Not specified" location', () => {
    const job = makeJob({
      title: 'Senior Backend Engineer, Growth @ Horizon3',
      company: 'Horizon3ai',
      location: 'Not specified',
      country: null,
      remoteScope: RemoteScope.UNKNOWN,
      workType: WorkType.UNKNOWN,
      description:
        'Horizon3 is a fast-growing, remote cybersecurity company. All full-time roles are eligible for equity.',
    });
    const jsonLd = buildJobPostingJsonLd(
      job,
      'https://career-platform-6p7y.onrender.com/jobs/senior-backend-engineer-growth-horizon3-41e24acb',
    )!;

    expect(jsonLd).not.toBeNull();
    expect(jsonLd.employmentType).toBe('FULL_TIME');
    expect(jsonLd.jobLocationType).toBe('TELECOMMUTE');
    expect(JSON.stringify(jsonLd)).not.toContain('Not specified');
    expect(jsonLd.jobLocation).toBeUndefined();
  });

  it('extracts addressCountry from location when country is null and omits placeholder locality', () => {
    const job = makeJob({
      remoteScope: RemoteScope.COUNTRY,
      location: 'Berlin, Germany',
      country: null,
      workType: WorkType.FULL_TIME,
    });
    const jsonLd = buildJobPostingJsonLd(
      job,
      'https://career-platform-6p7y.onrender.com/jobs/senior-backend-engineer-41e24acb',
    )!;

    expect(jsonLd).not.toBeNull();
    expect(jsonLd.jobLocation).toEqual({
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Berlin, Germany',
        addressCountry: 'Germany',
      },
    });
  });

  it('derives hiringOrganization from ATS apply URL, single-employer source, or visible Direct Employer fallback, and omits invalid no-location blocks (TASK-83)', () => {
    const atsJob = makeJob({
      company: 'Direct Employer',
      applicationUrl: 'https://boards.greenhouse.io/vercel-labs/jobs/123',
    });
    const atsJsonLd = buildJobPostingJsonLd(
      atsJob,
      'https://career-platform-6p7y.onrender.com/jobs/senior-backend-engineer-41e24acb',
    )!;
    expect(atsJsonLd.hiringOrganization).toEqual({
      '@type': 'Organization',
      name: 'Vercel Labs',
    });

    const sourceNamedJob = makeJob({
      company: 'goto',
      source: 'tabby',
      applicationUrl: 'https://example.com/apply',
    });
    const sourceJsonLd = buildJobPostingJsonLd(
      sourceNamedJob,
      'https://career-platform-6p7y.onrender.com/jobs/senior-backend-engineer-41e24acb',
    )!;
    expect(sourceJsonLd.hiringOrganization).toEqual({
      '@type': 'Organization',
      name: 'Tabby',
    });

    const fallbackSentinelJob = makeJob({
      company: 'Direct Employer',
      source: 'bayt',
      applicationUrl: 'https://www.bayt.com/en/job/123',
    });
    const sentinelJsonLd = buildJobPostingJsonLd(
      fallbackSentinelJob,
      'https://career-platform-6p7y.onrender.com/jobs/senior-backend-engineer-41e24acb',
    )!;
    expect(sentinelJsonLd.hiringOrganization).toEqual({
      '@type': 'Organization',
      name: 'Direct Employer',
    });

    const arabicWorkTypeJob = makeJob({
      workType: WorkType.UNKNOWN,
      description: 'مطلوب مطور بنظام دوام جزئي للعمل مع الفريق.',
    });
    expect(
      buildJobPostingJsonLd(
        arabicWorkTypeJob,
        'https://career-platform-6p7y.onrender.com/jobs/senior-backend-engineer-41e24acb',
      )?.employmentType,
    ).toBe('PART_TIME');

    const noLocationJob = makeJob({
      title: 'Backend Engineer',
      location: 'Not specified',
      country: null,
      remoteScope: RemoteScope.UNKNOWN,
      description: 'Build distributed PostgreSQL and Go backend services for enterprise systems.',
    });
    expect(
      buildJobPostingJsonLd(
        noLocationJob,
        'https://career-platform-6p7y.onrender.com/jobs/backend-engineer-41e24acb',
      ),
    ).toBeNull();
  });
});

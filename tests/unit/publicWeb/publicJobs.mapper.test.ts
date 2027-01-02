import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from 'cheerio';
import { describe, expect, it, vi } from 'vitest';
import ms from 'ms';
import {
  ExperienceLevel,
  JobAnalysisStatus,
  JobStatus,
  RemoteScope,
  Specialization,
  WorkType,
} from '../../../src/shared/types/domain.types.js';
import type {
  IJobRepository,
  JobEntity,
} from '../../../src/modules/jobs/repositories/job.repository.interface.js';
import { PublicJobsService } from '../../../src/modules/publicWeb/publicJobs.service.js';
import { JobCard } from '../../../web/src/components/JobCard.js';
import { JobPreviewModal } from '../../../web/src/components/JobPreviewModal.js';
import { JobDetailPage } from '../../../web/src/pages/JobDetailPage.js';
import type { PublicJobItem } from '../../../web/src/types/publicApi.js';

function makeEntity(overrides: Partial<JobEntity> = {}): JobEntity {
  const now = new Date();
  const id = overrides.id ?? 'mapper-job-1';
  return {
    id,
    deduplicationKey: `dedup-${id}`,
    semanticKey: `sem-${id}`,
    title: 'Senior TypeScript Engineer',
    company: 'Acme Cloud',
    source: 'greenhouse',
    url: 'https://boards.greenhouse.io/acme/jobs/1',
    applicationUrl: 'https://boards.greenhouse.io/acme/jobs/1',
    location: 'Worldwide',
    country: null,
    remoteScope: RemoteScope.WORLDWIDE,
    primarySpecialization: Specialization.BACKEND,
    secondarySpecialization: Specialization.FULLSTACK,
    experienceLevel: ExperienceLevel.SENIOR,
    workType: WorkType.FULL_TIME,
    description: 'Build distributed Node.js and PostgreSQL services.',
    skills: ['TypeScript', 'Node.js', 'PostgreSQL'],
    salaryMin: 7000,
    salaryMax: 9500,
    currency: 'USD',
    publishedAt: new Date(now.getTime() - ms('3h')),
    scrapedAt: new Date(now.getTime() - ms('1h')),
    dateSource: 'PUBLISHED',
    lastSeenAt: now,
    status: JobStatus.ACTIVE,
    analysisStatus: JobAnalysisStatus.READY,
    analysisAttempts: 0,
    lastAnalysisError: null,
    enrichedAt: now,
    createdAt: now,
    ...overrides,
  };
}

describe('TASK-78: PublicJobsService DTO Mapper Unit Tests', () => {
  it('maps full PublicJobDto fields including URL-safe applyPath and sanitized placeholder company', async () => {
    const publishedJob = makeEntity({
      id: 'job/with slash',
      company: 'goto',
    });

    const repo = {
      findPublicJobsCandidatesPage: vi.fn().mockResolvedValue([publishedJob]),
    } as unknown as IJobRepository;

    const service = new PublicJobsService({ jobRepository: repo });
    const res = await service.searchJobs({ window: '7d' });

    expect(res.jobs).toHaveLength(1);
    const dto = res.jobs[0]!;
    expect(dto.id).toBe('job/with slash');
    expect(dto.title).toBe('Senior TypeScript Engineer');
    expect(dto.company.toLowerCase()).not.toBe('goto');
    expect(dto.source).toBe('greenhouse');
    expect(dto.remoteScope).toBe(RemoteScope.WORLDWIDE);
    expect(dto.primarySpecialization).toBe(Specialization.BACKEND);
    expect(dto.secondarySpecialization).toBe(Specialization.FULLSTACK);
    expect(dto.experienceLevel).toBe(ExperienceLevel.SENIOR);
    expect(dto.workType).toBe(WorkType.FULL_TIME);
    expect(dto.skills).toEqual(['TypeScript', 'Node.js', 'PostgreSQL']);
    expect(dto.salaryMin).toBe(7000);
    expect(dto.salaryMax).toBe(9500);
    expect(dto.currency).toBe('USD');
    expect(dto.dateSource).toBe('PUBLISHED');
    expect(dto.applyPath).toBe('/go/job%2Fwith%20slash');
  });

  it('derives publishedAt from scrapedAt and marks dateSource as SCRAPED when source date is missing', async () => {
    const scrapedAt = new Date(Date.now() - ms('2h'));
    const fallbackJob = makeEntity({
      id: 'scraped-only-job',
      company: 'djinni employer',
      publishedAt: null as unknown as Date,
      scrapedAt,
      dateSource: undefined,
    });

    const repo = {
      findPublicJobsCandidatesPage: vi.fn().mockResolvedValue([fallbackJob]),
    } as unknown as IJobRepository;

    const service = new PublicJobsService({ jobRepository: repo });
    const res = await service.searchJobs({ window: '7d' });

    expect(res.jobs).toHaveLength(1);
    const dto = res.jobs[0]!;
    expect(dto.publishedAt).toBe(scrapedAt.toISOString());
    expect(dto.dateSource).toBe('SCRAPED');
    expect(dto.company).toBe('Direct Employer');
  });

  it('preserves null primarySpecialization on public API and omits empty track chip and separator on web views (TASK-79.2)', async () => {
    const nullSpecEntity = makeEntity({
      id: 'no-track-job-1',
      title: 'QA Engineer',
      company: 'Acme QA',
      primarySpecialization: null,
      secondarySpecialization: null,
      workType: WorkType.FULL_TIME,
      experienceLevel: ExperienceLevel.UNKNOWN,
      skills: [],
    });

    const repo = {
      findPublicJobsCandidatesPage: vi.fn().mockResolvedValue([nullSpecEntity]),
    } as unknown as IJobRepository;

    const service = new PublicJobsService({ jobRepository: repo });
    const res = await service.searchJobs({ window: '7d' });

    expect(res.jobs).toHaveLength(1);
    const dto = res.jobs[0]!;
    expect(dto.primarySpecialization).toBeNull();

    const webJob: PublicJobItem = {
      ...dto,
      primarySpecialization: null,
      secondarySpecialization: null,
    };

    const cardHtml = renderToStaticMarkup(
      React.createElement(JobCard, {
        job: webJob,
        lang: 'en',
        onPreview: () => {},
      }),
    );
    const $card = load(cardHtml);
    const firstMeta = $card('.meta-line').first();
    const metaText = firstMeta.text().replace(/\s+/g, ' ').trim();
    expect(metaText).toBe('Acme QA·Full-time');
    expect(firstMeta.find('.meta-sep')).toHaveLength(1);
    expect(firstMeta.find('.mono-ltr')).toHaveLength(0);
    expect(metaText).not.toContain('null');
    expect(metaText).not.toContain('··');

    const modalHtml = renderToStaticMarkup(
      React.createElement(JobPreviewModal, {
        job: webJob,
        lang: 'en',
        onClose: () => {},
      }),
    );
    expect(load(modalHtml)('.badge-spec')).toHaveLength(0);

    const detailHtml = renderToStaticMarkup(
      React.createElement(JobDetailPage, {
        job: webJob,
        status: 'ready',
        lang: 'en',
        onBack: () => {},
      }),
    );
    expect(load(detailHtml)('.badge-spec')).toHaveLength(0);
  });
});

import type { Job, JobSearchQuery } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { BaseJobSource } from '../core/base.source.js';
import { WorkType } from '../../../../shared/types/job.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import { DEFAULT_MAX_JOBS_PER_SOURCE } from '../core/paginatedSourceCollector.js';
import {
  buildNormalizedScrapedJob,
  formatSlugDisplayName,
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  matchesSearchQuery,
  resolveWorkMode,
} from '../core/regionalJobSupport.js';

export const DEFAULT_ASHBY_BOARDS: readonly string[] = [
  'linear',
  'vercel',
  'supabase',
  'posthog',
  'resend',
  'qdrant.tech',
  'scale army careers',
];

interface AshbyJobItem {
  id?: string;
  title?: string;
  department?: string;
  team?: string;
  employmentType?: string;
  location?: string;
  isRemote?: boolean;
  workplaceType?: string;
  jobUrl?: string;
  applyUrl?: string;
  publishedAt?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
}

interface AshbyBoardResponse {
  jobs?: AshbyJobItem[];
}

function mapAshbyWorkType(workplaceType?: string, isRemote?: boolean): WorkType {
  const normalized = (workplaceType || '').trim().toLowerCase();
  if (normalized === 'remote' || isRemote) return WorkType.REMOTE;
  if (normalized === 'hybrid') return WorkType.HYBRID;
  return WorkType.ON_SITE;
}

/**
 * Collects direct ATS postings (including internships) via Ashby's free public Job Board API.
 */
export class AshbyJobSource extends BaseJobSource {
  public readonly type = JobSourceType.ASHBY;
  public readonly displayName = { ar: 'أشبي (Ashby ATS)', en: 'Ashby' };
  private readonly boardSlugs: readonly string[];
  private readonly maxJobs: number;

  constructor(
    boardSlugs: readonly string[] = DEFAULT_ASHBY_BOARDS,
    options?: { maxJobs?: number },
  ) {
    super();
    this.boardSlugs = boardSlugs.filter((slug) => slug.trim().length > 0);
    this.maxJobs = options?.maxJobs ?? DEFAULT_MAX_JOBS_PER_SOURCE;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const collected: Job[] = [];
    const seenUrls = new Set<string>();
    const now = new Date();

    const boardPayloads = await Promise.allSettled(
      this.boardSlugs.map(async (slug) => {
        const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`;
        const response = await this.fetchWithTimeout(url, {
          headers: { Accept: 'application/json' },
        });
        if (!response || !response.ok) return null;
        const payload = (await response.json()) as AshbyBoardResponse | null;
        return payload && Array.isArray(payload.jobs) ? { slug, jobs: payload.jobs } : null;
      }),
    );

    for (const result of boardPayloads) {
      if (collected.length >= this.maxJobs) break;
      if (result.status !== 'fulfilled' || !result.value) continue;

      const { slug, jobs } = result.value;
      const companyName = formatSlugDisplayName(slug);

      for (const item of jobs) {
        if (collected.length >= this.maxJobs) break;

        const title = (item.title || '').trim();
        const jobUrl = (item.jobUrl || '').trim();
        const applyUrl = (item.applyUrl || jobUrl).trim();
        if (!title || !jobUrl || seenUrls.has(jobUrl) || isPaywalledOrMiddlemanUrl(applyUrl)) {
          continue;
        }

        const location = (item.location || '').trim();
        const depts = [item.department, item.team].filter((v): v is string =>
          Boolean(v && v.trim()),
        );
        const meta = [...depts, item.employmentType].filter(Boolean).join(' ');
        const rawDescription = item.descriptionPlain || item.descriptionHtml || '';
        const hasValidDept = depts.length === 0 || isAllowedTechCategory(depts);
        if (
          isInvalidScrapedTitle(title) ||
          isClosedOrExpiredListing(`${title} ${rawDescription}`) ||
          !hasValidDept ||
          !isAllowedTechCategory([title])
        ) {
          continue;
        }
        const searchable = `${title} ${companyName} ${location} ${meta} ${rawDescription}`;

        if (!matchesSearchQuery(searchable, query)) {
          continue;
        }

        seenUrls.add(jobUrl);
        const workType = item.workplaceType
          ? mapAshbyWorkType(item.workplaceType, item.isRemote)
          : resolveWorkMode(`${title} ${location} ${rawDescription}`, { remote: item.isRemote });
        const isRemote = workType === WorkType.REMOTE;
        const publishedAt = tryParsePublicationDate(item.publishedAt, now) ?? now;
        const enrichedDesc = item.employmentType
          ? `${item.employmentType}: ${rawDescription}`.trim()
          : rawDescription;

        collected.push(
          buildNormalizedScrapedJob({
            title,
            company: companyName,
            source: JobSourceType.ASHBY,
            url: jobUrl,
            applicationUrl: applyUrl,
            location: location || (isRemote ? 'Remote' : ''),
            remote: isRemote,
            workType,
            description: enrichedDesc,
            skills: [...depts, ...(query?.skills || [])],
            publishedAt,
            now,
          }),
        );
      }
    }

    return collected;
  }
}

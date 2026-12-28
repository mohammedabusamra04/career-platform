import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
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
import { resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const DEFAULT_BREEZY_BOARDS: readonly string[] = ['kiddiekredit', 'almentor', 'hudhud'];

interface BreezyLocation {
  name?: string;
  city?: string;
  country?: { name?: string; id?: string };
  is_remote?: boolean;
  remote_details?: { value?: string; label?: string };
}

interface BreezyJobItem {
  id?: string;
  friendly_id?: string;
  name?: string;
  url?: string;
  published_date?: string;
  type?: { id?: string; name?: string };
  department?: string;
  salary?: string;
  location?: BreezyLocation;
  locations?: BreezyLocation[];
  company?: { name?: string };
}

function resolveBreezyLocation(item: BreezyJobItem): {
  rawLocation: string;
  countryCode?: string;
  workType: WorkType;
} {
  const primary = item.location ?? item.locations?.[0];
  const remoteDetail = (primary?.remote_details?.value || '').trim().toLowerCase();
  const isHybrid = remoteDetail === 'hybrid';
  const isRemote = !isHybrid && (Boolean(primary?.is_remote) || remoteDetail === 'remote');
  const locName =
    [primary?.city, primary?.country?.name].filter(Boolean).join(', ') ||
    (primary?.name || '').trim() ||
    (isRemote ? 'Remote' : '');
  const workType = resolveWorkMode(
    `${item.name || ''} ${locName} ${primary?.remote_details?.label || ''}`,
    {
      hybrid: isHybrid,
      remote: isRemote,
    },
  );
  const countryCode = primary?.country?.id?.trim().toUpperCase();
  return {
    rawLocation: locName,
    countryCode: countryCode && /^[A-Z]{2}$/.test(countryCode) ? countryCode : undefined,
    workType,
  };
}

/**
 * Shared configurable Breezy HR ATS adapter (`https://{slug}.breezy.hr/json`).
 */
export class BreezyHrJobSource extends BaseJobSource {
  public readonly type = JobSourceType.BREEZY_HR;
  public readonly displayName = { ar: 'بريزي إتش آر (Breezy HR)', en: 'Breezy HR' };
  private readonly boardSlugs: readonly string[];
  private readonly maxJobs: number;

  constructor(
    boardSlugs: readonly string[] = DEFAULT_BREEZY_BOARDS,
    options?: { maxJobs?: number },
  ) {
    super();
    this.boardSlugs = boardSlugs.map((s) => s.trim()).filter(Boolean);
    this.maxJobs = options?.maxJobs ?? DEFAULT_MAX_JOBS_PER_SOURCE;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const now = new Date();
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    const boardResults = await Promise.allSettled(
      this.boardSlugs.map((slug) => this.fetchBoardJobs(slug, query, now)),
    );

    for (const result of boardResults) {
      if (collected.length >= this.maxJobs) break;
      if (result.status !== 'fulfilled') continue;

      for (const job of result.value) {
        if (collected.length >= this.maxJobs) break;
        if (seenUrls.has(job.url)) continue;
        seenUrls.add(job.url);
        collected.push(job);
      }
    }

    return collected;
  }

  private async fetchBoardJobs(
    slug: string,
    query: JobSearchQuery | undefined,
    now: Date,
  ): Promise<Job[]> {
    const url = `https://${encodeURIComponent(slug.toLowerCase())}.breezy.hr/json`;
    const res = await this.fetchWithTimeout(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res || !res.ok) return [];

    const items = (await res.json()) as BreezyJobItem[] | null;
    if (!Array.isArray(items)) return [];

    const fallbackCompany = formatSlugDisplayName(slug);
    const jobs: Job[] = [];

    for (const item of items) {
      const title = (item.name || '').trim();
      const jobUrl = (item.url || '').trim();
      if (!title || !jobUrl || isPaywalledOrMiddlemanUrl(jobUrl)) continue;

      const department = (item.department || '').trim();
      const hasValidDept = !department || isAllowedTechCategory([department]);

      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(title) ||
        !hasValidDept ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const company = (item.company?.name || '').trim() || fallbackCompany;
      const locInfo = resolveBreezyLocation(item);
      const empType = (item.type?.name || '').trim();
      const searchable = `${title} ${company} ${department} ${locInfo.rawLocation} ${empType}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      const geo = resolveGeoMetadata(locInfo.rawLocation, locInfo.workType === WorkType.REMOTE);
      const descParts = [
        `${title} at ${company}`,
        department ? `Department: ${department}` : '',
        empType ? `Employment Type: ${empType}` : '',
        locInfo.rawLocation ? `Location: ${locInfo.rawLocation}` : '',
        item.salary ? `Salary: ${item.salary}` : '',
      ].filter(Boolean);

      jobs.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.BREEZY_HR,
          url: jobUrl,
          applicationUrl: jobUrl,
          location: locInfo.rawLocation || geo.location,
          country: locInfo.countryCode || geo.country,
          remote: locInfo.workType === WorkType.REMOTE,
          remoteScope: geo.remoteScope,
          workType: locInfo.workType,
          description: descParts.join(' | '),
          skills: [department, ...(query?.skills || [])].filter(Boolean),
          publishedAt: tryParsePublicationDate(item.published_date, now) ?? now,
          now,
        }),
      );
    }

    return jobs;
  }
}

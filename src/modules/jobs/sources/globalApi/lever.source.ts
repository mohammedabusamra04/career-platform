import type { Job, JobSearchQuery } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { BaseJobSource } from '../core/base.source.js';
import { WorkType } from '../../../../shared/types/job.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import { DEFAULT_MAX_JOBS_PER_SOURCE } from '../core/paginatedSourceCollector.js';
import {
  REMOTE_HINT_RE,
  buildNormalizedScrapedJob,
  formatSlugDisplayName,
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  matchesSearchQuery,
  resolveWorkMode,
} from '../core/regionalJobSupport.js';

export const DEFAULT_LEVER_BOARDS: readonly string[] = [
  'mistral',
  'netlify',
  'welocalize',
  'paystack',
];

interface LeverCategories {
  team?: string;
  department?: string;
  location?: string;
  commitment?: string;
}

interface LeverPostingItem {
  id?: string;
  text?: string;
  hostedUrl?: string;
  applyUrl?: string;
  categories?: LeverCategories;
  workplaceType?: string;
  country?: string;
  createdAt?: number;
  descriptionPlain?: string;
  description?: string;
}

function mapLeverWorkType(workplaceType?: string, isRemote?: boolean): WorkType {
  const normalized = (workplaceType || '').trim().toLowerCase();
  if (normalized === 'remote' || isRemote) return WorkType.REMOTE;
  if (normalized === 'hybrid') return WorkType.HYBRID;
  if (normalized === 'onsite' || normalized === 'on-site') return WorkType.ON_SITE;
  return WorkType.ON_SITE;
}

/**
 * Collects direct ATS job postings via Lever's free public Postings API (v0).
 * No paid aggregator or API key required.
 */
export class LeverJobSource extends BaseJobSource {
  public readonly type = JobSourceType.LEVER;
  public readonly displayName = { ar: 'ليفر (Lever ATS)', en: 'Lever' };
  private readonly companySlugs: readonly string[];
  private readonly maxJobs: number;

  constructor(
    companySlugs: readonly string[] = DEFAULT_LEVER_BOARDS,
    options?: { maxJobs?: number },
  ) {
    super();
    this.companySlugs = companySlugs.filter((slug) => slug.trim().length > 0);
    this.maxJobs = options?.maxJobs ?? DEFAULT_MAX_JOBS_PER_SOURCE;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const collected: Job[] = [];
    const seenUrls = new Set<string>();
    const now = new Date();

    for (const slug of this.companySlugs) {
      if (collected.length >= this.maxJobs) break;

      const url = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;
      const response = await this.fetchWithTimeout(url, {
        headers: { Accept: 'application/json' },
      });

      if (!response || !response.ok) {
        continue;
      }

      const postings = (await response.json()) as LeverPostingItem[];
      if (!Array.isArray(postings)) {
        continue;
      }

      const companyName = formatSlugDisplayName(slug);

      for (const item of postings) {
        if (collected.length >= this.maxJobs) break;

        const title = (item.text || '').trim();
        const hostedUrl = (item.hostedUrl || '').trim();
        const applyUrl = (item.applyUrl || hostedUrl).trim();

        if (
          !title ||
          !hostedUrl ||
          seenUrls.has(hostedUrl) ||
          isPaywalledOrMiddlemanUrl(applyUrl)
        ) {
          continue;
        }

        const location = (item.categories?.location || item.country || '').trim();
        const deptList = [item.categories?.team, item.categories?.department].filter(
          (v): v is string => Boolean(v && v.trim()),
        );
        const teamMeta = deptList.join(' ');
        const rawDescription = item.descriptionPlain || item.description || '';
        const hasValidDept = deptList.length === 0 || isAllowedTechCategory(deptList);
        if (
          isInvalidScrapedTitle(title) ||
          isClosedOrExpiredListing(`${title} ${rawDescription}`) ||
          !hasValidDept ||
          !isAllowedTechCategory([title])
        ) {
          continue;
        }
        const searchable = `${title} ${companyName} ${location} ${teamMeta} ${rawDescription}`;

        if (!matchesSearchQuery(searchable, query)) {
          continue;
        }

        seenUrls.add(hostedUrl);
        const workType = item.workplaceType
          ? mapLeverWorkType(item.workplaceType, REMOTE_HINT_RE.test(`${title} ${location}`))
          : resolveWorkMode(`${title} ${location} ${rawDescription}`);
        const isRemote = workType === WorkType.REMOTE;
        const publishedAt = tryParsePublicationDate(item.createdAt, now) ?? now;

        collected.push(
          buildNormalizedScrapedJob({
            title,
            company: companyName,
            source: JobSourceType.LEVER,
            url: hostedUrl,
            applicationUrl: applyUrl,
            location: location || (isRemote ? 'Remote' : ''),
            remote: isRemote,
            workType,
            description: rawDescription,
            skills: [...deptList, ...(query?.skills || [])],
            publishedAt,
            now,
          }),
        );
      }
    }

    return collected;
  }
}

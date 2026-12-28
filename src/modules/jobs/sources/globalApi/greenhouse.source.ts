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

export const DEFAULT_GREENHOUSE_BOARDS: readonly string[] = [
  'cloudflare',
  'braze',
  'addepar',
  'appsflyer',
  'remotecom',
];

interface GreenhouseDepartment {
  name?: string;
}

interface GreenhouseJobItem {
  id?: number | string;
  title?: string;
  updated_at?: string;
  first_published?: string;
  absolute_url?: string;
  content?: string;
  location?: { name?: string };
  departments?: GreenhouseDepartment[];
}

interface GreenhouseBoardResponse {
  jobs?: GreenhouseJobItem[];
}

/**
 * Collects direct ATS job postings via Greenhouse's free public Job Board API (v1).
 * No paid aggregator or API key required.
 */
export class GreenhouseJobSource extends BaseJobSource {
  public readonly type = JobSourceType.GREENHOUSE;
  public readonly displayName = { ar: 'جرين هاوس (Greenhouse ATS)', en: 'Greenhouse' };
  private readonly boardTokens: readonly string[];
  private readonly maxJobs: number;

  constructor(
    boardTokens: readonly string[] = DEFAULT_GREENHOUSE_BOARDS,
    options?: { maxJobs?: number },
  ) {
    super();
    this.boardTokens = boardTokens.filter((token) => token.trim().length > 0);
    this.maxJobs = options?.maxJobs ?? DEFAULT_MAX_JOBS_PER_SOURCE;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const collected: Job[] = [];
    const seenUrls = new Set<string>();
    const now = new Date();

    const boardPayloads = await Promise.allSettled(
      this.boardTokens.map(async (boardToken) => {
        const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs?content=true`;
        const response = await this.fetchWithTimeout(url, {
          headers: { Accept: 'application/json' },
        });
        if (!response || !response.ok) return null;
        const payload = (await response.json()) as GreenhouseBoardResponse | null;
        return payload && Array.isArray(payload.jobs) ? { boardToken, jobs: payload.jobs } : null;
      }),
    );

    for (const result of boardPayloads) {
      if (collected.length >= this.maxJobs) break;
      if (result.status !== 'fulfilled' || !result.value) continue;

      const { boardToken, jobs } = result.value;
      const companyName = formatSlugDisplayName(boardToken);

      for (const item of jobs) {
        if (collected.length >= this.maxJobs) break;

        const title = (item.title || '').trim();
        const jobUrl = (item.absolute_url || '').trim();
        if (!title || !jobUrl || seenUrls.has(jobUrl) || isPaywalledOrMiddlemanUrl(jobUrl)) {
          continue;
        }

        const location = (item.location?.name || '').trim();
        const departments = Array.isArray(item.departments)
          ? item.departments.map((d) => d.name || '').filter(Boolean)
          : [];
        const hasValidDept = departments.length === 0 || isAllowedTechCategory(departments);
        if (
          isInvalidScrapedTitle(title) ||
          isClosedOrExpiredListing(`${title} ${item.content || ''}`) ||
          !hasValidDept ||
          !isAllowedTechCategory([title])
        ) {
          continue;
        }
        const searchable = `${title} ${companyName} ${location} ${departments.join(' ')} ${item.content || ''}`;

        if (!matchesSearchQuery(searchable, query)) {
          continue;
        }

        seenUrls.add(jobUrl);
        const workType = resolveWorkMode(`${title} ${location} ${item.content || ''}`, {
          remote: REMOTE_HINT_RE.test(`${title} ${location}`),
        });
        const isRemote = workType === WorkType.REMOTE;
        const publishedAt =
          tryParsePublicationDate(item.updated_at || item.first_published, now) ?? now;

        collected.push(
          buildNormalizedScrapedJob({
            title,
            company: companyName,
            source: JobSourceType.GREENHOUSE,
            url: jobUrl,
            applicationUrl: jobUrl,
            location: location || (isRemote ? 'Remote' : ''),
            remote: isRemote,
            workType,
            description: item.content,
            skills: [...departments, ...(query?.skills || [])],
            publishedAt,
            now,
          }),
        );
      }
    }

    return collected;
  }
}

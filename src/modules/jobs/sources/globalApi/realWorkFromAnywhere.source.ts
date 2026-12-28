import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { RemoteScope } from '../../../../shared/types/domain.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
import { extractDirectAtsUrl, isPaywalledOrMiddlemanUrl } from '../../sanitization/urlSanitizer.js';
import { DEFAULT_MAX_JOBS_PER_SOURCE } from '../core/paginatedSourceCollector.js';
import {
  buildNormalizedScrapedJob,
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  matchesSearchQuery,
} from '../core/regionalJobSupport.js';
import { parseRssOrAtomFeed } from '../core/rssFeedParser.js';

export const REAL_WORK_FROM_ANYWHERE_FEEDS: readonly string[] = [
  'https://www.realworkfromanywhere.com/remote-software-developer-jobs/rss.xml',
  'https://www.realworkfromanywhere.com/remote-backend-jobs/rss.xml',
  'https://www.realworkfromanywhere.com/remote-frontend-jobs/rss.xml',
  'https://www.realworkfromanywhere.com/remote-fullstack-jobs/rss.xml',
  'https://www.realworkfromanywhere.com/remote-devops-and-sysadmin-jobs/rss.xml',
  'https://www.realworkfromanywhere.com/remote-design-jobs/rss.xml',
];

function splitTitleAndCompany(
  rawTitle: string,
  explicitCompany?: string,
): { title: string; company: string } {
  if (explicitCompany) {
    return { title: rawTitle.trim(), company: explicitCompany.trim() };
  }
  const atMatch = /^(.+?)\s+at\s+([^|–—-]+)$/i.exec(rawTitle);
  if (atMatch) {
    return { title: atMatch[1].trim(), company: atMatch[2].trim() };
  }
  return { title: rawTitle.trim(), company: 'Real Work From Anywhere' };
}

/**
 * Collects worldwide work-from-anywhere roles from Real Work From Anywhere's public category RSS feeds,
 * tagging all listings as `Anywhere in the World`.
 */
export class RealWorkFromAnywhereJobSource extends BaseJobSource {
  public readonly type = JobSourceType.REAL_WORK_FROM_ANYWHERE;
  public readonly displayName = {
    ar: 'ريال وورك فروم أني وير (Real Work From Anywhere)',
    en: 'Real Work From Anywhere',
  };
  private readonly feedUrls: readonly string[];

  constructor(feedUrls: readonly string[] = REAL_WORK_FROM_ANYWHERE_FEEDS) {
    super();
    this.feedUrls = feedUrls;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const now = new Date();
    const responses = await Promise.allSettled(
      this.feedUrls.map(async (feedUrl) => {
        const res = await this.fetchWithTimeout(feedUrl, {
          headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
        });
        if (!res || !res.ok) return [];
        const xml = await res.text();
        return parseRssOrAtomFeed(xml, now);
      }),
    );

    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    for (const result of responses) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      if (result.status !== 'fulfilled') continue;

      for (const entry of result.value) {
        if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
        if (seenUrls.has(entry.link)) continue;

        const directAtsUrl = extractDirectAtsUrl(entry.description);
        const applyUrl = directAtsUrl || entry.link;
        if (isPaywalledOrMiddlemanUrl(applyUrl)) continue;

        const { title, company } = splitTitleAndCompany(entry.title, entry.company);
        if (
          isInvalidScrapedTitle(title) ||
          isClosedOrExpiredListing(`${title} ${entry.description}`) ||
          !isAllowedTechCategory(
            entry.categories.length > 0 ? [...entry.categories, title] : [title],
          )
        ) {
          continue;
        }
        const searchable = `${title} ${company} ${entry.categories.join(' ')} ${entry.description}`;
        if (!matchesSearchQuery(searchable, query)) continue;

        seenUrls.add(entry.link);
        collected.push(
          buildNormalizedScrapedJob({
            title,
            company,
            source: JobSourceType.REAL_WORK_FROM_ANYWHERE,
            url: entry.link,
            applicationUrl: applyUrl,
            location: 'Anywhere in the World',
            remote: true,
            remoteScope: RemoteScope.WORLDWIDE,
            workType: WorkType.REMOTE,
            description: entry.description,
            skills: entry.categories,
            publishedAt: entry.pubDate ?? now,
            now,
          }),
        );
      }
    }

    return collected;
  }
}

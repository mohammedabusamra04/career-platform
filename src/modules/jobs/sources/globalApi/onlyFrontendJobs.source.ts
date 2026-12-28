import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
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
  resolveWorkMode,
} from '../core/regionalJobSupport.js';
import { parseRssOrAtomFeed } from '../core/rssFeedParser.js';
import { hasLocationOrTimezoneLock, resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const ONLY_FRONTEND_JOBS_FEED_URL = 'https://www.onlyfrontendjobs.com/feed.xml';

function splitTitleCompanyLocation(rawTitle: string): {
  title: string;
  company: string;
  location?: string;
} {
  const cleaned = rawTitle.trim();
  const match = /^(.+?)\s+[—–-]\s+(.+?)(?:\s+\(([^)]+)\))?$/.exec(cleaned);
  if (match) {
    return {
      title: match[1].trim(),
      company: match[2].trim(),
      location: match[3]?.trim(),
    };
  }
  return { title: cleaned, company: 'OnlyFrontendJobs Employer' };
}

/**
 * Collects frontend engineering roles across Remote, Hybrid, and On-site modes
 * from OnlyFrontendJobs' public RSS feed (`https://www.onlyfrontendjobs.com/feed.xml`).
 */
export class OnlyFrontendJobsJobSource extends BaseJobSource {
  public readonly type = JobSourceType.ONLY_FRONTEND_JOBS;
  public readonly displayName = {
    ar: 'أونلي فرونت إند (OnlyFrontendJobs)',
    en: 'OnlyFrontendJobs',
  };
  private readonly feedUrl: string;

  constructor(feedUrl: string = ONLY_FRONTEND_JOBS_FEED_URL) {
    super();
    this.feedUrl = feedUrl;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const res = await this.fetchWithTimeout(this.feedUrl, {
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
    });
    if (!res || !res.ok) return [];

    const now = new Date();
    const xml = await res.text();
    const entries = parseRssOrAtomFeed(xml, now);
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    for (const entry of entries) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      if (!entry.link || seenUrls.has(entry.link)) continue;

      const directAtsUrl = extractDirectAtsUrl(entry.description);
      const applyUrl = directAtsUrl || entry.link;
      if (isPaywalledOrMiddlemanUrl(applyUrl)) continue;

      const parsed = splitTitleCompanyLocation(entry.title);
      const title = parsed.title;
      const company = entry.company || parsed.company;
      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(`${title} ${entry.description}`) ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const modeTag = entry.categories.find((c) => /^(?:remote|hybrid|on-?site)$/i.test(c));
      const locCategory = entry.categories.find((c) => !/^(?:remote|hybrid|on-?site)$/i.test(c));
      const rawLocation = entry.location || parsed.location || locCategory || modeTag || 'Remote';
      const workType = resolveWorkMode(
        `${title} ${modeTag || ''} ${rawLocation} ${entry.description}`,
        { workplace: modeTag },
      );

      if (workType === WorkType.REMOTE && hasLocationOrTimezoneLock(rawLocation)) {
        continue;
      }

      const searchable = `${title} ${company} ${rawLocation} ${entry.categories.join(' ')} ${entry.description}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      seenUrls.add(entry.link);
      const isRemote = workType === WorkType.REMOTE;
      const geo = resolveGeoMetadata(rawLocation, isRemote);

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.ONLY_FRONTEND_JOBS,
          url: entry.link,
          applicationUrl: applyUrl,
          location: geo.location || rawLocation,
          country: geo.country,
          remote: isRemote,
          remoteScope: geo.remoteScope,
          workType,
          description: entry.description,
          skills: ['Frontend', ...entry.categories, ...(query?.skills || [])].filter(Boolean),
          publishedAt: entry.pubDate ?? now,
          now,
        }),
      );
    }

    return collected;
  }
}

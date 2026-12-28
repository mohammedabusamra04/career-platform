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
import { resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const NEPTUNE_CAREERS_RSS_URL = 'https://neptune.careers/rss/jobs';

function splitTitleAndCompany(
  rawTitle: string,
  explicitCompany?: string,
): { title: string; company: string } {
  const cleaned = rawTitle.trim();
  const atMatch = /^(.+?)\s+at\s+([^|–—]+)$/i.exec(cleaned);
  if (atMatch) {
    return {
      title: atMatch[1].trim(),
      company: explicitCompany?.trim() || atMatch[2].trim(),
    };
  }
  return { title: cleaned, company: explicitCompany?.trim() || 'Neptune Careers Employer' };
}

function extractLocationFromDescription(description: string): string {
  const match = /Location:\s*([^\n<]+)/i.exec(description);
  return match?.[1]?.trim() || '';
}

/**
 * Collects MENA/Jordan tech jobs across all work modes from Neptune Careers' RSS feed
 * (`https://neptune.careers/rss/jobs`), strictly excluding non-software architecture/business roles.
 */
export class NeptuneCareersJobSource extends BaseJobSource {
  public readonly type = JobSourceType.NEPTUNE_CAREERS;
  public readonly displayName = { ar: 'نبتون كاريرز (Neptune Careers)', en: 'Neptune Careers' };
  private readonly feedUrl: string;

  constructor(feedUrl: string = NEPTUNE_CAREERS_RSS_URL) {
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

      const { title, company } = splitTitleAndCompany(entry.title, entry.company);
      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(`${title} ${entry.description}`) ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const rawLocation =
        entry.location || extractLocationFromDescription(entry.description) || 'Jordan / MENA';
      const searchable = `${title} ${company} ${rawLocation} ${entry.categories.join(' ')} ${entry.description}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      seenUrls.add(entry.link);
      const workType = resolveWorkMode(`${title} ${rawLocation} ${entry.description}`);
      const isRemote = workType === WorkType.REMOTE;
      const geo = resolveGeoMetadata(rawLocation, isRemote);

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.NEPTUNE_CAREERS,
          url: entry.link,
          applicationUrl: applyUrl,
          location: geo.location || rawLocation,
          country: geo.country,
          remote: isRemote,
          remoteScope: geo.remoteScope,
          workType,
          description: entry.description,
          skills: [...entry.categories, ...(query?.skills || [])].filter(Boolean),
          publishedAt: entry.pubDate ?? now,
          now,
        }),
      );
    }

    return collected;
  }
}

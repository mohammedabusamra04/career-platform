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
} from '../core/regionalJobSupport.js';
import { parseRssOrAtomFeed } from '../core/rssFeedParser.js';
import { isGeoEligibleLocation, resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const REMOTELY_SCALED_TECH_FEEDS: readonly string[] = [
  'https://remotelyscaled.com/jobs/feed/function-engineering.xml',
  'https://remotelyscaled.com/jobs/feed/function-security.xml',
  'https://remotelyscaled.com/jobs/feed/function-data.xml',
  'https://remotelyscaled.com/jobs/feed/function-design.xml',
  'https://remotelyscaled.com/jobs/feed/function-it.xml',
];

function splitTitleAndCompany(
  rawTitle: string,
  explicitCompany?: string,
): { title: string; company: string } {
  const cleaned = rawTitle.trim();
  if (explicitCompany && explicitCompany.trim()) {
    return { title: cleaned, company: explicitCompany.trim() };
  }
  const atMatch = /^(.+?)\s+at\s+([^|–—]+)$/i.exec(cleaned);
  if (atMatch) {
    return { title: atMatch[1].trim(), company: atMatch[2].trim() };
  }
  return { title: cleaned, company: 'Remotely Scaled Employer' };
}

function extractCanHireFrom(description: string): { locationText: string; category?: string } {
  const match = /Can hire from:\s*([^·\n]+)(?:·\s*(.+))?/i.exec(description);
  if (match) {
    return {
      locationText: match[1].trim(),
      category: match[2]?.trim(),
    };
  }
  return { locationText: '' };
}

/**
 * Collects remote tech roles from Remotely Scaled's native tech-function RSS feeds
 * (`engineering`, `security`, `data`, `design`, `it`), excluding non-tech functions and locked regions.
 */
export class RemotelyScaledJobSource extends BaseJobSource {
  public readonly type = JobSourceType.REMOTELY_SCALED;
  public readonly displayName = { ar: 'ريموتلي سكيلد (Remotely Scaled)', en: 'Remotely Scaled' };
  private readonly feedUrls: readonly string[];

  constructor(feedUrls: readonly string[] = REMOTELY_SCALED_TECH_FEEDS) {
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
        if (!entry.link || seenUrls.has(entry.link)) continue;

        const directAtsUrl = extractDirectAtsUrl(entry.description);
        const applyUrl = directAtsUrl || entry.link;
        if (isPaywalledOrMiddlemanUrl(applyUrl)) continue;

        const { title, company } = splitTitleAndCompany(entry.title, entry.company);
        const parsedMeta = extractCanHireFrom(entry.description);
        const categories = [
          ...entry.categories,
          ...(parsedMeta.category ? [parsedMeta.category] : []),
        ].filter(Boolean);

        if (
          isInvalidScrapedTitle(title) ||
          isClosedOrExpiredListing(`${title} ${entry.description}`) ||
          !isAllowedTechCategory(categories.length > 0 ? [...categories, title] : [title])
        ) {
          continue;
        }

        const rawLocation =
          entry.location || entry.region || parsedMeta.locationText || 'Worldwide';
        if (
          !isGeoEligibleLocation(rawLocation, {
            allowPalestine: true,
            allowMena: true,
            allowEmea: true,
            allowEmptyAsWorldwide: true,
          })
        ) {
          continue;
        }

        const searchable = `${title} ${company} ${categories.join(' ')} ${rawLocation} ${entry.description}`;
        if (!matchesSearchQuery(searchable, query)) continue;

        seenUrls.add(entry.link);
        const geo = resolveGeoMetadata(rawLocation, true);

        collected.push(
          buildNormalizedScrapedJob({
            title,
            company,
            source: JobSourceType.REMOTELY_SCALED,
            url: entry.link,
            applicationUrl: applyUrl,
            location: geo.location || rawLocation,
            country: geo.country,
            remote: true,
            remoteScope: geo.remoteScope,
            workType: WorkType.REMOTE,
            description: entry.description,
            skills: [...categories, ...(query?.skills || [])].filter(Boolean),
            publishedAt: entry.pubDate ?? now,
            now,
          }),
        );
      }
    }

    return collected;
  }
}

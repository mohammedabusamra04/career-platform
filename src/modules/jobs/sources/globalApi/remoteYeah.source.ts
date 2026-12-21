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

export const REMOTE_YEAH_RSS_FEEDS: readonly string[] = ['https://remoteyeah.com/rss.xml'];

function splitTitleAndCompany(
  rawTitle: string,
  explicitCompany?: string,
): { title: string; company: string } {
  const cleaned = rawTitle.trim();
  if (explicitCompany && explicitCompany.trim()) {
    return { title: cleaned, company: explicitCompany.trim() };
  }
  const atMatch = /^(.+?)\s+at\s+([^|–—-]+)$/i.exec(cleaned);
  if (atMatch) {
    return { title: atMatch[1].trim(), company: atMatch[2].trim() };
  }
  return { title: cleaned, company: 'RemoteYeah' };
}

/**
 * Collects remote engineering jobs from RemoteYeah's free real-time RSS feed (`https://remoteyeah.com/rss.xml`).
 * Enforces closed/non-tech/CTA title guards and Palestine/MENA/global geo-eligibility filtering.
 */
export class RemoteYeahJobSource extends BaseJobSource {
  public readonly type = JobSourceType.REMOTE_YEAH;
  public readonly displayName = {
    ar: 'ريموت ياه (RemoteYeah)',
    en: 'RemoteYeah',
  };
  private readonly feedUrls: readonly string[];

  constructor(feedUrls: readonly string[] = REMOTE_YEAH_RSS_FEEDS) {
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
        if (
          isInvalidScrapedTitle(title) ||
          isClosedOrExpiredListing(`${title} ${entry.description}`) ||
          !isAllowedTechCategory([title])
        ) {
          continue;
        }
        if (entry.categories.length > 0 && !isAllowedTechCategory(entry.categories)) {
          continue;
        }

        const rawLocation = entry.location || entry.region || entry.country || 'Remote';
        const geo = resolveGeoMetadata(rawLocation, true);
        if (
          geo.country &&
          !isGeoEligibleLocation(rawLocation, {
            allowPalestine: true,
            allowMena: true,
            allowEmea: true,
            allowEmptyAsWorldwide: true,
          })
        ) {
          continue;
        }
        if (
          /\b(?:remote\s+us|us\s+only|latin\s+america\s+only)\b/i.test(`${title} ${rawLocation}`)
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
            source: JobSourceType.REMOTE_YEAH,
            url: entry.link,
            applicationUrl: applyUrl,
            location: geo.location || rawLocation,
            country: geo.country,
            remote: true,
            remoteScope: geo.remoteScope,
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

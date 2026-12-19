import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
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
import { resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

interface JobicyJobItem {
  id?: number | string;
  url?: string;
  jobTitle?: string;
  companyName?: string;
  jobIndustry?: string[];
  jobType?: string[];
  jobGeo?: string;
  jobLevel?: string;
  jobExcerpt?: string;
  jobDescription?: string;
  pubDate?: string;
}

interface JobicyApiResponse {
  jobs?: JobicyJobItem[];
}

/**
 * Collects remote tech jobs from Jobicy's public JSON API v2 (with RSS fallback),
 * preserving `jobGeo`, `jobLevel`, `jobIndustry`, and full `jobDescription`.
 */
export class JobicyJobSource extends BaseJobSource {
  public readonly type = JobSourceType.JOBICY;
  public readonly displayName = { ar: 'جوبيسي (Jobicy)', en: 'Jobicy' };
  private readonly apiUrl = 'https://jobicy.com/api/v2/remote-jobs?count=50&industry=dev';
  private readonly rssUrl = 'https://jobicy.com/feed/newjobs';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const response = await this.fetchWithTimeout(this.apiUrl, {
      headers: { Accept: 'application/json' },
    });

    if (response && response.ok) {
      const payload = (await response.json()) as JobicyApiResponse | null;
      if (payload && Array.isArray(payload.jobs)) {
        return this.mapApiItems(payload.jobs, query);
      }
    }

    const rssResponse = await this.fetchWithTimeout(this.rssUrl, {
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
    });
    if (!rssResponse || !rssResponse.ok) {
      return [];
    }

    const xml = await rssResponse.text();
    return this.mapRssFallback(xml, query);
  }

  private mapApiItems(items: JobicyJobItem[], query?: JobSearchQuery): Job[] {
    const now = new Date();
    const collected: Job[] = [];

    for (const item of items) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;

      const title = (item.jobTitle || '').trim();
      const listingUrl = (item.url || '').trim();
      if (!title || !listingUrl) continue;

      const rawDescription = item.jobDescription || item.jobExcerpt || '';
      const directAtsUrl = extractDirectAtsUrl(rawDescription);
      const applyUrl = directAtsUrl || listingUrl;
      if (isPaywalledOrMiddlemanUrl(applyUrl)) continue;

      const industries = Array.isArray(item.jobIndustry) ? item.jobIndustry.filter(Boolean) : [];
      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(`${title} ${rawDescription}`) ||
        !isAllowedTechCategory(industries.length > 0 ? industries : [title])
      ) {
        continue;
      }
      const searchable = `${title} ${item.companyName || ''} ${industries.join(' ')} ${item.jobGeo || ''} ${rawDescription}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      const geo = resolveGeoMetadata(item.jobGeo || 'Anywhere', true);
      const levelNote = item.jobLevel && item.jobLevel !== 'Any' ? `Level: ${item.jobLevel}. ` : '';
      const description = `${levelNote}${rawDescription}`.trim();

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company: item.companyName || 'Jobicy Employer',
          source: JobSourceType.JOBICY,
          url: listingUrl,
          applicationUrl: applyUrl,
          location: geo.location,
          country: geo.country,
          remote: true,
          remoteScope: geo.remoteScope,
          workType: WorkType.REMOTE,
          description,
          skills: industries,
          publishedAt: tryParsePublicationDate(item.pubDate, now) ?? now,
          now,
        }),
      );
    }

    return collected;
  }

  private mapRssFallback(xml: string, query?: JobSearchQuery): Job[] {
    const now = new Date();
    const collected: Job[] = [];

    for (const entry of parseRssOrAtomFeed(xml, now)) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const directAtsUrl = extractDirectAtsUrl(entry.description);
      const applyUrl = directAtsUrl || entry.link;
      if (isPaywalledOrMiddlemanUrl(applyUrl)) continue;

      if (
        isInvalidScrapedTitle(entry.title) ||
        isClosedOrExpiredListing(`${entry.title} ${entry.description}`) ||
        !isAllowedTechCategory(entry.categories.length > 0 ? entry.categories : [entry.title])
      ) {
        continue;
      }

      const searchable = `${entry.title} ${entry.categories.join(' ')} ${entry.description}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      const geo = resolveGeoMetadata(entry.location || 'Remote', true);
      collected.push(
        buildNormalizedScrapedJob({
          title: entry.title,
          company: entry.company || 'Jobicy Employer',
          source: JobSourceType.JOBICY,
          url: entry.link,
          applicationUrl: applyUrl,
          location: geo.location,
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

    return collected;
  }
}

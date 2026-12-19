import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { RemoteScope } from '../../../../shared/types/domain.types.js';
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
import { isGeoEligibleLocation, resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

interface HimalayasJobItem {
  title?: string;
  excerpt?: string;
  companyName?: string;
  employmentType?: string;
  minSalary?: number | null;
  maxSalary?: number | null;
  currency?: string | null;
  seniority?: string[];
  locationRestrictions?: string[];
  timezoneRestrictions?: number[];
  categories?: string[];
  parentCategories?: string[];
  description?: string;
  pubDate?: number | string;
  applicationLink?: string;
  guid?: string;
}

interface HimalayasApiResponse {
  jobs?: HimalayasJobItem[];
}

const ELIGIBLE_MENA_TIMEZONES = new Set([0, 1, 2, 3, 4]);

function hasEligibleTimezone(timezones?: number[]): boolean {
  if (!Array.isArray(timezones) || timezones.length === 0) return true;
  return timezones.some((tz) => ELIGIBLE_MENA_TIMEZONES.has(Math.round(tz)));
}

/**
 * Collects worldwide remote tech jobs from Himalayas (`/jobs/api` with `/jobs/rss` fallback),
 * filtering strictly by `locationRestrictions` and `timezoneRestrictions`.
 */
export class HimalayasJobSource extends BaseJobSource {
  public readonly type = JobSourceType.HIMALAYAS;
  public readonly displayName = { ar: 'هيمالايز (Himalayas)', en: 'Himalayas' };
  private readonly apiUrl = 'https://himalayas.app/jobs/api?worldwide=true&limit=100';
  private readonly rssUrl = 'https://himalayas.app/jobs/rss';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const response = await this.fetchWithTimeout(this.apiUrl, {
      headers: { Accept: 'application/json' },
    });

    if (response && response.ok) {
      const payload = (await response.json()) as HimalayasApiResponse | null;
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

  private mapApiItems(items: HimalayasJobItem[], query?: JobSearchQuery): Job[] {
    const now = new Date();
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    for (const item of items) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;

      const title = (item.title || '').trim();
      const rawUrl = (item.guid || item.applicationLink || '').trim();
      if (!title || !rawUrl || seenUrls.has(rawUrl)) continue;

      const restrictions = Array.isArray(item.locationRestrictions)
        ? item.locationRestrictions.filter(Boolean)
        : [];
      const rawLocation = restrictions.length > 0 ? restrictions.join(', ') : 'Worldwide';

      if (
        !isGeoEligibleLocation(rawLocation, {
          allowEmea: true,
          allowMena: true,
          allowPalestine: true,
          allowEmptyAsWorldwide: true,
        }) ||
        !hasEligibleTimezone(item.timezoneRestrictions)
      ) {
        continue;
      }

      const description = item.description || item.excerpt || '';
      const directAtsUrl = extractDirectAtsUrl(description);
      const applyUrl = directAtsUrl || item.applicationLink || rawUrl;
      if (isPaywalledOrMiddlemanUrl(applyUrl)) continue;

      const categories = [
        ...(Array.isArray(item.categories) ? item.categories : []),
        ...(Array.isArray(item.parentCategories) ? item.parentCategories : []),
      ];
      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(`${title} ${description}`) ||
        !isAllowedTechCategory(categories.length > 0 ? categories : [title])
      ) {
        continue;
      }
      const searchable = `${title} ${item.companyName || ''} ${categories.join(' ')} ${description}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      seenUrls.add(rawUrl);
      const geo =
        restrictions.length === 0
          ? { location: 'Remote (Worldwide)', remoteScope: RemoteScope.WORLDWIDE }
          : resolveGeoMetadata(rawLocation, true);

      const job = buildNormalizedScrapedJob({
        title,
        company: item.companyName || 'Himalayas Employer',
        source: JobSourceType.HIMALAYAS,
        url: rawUrl,
        applicationUrl: applyUrl,
        location: geo.location,
        country: geo.country,
        remote: true,
        remoteScope: geo.remoteScope,
        workType: WorkType.REMOTE,
        description,
        skills: categories,
        publishedAt: tryParsePublicationDate(item.pubDate, now) ?? now,
        now,
      });

      if (item.minSalary && item.minSalary > 0) job.salaryMin = item.minSalary;
      if (item.maxSalary && item.maxSalary > 0) job.salaryMax = item.maxSalary;
      if (item.currency) job.currency = item.currency;
      collected.push(job);
    }

    return collected;
  }

  private mapRssFallback(xml: string, query?: JobSearchQuery): Job[] {
    const now = new Date();
    const collected: Job[] = [];

    for (const entry of parseRssOrAtomFeed(xml, now)) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const locText = entry.location || entry.region || 'Worldwide';
      if (
        !isGeoEligibleLocation(locText, {
          allowEmea: true,
          allowMena: true,
          allowPalestine: true,
          allowEmptyAsWorldwide: true,
        })
      ) {
        continue;
      }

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

      const geo = resolveGeoMetadata(locText, true);
      collected.push(
        buildNormalizedScrapedJob({
          title: entry.title,
          company: entry.company || 'Himalayas Employer',
          source: JobSourceType.HIMALAYAS,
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

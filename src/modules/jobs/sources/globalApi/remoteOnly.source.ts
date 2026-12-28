import * as cheerio from 'cheerio';
import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
import { sanitizeSingleLine } from '../../sanitization/htmlSanitizer.js';
import {
  DEFAULT_MAX_JOBS_PER_SOURCE,
  extractHtmlListingDate,
} from '../core/paginatedSourceCollector.js';
import { extractJsonLdJobPostings } from '../core/jsonLdJobExtractor.js';
import {
  DEFAULT_SOURCE_MAX_AGE_MS,
  buildNormalizedScrapedJob,
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  matchesSearchQuery,
  resolveAbsoluteUrl,
} from '../core/regionalJobSupport.js';
import { isGeoEligibleLocation, resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const REMOTE_ONLY_FEEDS: ReadonlyArray<{ url: string; defaultLocation: string }> = [
  {
    url: 'https://remoteonly.io/remote-software-development-jobs',
    defaultLocation: 'Remote',
  },
  {
    url: 'https://remoteonly.io/remote-jobs-in-middle-east',
    defaultLocation: 'Middle East / MENA',
  },
];

/**
 * Scrapes RemoteOnly (`/remote-software-development-jobs` & `/remote-jobs-in-middle-east`),
 * filtering out non-software engineering, closed listings, and ineligible geo locks.
 */
export class RemoteOnlyJobSource extends BaseJobSource {
  public readonly type = JobSourceType.REMOTE_ONLY;
  public readonly displayName = { ar: 'ريموت أونلي (RemoteOnly)', en: 'RemoteOnly' };
  private readonly baseUrl = 'https://remoteonly.io';
  private readonly feeds: ReadonlyArray<{ url: string; defaultLocation: string }>;

  constructor(feeds: ReadonlyArray<{ url: string; defaultLocation: string }> = REMOTE_ONLY_FEEDS) {
    super();
    this.feeds = feeds;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const now = new Date();
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    const results = await Promise.allSettled(
      this.feeds.map(async (feed) => {
        const res = await this.fetchWithTimeout(feed.url, {
          headers: { Accept: 'text/html,application/xhtml+xml' },
        });
        if (!res || !res.ok) return [];
        const html = await res.text();
        return this.parseHtml(html, feed.defaultLocation, query, now);
      }),
    );

    for (const result of results) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      if (result.status !== 'fulfilled') continue;

      for (const job of result.value) {
        if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
        if (seenUrls.has(job.url)) continue;
        seenUrls.add(job.url);
        collected.push(job);
      }
    }

    return collected;
  }

  private isEligibleJob(
    title: string,
    rawLocation: string,
    statusText: string,
    category?: string,
  ): boolean {
    const hasValidCategory = !category || isAllowedTechCategory([category]);
    return (
      !isInvalidScrapedTitle(title) &&
      !isClosedOrExpiredListing(statusText) &&
      hasValidCategory &&
      isAllowedTechCategory([title]) &&
      isGeoEligibleLocation(rawLocation, {
        allowPalestine: true,
        allowMena: true,
        allowEmea: true,
        allowEmptyAsWorldwide: true,
      })
    );
  }

  private parseHtml(
    html: string,
    defaultLocation: string,
    query: JobSearchQuery | undefined,
    now: Date,
  ): Job[] {
    const jsonLd = extractJsonLdJobPostings(html, {
      source: JobSourceType.REMOTE_ONLY,
      baseUrl: this.baseUrl,
      fallbackCompany: 'RemoteOnly Employer',
      fallbackLocation: defaultLocation,
      defaultRemote: true,
      maxAgeMs: DEFAULT_SOURCE_MAX_AGE_MS,
      now,
    });

    if (jsonLd.items.length > 0) {
      return jsonLd.items
        .filter((job) =>
          this.isEligibleJob(
            job.title,
            job.location || defaultLocation,
            `${job.title} ${job.description || ''}`,
          ),
        )
        .filter((job) =>
          matchesSearchQuery(`${job.title} ${job.company} ${job.description || ''}`, query),
        )
        .slice(0, DEFAULT_MAX_JOBS_PER_SOURCE);
    }

    const $ = cheerio.load(html);
    const items: Job[] = [];

    for (const el of $('a[href^="/remote-jobs/"]').toArray()) {
      if (items.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const anchor = $(el);
      const card = anchor.parent();
      const rawAria = sanitizeSingleLine(anchor.attr('aria-label') || '').replace(
        /^View job:\s*/i,
        '',
      );
      const title = sanitizeSingleLine(
        rawAria || card.find('h2, h3, [class*="font-semibold"]').first().text() || anchor.text(),
      );
      const link = resolveAbsoluteUrl(anchor.attr('href'), this.baseUrl);
      if (!title || !link || isPaywalledOrMiddlemanUrl(link)) continue;

      const cardText = sanitizeSingleLine(card.text());
      const company = sanitizeSingleLine(card.find('p').first().text()) || 'RemoteOnly Employer';
      const rawLocation = defaultLocation;

      if (!this.isEligibleJob(title, rawLocation, cardText)) continue;
      if (!matchesSearchQuery(`${title} ${company} ${rawLocation} ${cardText}`, query)) continue;

      const geo = resolveGeoMetadata(rawLocation, true);
      items.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.REMOTE_ONLY,
          url: link,
          applicationUrl: link,
          location: geo.location || rawLocation,
          country: geo.country,
          remote: true,
          remoteScope: geo.remoteScope,
          workType: WorkType.REMOTE,
          description: cardText || `${title} at ${company}`,
          skills: query?.skills || [],
          publishedAt: extractHtmlListingDate($, card.get(0) ?? el, now) ?? now,
          now,
        }),
      );
    }

    return items;
  }
}

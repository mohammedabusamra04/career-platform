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

interface WorkingNomadsFeedConfig {
  url: string;
  defaultLocation: string;
}

const WORKING_NOMADS_FEEDS: readonly WorkingNomadsFeedConfig[] = [
  {
    url: 'https://www.workingnomads.com/remote-anywhere-jobs',
    defaultLocation: 'Anywhere',
  },
  {
    url: 'https://www.workingnomads.com/remote-middle-east-jobs',
    defaultLocation: 'Middle East / EMEA',
  },
];

/**
 * Scrapes geo-eligible remote listings from Working Nomads (`/remote-anywhere-jobs`
 * and `/remote-middle-east-jobs`), preserving `Anywhere` and `EMEA`/`Middle East` tags.
 */
export class WorkingNomadsJobSource extends BaseJobSource {
  public readonly type = JobSourceType.WORKING_NOMADS;
  public readonly displayName = { ar: 'ووركنج نومادز (Working Nomads)', en: 'Working Nomads' };
  private readonly baseUrl = 'https://www.workingnomads.com';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const now = new Date();
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    const results = await Promise.allSettled(
      WORKING_NOMADS_FEEDS.map(async (feed) => {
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

  private parseHtml(
    html: string,
    defaultLocation: string,
    query: JobSearchQuery | undefined,
    now: Date,
  ): Job[] {
    const jsonLd = extractJsonLdJobPostings(html, {
      source: JobSourceType.WORKING_NOMADS,
      baseUrl: this.baseUrl,
      fallbackCompany: 'Working Nomads Employer',
      fallbackLocation: defaultLocation,
      defaultRemote: true,
      maxAgeMs: DEFAULT_SOURCE_MAX_AGE_MS,
      now,
    });

    if (jsonLd.items.length > 0) {
      return jsonLd.items.filter((job) => {
        const loc = job.location || defaultLocation;
        return (
          !isInvalidScrapedTitle(job.title) &&
          !isClosedOrExpiredListing(`${job.title} ${job.description}`) &&
          isAllowedTechCategory([job.title]) &&
          isGeoEligibleLocation(loc, {
            allowEmea: true,
            allowMena: true,
            allowPalestine: true,
            allowEmptyAsWorldwide: true,
          }) &&
          matchesSearchQuery(`${job.title} ${job.company} ${job.description}`, query)
        );
      });
    }

    const $ = cheerio.load(html);
    const items: Job[] = [];
    const cards = $('.jobs-list .job-wrapper, .job-card, article.job, li.job-item').toArray();
    const nodes = cards.length > 0 ? cards : $('a[href*="/jobs/"]').toArray();

    for (const el of nodes) {
      const card = $(el);
      const titleEl = card.is('a')
        ? card
        : card.find('h2 a, h3 a, h4 a, a[href*="/jobs/"]').first();
      const title = sanitizeSingleLine(titleEl.text());
      const link = resolveAbsoluteUrl(titleEl.attr('href'), this.baseUrl);
      if (
        !title ||
        !link ||
        isPaywalledOrMiddlemanUrl(link) ||
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(card.text()) ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const company =
        sanitizeSingleLine(
          card.find('.company, .company-name, [class*="company"]').first().text(),
        ) || 'Working Nomads Employer';
      const rawLocation =
        sanitizeSingleLine(card.find('.location, .region, [class*="location"]').first().text()) ||
        defaultLocation;
      const snippet = sanitizeSingleLine(
        card.find('.job-description, .description, .summary, p').first().text(),
      );

      if (
        !isGeoEligibleLocation(rawLocation, {
          allowEmea: true,
          allowMena: true,
          allowPalestine: true,
          allowEmptyAsWorldwide: true,
        })
      ) {
        continue;
      }

      if (!matchesSearchQuery(`${title} ${company} ${rawLocation} ${snippet}`, query)) {
        continue;
      }

      const geo = resolveGeoMetadata(rawLocation, true);
      items.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.WORKING_NOMADS,
          url: link,
          location: geo.location,
          country: geo.country,
          remote: true,
          remoteScope: geo.remoteScope,
          workType: WorkType.REMOTE,
          description: snippet || `${title} at ${company} (${geo.location})`,
          skills: query?.skills || [],
          publishedAt: extractHtmlListingDate($, el, now) ?? now,
          now,
        }),
      );
    }

    return items;
  }
}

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

/**
 * Scrapes `https://dailyremote.com/remote-software-development-jobs`, strictly filtering
 * for `Worldwide` and `Palestine` locations while excluding US-locked or non-eligible listings.
 */
export class DailyRemoteJobSource extends BaseJobSource {
  public readonly type = JobSourceType.DAILY_REMOTE;
  public readonly displayName = { ar: 'ديلي ريموت (DailyRemote)', en: 'DailyRemote' };
  private readonly baseUrl = 'https://dailyremote.com';
  private readonly targetUrl = 'https://dailyremote.com/remote-software-development-jobs';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const response = await this.fetchWithTimeout(this.targetUrl, {
      headers: { Accept: 'text/html,application/xhtml+xml' },
    });
    if (!response || !response.ok) {
      return [];
    }

    const html = await response.text();
    return this.parseHtml(html, query);
  }

  private isEligibleListing(
    title: string,
    rawLocation: string | undefined,
    statusText: string,
  ): boolean {
    return (
      !isInvalidScrapedTitle(title) &&
      !isClosedOrExpiredListing(statusText) &&
      isAllowedTechCategory([title]) &&
      isGeoEligibleLocation(rawLocation, {
        allowPalestine: true,
        allowEmea: false,
        allowMena: false,
        allowEmptyAsWorldwide: false,
      })
    );
  }

  private parseHtml(html: string, query?: JobSearchQuery): Job[] {
    const now = new Date();
    const jsonLd = extractJsonLdJobPostings(html, {
      source: JobSourceType.DAILY_REMOTE,
      baseUrl: this.baseUrl,
      fallbackCompany: 'DailyRemote Employer',
      fallbackLocation: '',
      defaultRemote: true,
      maxAgeMs: DEFAULT_SOURCE_MAX_AGE_MS,
      now,
    });

    if (jsonLd.items.length > 0) {
      return jsonLd.items
        .filter((job) =>
          this.isEligibleListing(job.title, job.location, `${job.title} ${job.description || ''}`),
        )
        .filter((job) =>
          matchesSearchQuery(`${job.title} ${job.company} ${job.description}`, query),
        )
        .slice(0, DEFAULT_MAX_JOBS_PER_SOURCE);
    }

    const $ = cheerio.load(html);
    const collected: Job[] = [];
    const seenUrls = new Set<string>();
    const cards = $('article.card, .job-card, .card, article.job').toArray();
    const nodes = cards.length > 0 ? cards : $('a[href*="/remote-job/"]').toArray();

    for (const el of nodes) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const card = $(el);
      const titleEl = card.is('a')
        ? card
        : card.find('h2 a, h3 a, .job-title a, a[href*="/remote-job/"]').first();
      const title = sanitizeSingleLine(titleEl.text());
      const link = resolveAbsoluteUrl(titleEl.attr('href'), this.baseUrl);
      if (!title || !link || seenUrls.has(link) || isPaywalledOrMiddlemanUrl(link)) continue;

      const rawLocation = sanitizeSingleLine(
        card.find('.location, .job-location, .card-location, [class*="location"]').first().text(),
      );

      if (!this.isEligibleListing(title, rawLocation, card.text())) {
        continue;
      }

      const company =
        sanitizeSingleLine(
          card.find('.company-name, .company, [class*="company"]').first().text(),
        ) || 'DailyRemote Employer';
      const snippet = sanitizeSingleLine(
        card.find('.job-description, .description, .excerpt, p').first().text(),
      );

      if (!matchesSearchQuery(`${title} ${company} ${rawLocation} ${snippet}`, query)) {
        continue;
      }

      seenUrls.add(link);
      const geo = resolveGeoMetadata(rawLocation, true);

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.DAILY_REMOTE,
          url: link,
          location: geo.location,
          country: geo.country,
          remote: true,
          remoteScope: geo.remoteScope,
          workType: WorkType.REMOTE,
          description: snippet || `${title} at ${company} in ${geo.location}`,
          skills: query?.skills || [],
          publishedAt: extractHtmlListingDate($, el, now) ?? now,
          now,
        }),
      );
    }

    return collected;
  }
}

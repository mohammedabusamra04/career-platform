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
  REMOTE_HINT_RE,
  buildNormalizedScrapedJob,
  isClosedOrExpiredListing,
  isPaywalledOrMiddlemanUrl,
  isAllowedTechCategory,
  isInvalidScrapedTitle,
  matchesSearchQuery,
  resolveAbsoluteUrl,
} from '../core/regionalJobSupport.js';
import { normalizeLocation } from '../../sanitization/locationNormalizer.js';

const NAV_PATH_RE = /\/jobs\/?(?:post|create|new)?\/?$/i;

/**
 * Scrapes `https://brightgaza.com/jobs` for Palestinian remote tech opportunities.
 */
export class BrightGazaJobSource extends BaseJobSource {
  public readonly type = JobSourceType.BRIGHT_GAZA;
  public readonly displayName = { ar: 'برايت غزة (BrightGaza)', en: 'BrightGaza' };
  private readonly baseUrl = 'https://brightgaza.com';
  private readonly targetUrl = 'https://brightgaza.com/jobs';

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

  private parseHtml(html: string, query?: JobSearchQuery): Job[] {
    const now = new Date();
    const jsonLd = extractJsonLdJobPostings(html, {
      source: JobSourceType.BRIGHT_GAZA,
      baseUrl: this.baseUrl,
      fallbackCompany: 'BrightGaza Employer',
      fallbackLocation: 'Gaza, Palestine',
      defaultRemote: true,
      maxAgeMs: DEFAULT_SOURCE_MAX_AGE_MS,
      now,
    });

    if (jsonLd.items.length > 0) {
      return jsonLd.items
        .map((job) => ({ ...job, country: job.country || 'PS' }))
        .filter(
          (job) =>
            !isInvalidScrapedTitle(job.title) &&
            !isClosedOrExpiredListing(`${job.title} ${job.description}`) &&
            isAllowedTechCategory([job.title]) &&
            matchesSearchQuery(`${job.title} ${job.company} ${job.description}`, query),
        )
        .slice(0, DEFAULT_MAX_JOBS_PER_SOURCE);
    }

    const $ = cheerio.load(html);
    const collected: Job[] = [];
    const seenUrls = new Set<string>();
    const cards = $('.job-card, .job-item, .job-listing, article.job, .card').toArray();
    const nodes = cards.length > 0 ? cards : $('a[href*="/jobs/"]').toArray();

    for (const el of nodes) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const card = $(el);
      const titleEl = card.is('a')
        ? card
        : card.find('h2 a, h3 a, .job-title a, a[href*="/jobs/"]').first();
      const rawHref = titleEl.attr('href');
      const link = resolveAbsoluteUrl(rawHref, this.baseUrl);
      const title = sanitizeSingleLine(
        titleEl.text() || card.find('h2, h3, .job-title').first().text(),
      );

      if (
        !title ||
        !link ||
        NAV_PATH_RE.test(link) ||
        seenUrls.has(link) ||
        isPaywalledOrMiddlemanUrl(link)
      ) {
        continue;
      }
      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(card.text()) ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const company =
        sanitizeSingleLine(
          card.find('.company, .company-name, [class*="company"]').first().text(),
        ) || 'BrightGaza Employer';
      const location =
        sanitizeSingleLine(card.find('.location, [class*="location"]').first().text()) ||
        'Gaza, Palestine';
      const snippet = sanitizeSingleLine(
        card.find('.description, .job-description, p').first().text(),
      );

      if (!matchesSearchQuery(`${title} ${company} ${location} ${snippet}`, query)) {
        continue;
      }

      seenUrls.add(link);
      const isRemote = REMOTE_HINT_RE.test(`${title} ${location} ${snippet}`) || true;
      const loc = normalizeLocation(location, isRemote);

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.BRIGHT_GAZA,
          url: link,
          location,
          country: loc.country || 'PS',
          remote: isRemote,
          workType: isRemote ? WorkType.REMOTE : WorkType.ON_SITE,
          description: snippet || `${title} at ${company} in ${location}`,
          skills: query?.skills || [],
          publishedAt: extractHtmlListingDate($, el, now) ?? now,
          now,
        }),
      );
    }

    return collected;
  }
}

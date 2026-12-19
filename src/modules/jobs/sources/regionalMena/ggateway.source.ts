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
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  matchesSearchQuery,
  resolveAbsoluteUrl,
} from '../core/regionalJobSupport.js';
import { normalizeLocation } from '../../sanitization/locationNormalizer.js';

const SKIP_HREF_RE = /^#|\/(?:ar\/%d9%81%d8%b1%d8%b5|ar\/فرص-العمل|careers\/?$|jobs\/?$)/i;

/**
 * Scrapes `https://ggateway.tech/ar/%D9%81%D8%B1%D8%B5-%D8%A7%D9%84%D8%B9%D9%85%D9%84/`
 * for Palestinian remote tech roles.
 */
export class GGatewayJobSource extends BaseJobSource {
  public readonly type = JobSourceType.GGATEWAY;
  public readonly displayName = { ar: 'جي جيتواي (GGateway)', en: 'GGateway' };
  private readonly baseUrl = 'https://ggateway.tech';
  private readonly targetUrl =
    'https://ggateway.tech/ar/%D9%81%D8%B1%D8%B5-%D8%A7%D9%84%D8%B9%D9%85%D9%84/';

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
      source: JobSourceType.GGATEWAY,
      baseUrl: this.baseUrl,
      fallbackCompany: 'GGateway',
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
    const cards = $(
      '.job-card, .opportunity-card, article.job, .elementor-post, article[class*="post"]',
    ).toArray();
    const nodes =
      cards.length > 0
        ? cards
        : $('a[href*="/job"], a[href*="/career"], a[href*="/opportunit"]').toArray();

    for (const el of nodes) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const card = $(el);
      const titleEl = card.is('a')
        ? card
        : card.find('h2 a, h3 a, .elementor-post__title a, a').first();
      const rawHref = titleEl.attr('href');
      const link = resolveAbsoluteUrl(rawHref, this.baseUrl);
      const title = sanitizeSingleLine(
        titleEl.text() || card.find('h2, h3, .job-title').first().text(),
      );

      if (
        !title ||
        !link ||
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(card.text()) ||
        !isAllowedTechCategory([title]) ||
        SKIP_HREF_RE.test(rawHref || '') ||
        seenUrls.has(link) ||
        isPaywalledOrMiddlemanUrl(link)
      ) {
        continue;
      }

      const company =
        sanitizeSingleLine(
          card.find('.company, .company-name, [class*="company"]').first().text(),
        ) || 'GGateway';
      const location =
        sanitizeSingleLine(card.find('.location, [class*="location"]').first().text()) ||
        'Gaza, Palestine';
      const snippet = sanitizeSingleLine(
        card.find('.elementor-post__excerpt, .description, .job-description, p').first().text(),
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
          source: JobSourceType.GGATEWAY,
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

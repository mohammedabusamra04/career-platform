import * as cheerio from 'cheerio';
import type { Job, JobSearchQuery } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { BaseJobSource } from '../core/base.source.js';
import { WorkType } from '../../../../shared/types/job.js';
import logger from '../../../../shared/utils/logger.js';
import {
  isClosedOrExpiredListing,
  isExcludedNonTechTitle,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
} from '../core/regionalJobSupport.js';
import {
  DEFAULT_HTML_HEADERS,
  DEFAULT_MAX_JOBS_PER_SOURCE,
  DEFAULT_MAX_PAGES_PER_QUERY,
  buildPaginatedJob,
  collectPaginatedItems,
  extractHtmlListingDate,
  fetchHtmlPage,
  isListingOlderThan,
  logZeroYieldHtml,
  type PageParseResult,
} from '../core/paginatedSourceCollector.js';

/**
 * Scrapes Baaeed.com (Hsoub's dedicated Arabic remote jobs platform)
 * via `/categories/remote-programming-jobs` across paginated pages and all 10 specializations.
 */
export class BaeedJobSource extends BaseJobSource {
  public readonly type = JobSourceType.BAEED;
  public readonly displayName = { ar: 'بعيد (Baeed)', en: 'Baeed' };
  private readonly baseUrl = 'https://baaeed.com';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: (searchQuery, page) => {
        const keyword = searchQuery.jobTitle.trim();
        const categoryUrl = `${this.baseUrl}/categories/remote-programming-jobs`;
        const basePath = keyword ? `${categoryUrl}?q=${encodeURIComponent(keyword)}` : categoryUrl;
        const separator = basePath.includes('?') ? '&' : '?';
        const url = page > 1 ? `${basePath}${separator}page=${page}` : basePath;

        return fetchHtmlPage(
          'BaeedJobSource',
          url,
          { ...this.defaultHeaders, Accept: DEFAULT_HTML_HEADERS.Accept },
          this.defaultTimeoutMs,
        );
      },
      parsePage: (html, searchQuery, context) => this.parsePage(html, searchQuery, context),
    });
  }

  private parsePage(
    rawPayload: string,
    query: JobSearchQuery,
    context: { maxAgeMs: number; now: Date },
  ): PageParseResult<Job> {
    const html = this.unwrapHtmlPayload(rawPayload);
    const $ = cheerio.load(html);
    const items: Job[] = [];
    let reachedStaleCutoff = false;

    const cards = $(
      'tr:has(td.baaeed-list__item--details), .job-item, .job-card, article.job, li.job-item',
    ).toArray();

    for (const el of cards) {
      const explicitDate = extractHtmlListingDate($, el, context.now);
      if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
        reachedStaleCutoff = true;
        break;
      }

      const titleEl = $(el)
        .find(
          'h3.card-title a, h2 a, h3 a, a.job-link, a[href*="/remote-jobs/"], a[href*="/jobs/"]',
        )
        .first();
      const title = this.normalizeText(titleEl.text());
      let link = titleEl.attr('href');
      if (!title || !link) continue;

      if (!link.startsWith('http')) {
        link = `${this.baseUrl}${link.startsWith('/') ? '' : '/'}${link}`;
      }
      if (
        isPaywalledOrMiddlemanUrl(link) ||
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing($(el).text()) ||
        isExcludedNonTechTitle(title)
      ) {
        continue;
      }

      const company =
        this.normalizeText(
          $(el)
            .find(
              '.baaeed-list__meta-items a[href*="/companies/"], .company-name a, .company-name, .company-title, a[href*="/companies/"], span[class*="company"]',
            )
            .first()
            .text(),
        ) || 'شركة في بعيد';

      const description =
        this.normalizeText(
          $(el)
            .find('.card-brief a, .card-brief, .job-snippet, .description, p, .job-desc')
            .first()
            .text(),
        ) || `${title} - وظيفة عن بعد عبر منصة بعيد`;

      items.push(
        buildPaginatedJob({
          title,
          company,
          source: JobSourceType.BAEED,
          link,
          location: 'عن بعد (الوطن العربي)',
          description,
          isRemote: true,
          publishedAt: explicitDate ?? context.now,
          scrapedAt: context.now,
          query: { ...query, workType: WorkType.REMOTE },
        }),
      );
    }

    if (items.length === 0 && !reachedStaleCutoff && html.trim().length > 0) {
      logZeroYieldHtml('BaeedJobSource', html.length);
    }

    return { items, reachedStaleCutoff };
  }

  /** Unwraps Hsoub JSON `{ collection: [{ rendered }] }` responses if returned instead of HTML. */
  private unwrapHtmlPayload(rawPayload: string): string {
    if (!rawPayload.trimStart().startsWith('{')) {
      return rawPayload;
    }
    try {
      const parsed = JSON.parse(rawPayload) as { collection?: Array<{ rendered?: string }> };
      if (Array.isArray(parsed.collection)) {
        return parsed.collection.map((entry) => entry.rendered ?? '').join('\n');
      }
    } catch (err: unknown) {
      logger.warn(
        `[BaeedJobSource] JSON unwrap error (htmlLength=${rawPayload.length}): ${(err as Error).message}`,
      );
    }
    return rawPayload;
  }

  /** Collapses HTML line-wraps and repeated whitespace from scraped DOM text. */
  private normalizeText(raw: string): string {
    return raw.replace(/\s+/g, ' ').trim();
  }
}

import * as cheerio from 'cheerio';
import type { Job, JobSearchQuery } from '../job.types.js';
import { JobSourceType } from '../job.types.js';
import { BaseJobSource } from './base.source.js';
import { ExperienceLevel, WorkType } from '../../../shared/types/job.js';
import {
  DEFAULT_MAX_JOBS_PER_SOURCE,
  DEFAULT_MAX_PAGES_PER_QUERY,
  collectPaginatedItems,
  extractHtmlListingDate,
  fetchHtmlPage,
  isListingOlderThan,
  type PageParseResult,
} from './paginatedSourceCollector.js';

/**
 * Scrapes Baeed.com (Hsoub's dedicated Arabic remote jobs platform)
 * across paginated pages and all 10 specializations.
 */
export class BaeedJobSource extends BaseJobSource {
  public readonly type = JobSourceType.BAEED;
  public readonly displayName = { ar: 'بعيد (Baeed)', en: 'Baeed' };
  private readonly baseUrl = 'https://baeed.com';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: (searchQuery, page) => {
        const keyword = searchQuery.jobTitle.trim();
        const basePath = keyword
          ? `${this.baseUrl}/jobs?q=${encodeURIComponent(keyword)}`
          : `${this.baseUrl}/jobs`;
        const separator = basePath.includes('?') ? '&' : '?';
        const url = page > 1 ? `${basePath}${separator}page=${page}` : basePath;

        return fetchHtmlPage('BaeedJobSource', url, this.defaultHeaders, this.defaultTimeoutMs);
      },
      parsePage: (html, searchQuery, context) => this.parsePage(html, searchQuery, context),
    });
  }

  private parsePage(
    html: string,
    query: JobSearchQuery,
    context: { maxAgeMs: number; now: Date },
  ): PageParseResult<Job> {
    const $ = cheerio.load(html);
    const items: Job[] = [];
    let reachedStaleCutoff = false;

    for (const el of $('.job-item, .job-card, article.job, li.job-item').toArray()) {
      const explicitDate = extractHtmlListingDate($, el, context.now);
      if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
        reachedStaleCutoff = true;
        break;
      }

      const titleEl = $(el).find('h2 a, h3 a, a.job-link, a[href*="/jobs/"]').first();
      const title = this.normalizeText(titleEl.text());
      let link = titleEl.attr('href');

      if (!title || !link) {
        continue;
      }

      if (!link.startsWith('http')) {
        link = `${this.baseUrl}${link.startsWith('/') ? '' : '/'}${link}`;
      }

      const company =
        this.normalizeText(
          $(el)
            .find(
              '.company-name a, .company-name, .company-title, a[href*="/companies/"], span[class*="company"]',
            )
            .first()
            .text(),
        ) || 'شركة في بعيد';

      const description =
        this.normalizeText($(el).find('.job-snippet, .description, p, .job-desc').first().text()) ||
        `${title} - وظيفة عن بعد عبر منصة بعيد`;
      const publishedAt = explicitDate ?? context.now;

      items.push({
        title,
        company,
        source: JobSourceType.BAEED,
        applicationUrl: link,
        url: link,
        location: 'عن بعد (الوطن العربي)',
        country: undefined,
        remote: true,
        workType: WorkType.REMOTE,
        experienceLevel: ExperienceLevel.UNKNOWN,
        description,
        skills: query.skills || [],
        publicationDate: publishedAt,
        publishedAt,
        scrapedAt: context.now,
      });
    }

    return { items, reachedStaleCutoff };
  }

  /** Collapses HTML line-wraps and repeated whitespace from scraped DOM text. */
  private normalizeText(raw: string): string {
    return raw.replace(/\s+/g, ' ').trim();
  }
}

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
 * Scrapes Naukrigulf.com (GCC / Gulf region) across paginated pages and all 10 specializations.
 * Covers Saudi Arabia, UAE, Qatar, Kuwait, Bahrain, and Oman.
 */
export class NaukrigulfJobSource extends BaseJobSource {
  public readonly type = JobSourceType.NARIGULF;
  public readonly displayName = { ar: 'نوكري جلف (Naukrigulf)', en: 'Naukrigulf' };
  private readonly baseUrl = 'https://www.naukrigulf.com';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: (searchQuery, page) => {
        const keyword = searchQuery.jobTitle.trim();
        const basePath = keyword
          ? `${this.baseUrl}/${encodeURIComponent(keyword)}-jobs`
          : `${this.baseUrl}/jobs-in-gulf`;
        const url = page > 1 ? `${basePath}?page=${page}` : basePath;

        return fetchHtmlPage(
          'NaukrigulfJobSource',
          url,
          this.defaultHeaders,
          this.defaultTimeoutMs,
        );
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

    for (const el of $('article.ng-job-tuple, .job-tuple').toArray()) {
      const explicitDate = extractHtmlListingDate($, el, context.now);
      if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
        reachedStaleCutoff = true;
        break;
      }

      const titleEl = $(el)
        .find('a.title, a.job-title-link, h2.title a, h2 a, a[href*="job-listings"]')
        .first();
      const title = titleEl.text().trim();
      let link = titleEl.attr('href');

      if (!title || !link) {
        continue;
      }

      if (!link.startsWith('http')) {
        link = `${this.baseUrl}${link.startsWith('/') ? '' : '/'}${link}`;
      }

      const company =
        $(el)
          .find('.company-name, .org-name, a[class*="company"], span[class*="company"]')
          .first()
          .text()
          .trim() || 'Gulf Employer';

      const location =
        $(el).find('.location, .loc, span[class*="loc"], .exp-loc').first().text().trim() ||
        query.location ||
        'Gulf Region / Middle East';

      const description =
        $(el).find('.job-desc, .desc, p, .snippet').first().text().trim() ||
        `${title} at ${company} in ${location}`;

      const isRemote =
        query.workType === WorkType.REMOTE ||
        /remote|عن بعد/i.test(`${title} ${location} ${description}`);
      const publishedAt = explicitDate ?? context.now;

      items.push({
        title,
        company,
        source: JobSourceType.NARIGULF,
        applicationUrl: link,
        url: link,
        location,
        country: undefined,
        remote: isRemote,
        workType: isRemote ? WorkType.REMOTE : query.workType || WorkType.ON_SITE,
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
}

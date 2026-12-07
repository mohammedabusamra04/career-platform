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
 * Scrapes Wuzzuf search results across paginated pages and all 10 specializations.
 * Selectors adapted from Daily_Jobs_Bot tools/wuzzufJobs.js.
 */
export class WuzzufJobSource extends BaseJobSource {
  public readonly type = JobSourceType.WUZZUF;
  public readonly displayName = { ar: 'وظف (Wuzzuf)', en: 'Wuzzuf' };

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: (searchQuery, page) => {
        const baseUrl = `https://wuzzuf.net/search/jobs/?q=${encodeURIComponent(searchQuery.jobTitle.trim())}`;
        const url = page > 1 ? `${baseUrl}&start=${page - 1}` : baseUrl;
        return fetchHtmlPage('WuzzufJobSource', url, this.defaultHeaders, this.defaultTimeoutMs);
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

    for (const el of $('div.css-1gatmva, div[class*="job"], .css-1lh32fc').toArray()) {
      const explicitDate = extractHtmlListingDate($, el, context.now);
      if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
        reachedStaleCutoff = true;
        break;
      }

      const titleEl = $(el).find('h2 a, a.css-o171kl, a[class*="title"]').first();
      const title = titleEl.text().trim();
      let link = titleEl.attr('href');
      if (link && !link.startsWith('http')) {
        link = `https://wuzzuf.net${link}`;
      }

      const company =
        $(el).find('a.css-ipsyv7, a[class*="company"], .css-d7j1kk').first().text().trim() ||
        'Wuzzuf Employer';

      const location =
        $(el).find('span.css-5wys0k, span[class*="location"]').first().text().trim() ||
        query.location ||
        'Egypt';

      if (!title || !link) {
        continue;
      }

      const isRemote =
        query.workType === WorkType.REMOTE || /remote|عن بعد/i.test(`${title} ${location}`);
      const publishedAt = explicitDate ?? context.now;

      items.push({
        title,
        company,
        source: JobSourceType.WUZZUF,
        applicationUrl: link,
        url: link,
        location,
        country: undefined,
        remote: isRemote,
        workType: isRemote ? WorkType.REMOTE : query.workType || WorkType.ON_SITE,
        experienceLevel: ExperienceLevel.UNKNOWN,
        description: `${title} at ${company} in ${location}`,
        skills: query.skills || [],
        publicationDate: publishedAt,
        publishedAt,
        scrapedAt: context.now,
      });
    }

    return { items, reachedStaleCutoff };
  }
}

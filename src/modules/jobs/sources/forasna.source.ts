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
 * Scrapes Forasna search results across paginated pages and all 10 specializations.
 * Selectors adapted from Daily_Jobs_Bot tools/forasnaJobs.js.
 */
export class ForasnaJobSource extends BaseJobSource {
  public readonly type = JobSourceType.FORASNA;
  public readonly displayName = { ar: 'فرصنا (Forasna)', en: 'Forasna' };

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: (searchQuery, page) => {
        const baseUrl = `https://forasna.com/jobs/search?q=${encodeURIComponent(searchQuery.jobTitle.trim())}`;
        const url = page > 1 ? `${baseUrl}&page=${page}` : baseUrl;
        return fetchHtmlPage('ForasnaJobSource', url, this.defaultHeaders, this.defaultTimeoutMs);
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

    for (const el of $('.job-card, .job-item, div[class*="job-listing"]').toArray()) {
      const explicitDate = extractHtmlListingDate($, el, context.now);
      if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
        reachedStaleCutoff = true;
        break;
      }

      const titleEl = $(el).find('h2 a, h3 a, a[class*="title"]').first();
      const title = titleEl.text().trim();
      let link = titleEl.attr('href');
      if (link && !link.startsWith('http')) {
        link = `https://forasna.com${link}`;
      }

      const company =
        $(el).find('[class*="company"], .employer-name').first().text().trim() || 'فرصنا Employer';

      const location =
        $(el).find('[class*="location"]').first().text().trim() || query.location || 'Egypt';

      if (!title || !link) {
        continue;
      }

      const isRemote =
        query.workType === WorkType.REMOTE || /remote|عن بعد/i.test(`${title} ${location}`);
      const publishedAt = explicitDate ?? context.now;

      items.push({
        title,
        company,
        source: JobSourceType.FORASNA,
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

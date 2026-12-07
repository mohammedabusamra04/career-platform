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
 * Scrapes Bayt.com job listings across paginated pages and all 10 specializations.
 * Selectors adapted from Daily_Jobs_Bot tools/baytJobs.js.
 */
export class BaytJobSource extends BaseJobSource {
  public readonly type = JobSourceType.BAYT;
  public readonly displayName = { ar: 'بيت.كوم (Bayt)', en: 'Bayt' };

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: (searchQuery, page) => {
        const baseUrl = `https://www.bayt.com/en/jobs/?q=${encodeURIComponent(searchQuery.jobTitle.trim())}`;
        const url = page > 1 ? `${baseUrl}&page=${page}` : baseUrl;
        return fetchHtmlPage('BaytJobSource', url, this.defaultHeaders, this.defaultTimeoutMs);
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

    for (const el of $('li[data-js-job], .has-pointer-d').toArray()) {
      const explicitDate = extractHtmlListingDate($, el, context.now);
      if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
        reachedStaleCutoff = true;
        break;
      }

      const titleEl = $(el).find('h2 a, a[data-js-aid="jobID"]').first();
      const title = titleEl.text().trim();
      let link = titleEl.attr('href');
      if (link && !link.startsWith('http')) {
        link = `https://www.bayt.com${link}`;
      }

      const company =
        $(el).find('.t-nowrap.p10l a, b.t-nowrap, b[class*="company"]').first().text().trim() ||
        'Bayt Employer';

      const location =
        $(el).find('.t-mute.t-small, span.t-mute').first().text().trim() ||
        query.location ||
        'Middle East';

      if (!title || !link) {
        continue;
      }

      const isRemote =
        query.workType === WorkType.REMOTE || /remote|عن بعد/i.test(`${title} ${location}`);
      const publishedAt = explicitDate ?? context.now;

      items.push({
        title,
        company,
        source: JobSourceType.BAYT,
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

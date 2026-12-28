import * as cheerio from 'cheerio';

import type { Job, JobSearchQuery } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { BaseJobSource } from '../core/base.source.js';
import { ExperienceLevel, WorkType } from '../../../../shared/types/job.js';
import {
  collectPaginatedItems,
  extractHtmlListingDate,
  fetchHtmlPage,
  isListingOlderThan,
  type PageParseResult,
} from '../core/paginatedSourceCollector.js';
import {
  isClosedOrExpiredListing,
  isExcludedNonTechTitle,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  resolveWorkMode,
} from '../core/regionalJobSupport.js';

/**
 * Scrapes Tanqeeb (MENA/Arabic job search engine) across paginated pages and all 10 specializations.
 */
export class TanqeebJobSource extends BaseJobSource {
  public readonly type = JobSourceType.TANQEEB;
  public readonly displayName = { ar: 'تنقيب (Tanqeeb)', en: 'Tanqeeb' };

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs: 40,
      maxPages: 2,
      fetchPage: (searchQuery, page) => {
        const baseUrl = `https://www.tanqeeb.com/en/jobs/search?keywords=${encodeURIComponent(searchQuery.jobTitle.trim())}`;
        const url = page > 1 ? `${baseUrl}&page=${page}` : baseUrl;
        return fetchHtmlPage('TanqeebJobSource', url, this.defaultHeaders, this.defaultTimeoutMs);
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
    const seenUrls = new Set<string>();
    let reachedStaleCutoff = false;

    for (const el of $('.card-list-item, .job-listing, .card-item, article').toArray()) {
      const explicitDate = extractHtmlListingDate($, el, context.now);
      if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
        reachedStaleCutoff = true;
        break;
      }

      const titleEl = $(el)
        .find(
          '.search-job-title a, h2 a, .card-title a, a[href*=".html"], a[href*="/jobs/"], a[href*="/job/"]',
        )
        .first();
      const title = titleEl.text().trim();
      let link = titleEl.attr('href');

      if (!title || !link) {
        continue;
      }

      // Filter out non-job navigation links, category pages, search filters, and share URLs
      const isNavOrCategory =
        /job_list|with-salaries|search\?|create_job|create_widget|change_lang|order_by|sharer|\/s\/jobs\//i.test(
          link,
        );
      const isNavTitle =
        /^(manage my jobs|reset filter|jobs with salaries|add job|العربية|most recent|relevance)$/i.test(
          title,
        );
      if (isNavOrCategory || isNavTitle) {
        continue;
      }

      if (!link.startsWith('http')) {
        link = `https://www.tanqeeb.com${link.startsWith('/') ? '' : '/'}${link}`;
      }

      if (
        seenUrls.has(link) ||
        isPaywalledOrMiddlemanUrl(link) ||
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing($(el).text()) ||
        isExcludedNonTechTitle(title)
      ) {
        continue;
      }
      seenUrls.add(link);

      const company =
        $(el)
          .find(
            '.search-job-company-name, .card-company, .company, span[class*="company"], .t-company',
          )
          .first()
          .text()
          .trim() || 'Tanqeeb Employer';

      const location =
        $(el)
          .find(
            '.search-job-workplace-location, .card-location, .location, span[class*="location"], .t-location',
          )
          .first()
          .text()
          .trim() ||
        query.location ||
        'Middle East';

      const description =
        $(el).find('.job-card-description-source, .card-desc, p, .snippet').first().text().trim() ||
        `${title} at ${company} in ${location}`;

      const workType = resolveWorkMode(`${title} ${location} ${description}`, {
        remote: /remote|عن بعد/i.test(`${title} ${location} ${description}`),
      });
      const isRemote = workType === WorkType.REMOTE;
      const publishedAt = explicitDate ?? context.now;

      items.push({
        title,
        company,
        source: JobSourceType.TANQEEB,
        applicationUrl: link,
        url: link,
        location,
        country: undefined,
        remote: isRemote,
        workType,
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

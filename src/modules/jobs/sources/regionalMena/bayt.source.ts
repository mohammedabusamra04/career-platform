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
  isInternshipQuery,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  mergeUniqueJobsByUrl,
  resolveWorkMode,
} from '../core/regionalJobSupport.js';

export const BAYT_INTERNSHIP_FEED_URLS: readonly string[] = [
  'https://www.bayt.com/en/jobs/remote-internship-jobs/',
  'https://www.bayt.com/en/jobs/software-development-intern-jobs/',
];

export const BAYT_TECH_CATEGORY_URLS: readonly string[] = [
  'https://www.bayt.com/en/international/jobs/software-engineer-jobs/',
  'https://www.bayt.com/en/international/jobs/software-developer-remote-jobs/',
  'https://www.bayt.com/en/international/jobs/devops-jobs/',
  'https://www.bayt.com/en/international/jobs/ui-ux-jobs/',
  'https://www.bayt.com/en/international/jobs/qa-engineer-jobs/',
  'https://www.bayt.com/en/international/jobs/cyber-security-jobs/',
  'https://www.bayt.com/en/international/jobs/data-engineer-jobs/',
  'https://www.bayt.com/en/international/jobs/data-analyst-jobs/',
  'https://www.bayt.com/en/international/jobs/artificial-intelligence-data-science-jobs/',
];

/**
 * Scrapes Bayt.com job listings across paginated pages, all 10 specializations,
 * and dedicated free internship feeds (zero-paywall).
 */
export class BaytJobSource extends BaseJobSource {
  public readonly type = JobSourceType.BAYT;
  public readonly displayName = { ar: 'بيت.كوم (Bayt)', en: 'Bayt' };

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const wantsInternships = isInternshipQuery(query);
    const isBackgroundCycle = !query?.jobTitle?.trim();

    if (wantsInternships) {
      return this.fetchInternshipFeeds(query);
    }

    const primaryJobs: Job[] = [];
    const seenUrls = new Set<string>();

    const categoryResults = await Promise.allSettled(
      BAYT_TECH_CATEGORY_URLS.map((categoryUrl) =>
        collectPaginatedItems<Job>({
          query,
          maxJobs: 20,
          maxPages: 1,
          fetchPage: (_searchQuery, page) => {
            const url = page > 1 ? `${categoryUrl}?page=${page}` : categoryUrl;
            return fetchHtmlPage('BaytJobSource', url, this.defaultHeaders, this.defaultTimeoutMs);
          },
          parsePage: (html, searchQuery, context) => this.parsePage(html, searchQuery, context),
        }),
      ),
    );

    for (const result of categoryResults) {
      if (result.status !== 'fulfilled') continue;
      for (const job of result.value) {
        if (!seenUrls.has(job.url)) {
          seenUrls.add(job.url);
          primaryJobs.push(job);
        }
      }
    }

    if (!isBackgroundCycle) {
      return primaryJobs;
    }

    const internJobs = await this.fetchInternshipFeeds(query);
    return mergeUniqueJobsByUrl(primaryJobs, internJobs);
  }

  private async fetchInternshipFeeds(query?: JobSearchQuery): Promise<Job[]> {
    const collected: Job[] = [];
    const seenUrls = new Set<string>();
    const baseQuery: JobSearchQuery = {
      jobTitle: query?.jobTitle?.trim() || 'internship',
      workType: query?.workType,
      experienceLevel: query?.experienceLevel,
      location: query?.location,
      skills: query?.skills,
    };

    for (const feedUrl of BAYT_INTERNSHIP_FEED_URLS) {
      const feedJobs = await collectPaginatedItems<Job>({
        query: baseQuery,
        maxJobs: 25,
        maxPages: 2,
        fetchPage: (_sq, page) => {
          const url = page > 1 ? `${feedUrl}?page=${page}` : feedUrl;
          return fetchHtmlPage('BaytJobSource', url, this.defaultHeaders, this.defaultTimeoutMs);
        },
        parsePage: (html, sq, context) => this.parsePage(html, sq, context),
      });
      for (const job of feedJobs) {
        if (!seenUrls.has(job.url)) {
          seenUrls.add(job.url);
          collected.push(job);
        }
      }
    }

    return collected;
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

      if (
        !title ||
        !link ||
        isPaywalledOrMiddlemanUrl(link) ||
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing($(el).text()) ||
        isExcludedNonTechTitle(title)
      ) {
        continue;
      }

      const workType = resolveWorkMode(`${title} ${location}`, {
        remote: /remote|عن بعد/i.test(`${title} ${location}`),
      });
      const isRemote = workType === WorkType.REMOTE;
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
        workType,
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

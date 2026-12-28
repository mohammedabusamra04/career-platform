import * as cheerio from 'cheerio';
import type { Job, JobSearchQuery } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { BaseJobSource } from '../core/base.source.js';
import { WorkType } from '../../../../shared/types/job.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import logger from '../../../../shared/utils/logger.js';
import {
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
import {
  isClosedOrExpiredListing,
  isExcludedNonTechTitle,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  resolveWorkMode,
} from '../core/regionalJobSupport.js';

interface NaukrigulfApiJob {
  Designation?: string;
  Location?: string;
  jobInfo?: string;
  JdURL?: string;
  LatestPostedDate?: string | number;
  keywords?: string;
  Whitelistedkeywords?: string;
  Company?: { Name?: string };
}

interface NaukrigulfApiPayload {
  Jobs?: Array<{ Job?: NaukrigulfApiJob } & NaukrigulfApiJob>;
}

const NAUKRIGULF_PAGE_SIZE = 20;

/**
 * Fetches Naukrigulf.com (GCC / Gulf region) listings via its `spapi/jobapi/search` JSON API
 * with HTML fallback and explicit HTTP/length diagnostics.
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
        const offset = (page - 1) * NAUKRIGULF_PAGE_SIZE;
        const url = `${this.baseUrl}/spapi/jobapi/search?Experience=&Keywords=${encodeURIComponent(keyword)}&KeywordsAr=&Limit=${NAUKRIGULF_PAGE_SIZE}&Offset=${offset}&PageNo=${page}&SortPreference=date&breadcrumb=1`;
        const headers = {
          ...this.defaultHeaders,
          appid: '205',
          systemid: '2323',
          Accept: 'application/json, text/html, */*;q=0.8',
        };

        return fetchHtmlPage('NaukrigulfJobSource', url, headers, this.defaultTimeoutMs);
      },
      parsePage: (payload, searchQuery, context) => this.parsePage(payload, searchQuery, context),
    });
  }

  private parsePage(
    payload: string,
    query: JobSearchQuery,
    context: { maxAgeMs: number; now: Date },
  ): PageParseResult<Job> {
    if (payload.trimStart().startsWith('{')) {
      return this.parseJsonApiPage(payload, query, context);
    }
    return this.parseHtmlPage(payload, query, context);
  }

  private parseJsonApiPage(
    payload: string,
    query: JobSearchQuery,
    context: { maxAgeMs: number; now: Date },
  ): PageParseResult<Job> {
    try {
      const parsed = JSON.parse(payload) as NaukrigulfApiPayload;
      const items: Job[] = [];
      let reachedStaleCutoff = false;

      for (const entry of parsed.Jobs ?? []) {
        const job = entry.Job ?? entry;
        const explicitDate = tryParsePublicationDate(job.LatestPostedDate, context.now);
        if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
          reachedStaleCutoff = true;
          break;
        }

        const title = job.Designation?.trim() ?? '';
        let link = job.JdURL?.trim() ?? '';
        if (!title || !link) continue;

        if (!link.startsWith('http')) {
          link = `${this.baseUrl}${link.startsWith('/') ? '' : '/'}${link}`;
        }
        if (
          isPaywalledOrMiddlemanUrl(link) ||
          isInvalidScrapedTitle(title) ||
          isClosedOrExpiredListing(`${title} ${job.jobInfo || ''}`) ||
          isExcludedNonTechTitle(title)
        ) {
          continue;
        }

        const company = job.Company?.Name?.trim() || 'Gulf Employer';
        const location = job.Location?.trim() || query.location || 'Gulf Region / Middle East';
        const description = job.jobInfo?.trim() || `${title} at ${company} in ${location}`;
        const rawSkills = job.Whitelistedkeywords || job.keywords || '';
        const parsedSkills = rawSkills
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const skills = parsedSkills.length > 0 ? parsedSkills : query.skills || [];
        const workType = resolveWorkMode(`${title} ${location} ${description}`, {
          remote: /remote|عن بعد/i.test(`${title} ${location} ${description}`),
        });

        items.push(
          buildPaginatedJob({
            title,
            company,
            source: JobSourceType.NARIGULF,
            link,
            location,
            description,
            isRemote: workType === WorkType.REMOTE,
            workType,
            publishedAt: explicitDate ?? context.now,
            scrapedAt: context.now,
            query,
            skills,
          }),
        );
      }

      if (items.length === 0 && !reachedStaleCutoff) {
        logZeroYieldHtml('NaukrigulfJobSource', payload.length);
      }
      return { items, reachedStaleCutoff };
    } catch (err: unknown) {
      logger.warn(
        `[NaukrigulfJobSource] JSON parse error (htmlLength=${payload.length}): ${(err as Error).message}`,
      );
      return { items: [], reachedStaleCutoff: false };
    }
  }

  private parseHtmlPage(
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
      const workType = resolveWorkMode(`${title} ${location} ${description}`, {
        remote: /remote|عن بعد/i.test(`${title} ${location} ${description}`),
      });

      items.push(
        buildPaginatedJob({
          title,
          company,
          source: JobSourceType.NARIGULF,
          link,
          location,
          description,
          isRemote: workType === WorkType.REMOTE,
          workType,
          publishedAt: explicitDate ?? context.now,
          scrapedAt: context.now,
          query,
        }),
      );
    }

    if (items.length === 0 && !reachedStaleCutoff && html.trim().length > 0) {
      logZeroYieldHtml('NaukrigulfJobSource', html.length);
    }

    return { items, reachedStaleCutoff };
  }
}

import type { Job, JobSearchQuery } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { BaseJobSource } from '../core/base.source.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import {
  DEFAULT_MAX_JOBS_PER_SOURCE,
  DEFAULT_MAX_PAGES_PER_QUERY,
  collectPaginatedItems,
  fetchHtmlPage,
  isListingOlderThan,
  type PageParseResult,
} from '../core/paginatedSourceCollector.js';
import { parseRegionalHtmlPage } from '../core/regionalJobParser.js';
import {
  buildNormalizedScrapedJob,
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  matchesSearchQuery,
  resolveAbsoluteUrl,
} from '../core/regionalJobSupport.js';
import logger from '../../../../shared/utils/logger.js';

interface JobMatchJsonItem {
  id?: string | number;
  title?: string;
  company?: string;
  company_name?: string;
  location?: string;
  remote?: boolean;
  url?: string;
  slug?: string;
  description?: string;
  published_at?: string;
  created_at?: string;
  job_type?: string;
}

/**
 * Collects Palestinian & regional remote/hybrid opportunities from JobMatch Palestine (jobmatch.ps).
 * Supports both JSON API payloads and SSR HTML pages with JSON-LD / DOM fallback.
 */
export class JobMatchPalestineJobSource extends BaseJobSource {
  public readonly type = JobSourceType.JOBMATCH_PALESTINE;
  public readonly displayName = {
    ar: 'جوب ماتش فلسطين (JobMatch Palestine)',
    en: 'JobMatch Palestine',
  };
  private readonly baseUrl = 'https://jobmatch.ps';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: (searchQuery, page) => {
        const keyword = encodeURIComponent(searchQuery.jobTitle.trim());
        const basePath = `${this.baseUrl}/jobs?search=${keyword}`;
        const url = page > 1 ? `${basePath}&page=${page}` : basePath;
        return fetchHtmlPage(
          'JobMatchPalestineJobSource',
          url,
          this.defaultHeaders,
          this.defaultTimeoutMs,
        );
      },
      parsePage: (rawBody, searchQuery, context) =>
        this.parseResponse(rawBody, searchQuery, context),
    });
  }

  private parseResponse(
    rawBody: string,
    query: JobSearchQuery,
    context: { maxAgeMs: number; now: Date },
  ): PageParseResult<Job> {
    const trimmed = rawBody.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return this.parseJsonPayload(trimmed, query, context);
    }

    return parseRegionalHtmlPage(rawBody, query, context, {
      source: JobSourceType.JOBMATCH_PALESTINE,
      baseUrl: this.baseUrl,
      cardSelector: '.job-card, .job-item, .job-listing, article.job, .opportunity-card',
      titleSelector: 'h2 a, h3 a, .job-title a, a[href*="/jobs/"]',
      companySelector: '.company-name, .employer-name, span[class*="company"]',
      locationSelector: '.location, .job-location, span[class*="location"]',
      descriptionSelector: '.job-description, .description, p',
      fallbackCompany: 'Palestinian Tech Employer',
      fallbackLocation: 'Palestine',
    });
  }

  private parseJsonPayload(
    rawJson: string,
    query: JobSearchQuery,
    context: { maxAgeMs: number; now: Date },
  ): PageParseResult<Job> {
    try {
      const parsed = JSON.parse(rawJson) as
        JobMatchJsonItem[] | { data?: JobMatchJsonItem[]; jobs?: JobMatchJsonItem[] };
      const rows = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.data)
          ? parsed.data
          : Array.isArray(parsed.jobs)
            ? parsed.jobs
            : [];

      const items: Job[] = [];
      let reachedStaleCutoff = false;

      for (const row of rows) {
        const title = (row.title || '').trim();
        const rawLink = row.url || (row.slug ? `/jobs/${row.slug}` : '');
        const link = resolveAbsoluteUrl(rawLink, this.baseUrl);
        if (
          !title ||
          !link ||
          isPaywalledOrMiddlemanUrl(link) ||
          isInvalidScrapedTitle(title) ||
          isClosedOrExpiredListing(`${title} ${row.description || ''}`) ||
          !isAllowedTechCategory([title])
        ) {
          continue;
        }
        const company = row.company_name || row.company || 'Palestinian Tech Employer';
        const location = row.location || query.location || 'Palestine';
        if (
          !matchesSearchQuery(`${title} ${company} ${location} ${row.description || ''}`, query)
        ) {
          continue;
        }

        const explicitDate = tryParsePublicationDate(
          row.published_at || row.created_at,
          context.now,
        );
        if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
          reachedStaleCutoff = true;
          break;
        }

        items.push(
          buildNormalizedScrapedJob({
            title,
            company,
            source: JobSourceType.JOBMATCH_PALESTINE,
            url: link,
            location,
            remote: row.remote,
            description: row.description,
            skills: query.skills,
            publishedAt: explicitDate ?? context.now,
            now: context.now,
          }),
        );
      }

      return { items, reachedStaleCutoff };
    } catch (err: unknown) {
      logger.debug(
        `[JobMatchPalestineJobSource] JSON parse fallback failed: ${(err as Error).message}`,
      );
      return { items: [], reachedStaleCutoff: false };
    }
  }
}

import * as cheerio from 'cheerio';

import type { Job, JobSearchQuery } from '../job.types.js';
import { JobSourceType } from '../job.types.js';
import { BaseJobSource } from './base.source.js';
import { WorkType } from '../../../shared/types/job.js';
import { tryParsePublicationDate } from '../sanitization/dateNormalizer.js';
import { sanitizeSingleLine } from '../sanitization/htmlSanitizer.js';
import logger from '../../../shared/utils/logger.js';
import {
  DEFAULT_MAX_AGE_MS,
  DEFAULT_MAX_JOBS_PER_SOURCE,
  DEFAULT_MAX_PAGES_PER_QUERY,
  buildPaginatedJob,
  collectPaginatedItems,
  extractHtmlListingDate,
  fetchHtmlPage,
  isListingOlderThan,
  logZeroYieldHtml,
  type PageParseResult,
} from './paginatedSourceCollector.js';

interface ForasnaApiItem {
  id?: string;
  attributes?: {
    title?: string;
    description?: string;
    company?: { nameEn?: string; nameAr?: string };
    location?: { country?: { name?: string }; governate?: { name?: string } };
    postedAt?: { date?: string };
  };
}

interface ForasnaApiPayload {
  meta?: { totalItems?: string | number };
  data?: ForasnaApiItem[];
}

const FORASNA_PAGE_SIZE = 50;

/**
 * Fetches Forasna listings via its public JSON:API `/api/jobs` endpoint (jumping to newest tail pages
 * because the API sorts oldest-first) with HTML fallback and explicit HTTP/length diagnostics.
 */
export class ForasnaJobSource extends BaseJobSource {
  public readonly type = JobSourceType.FORASNA;
  public readonly displayName = { ar: 'فرصنا (Forasna)', en: 'Forasna' };
  private readonly baseUrl = 'https://forasna.com';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    let tailTotalItems: number | null = null;

    return collectPaginatedItems<Job>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: async (searchQuery, page) => {
        const keyword = encodeURIComponent(searchQuery.jobTitle.trim());
        const apiHeaders = {
          ...this.defaultHeaders,
          Accept: 'application/vnd.api+json, application/json, text/html, */*;q=0.8',
        };

        if (tailTotalItems !== null) {
          const offset = Math.max(0, tailTotalItems - page * FORASNA_PAGE_SIZE);
          const url = `${this.baseUrl}/api/jobs?q=${keyword}&page[offset]=${offset}&page[limit]=${FORASNA_PAGE_SIZE}`;
          return fetchHtmlPage('ForasnaJobSource', url, apiHeaders, this.defaultTimeoutMs);
        }

        const initialOffset = (page - 1) * FORASNA_PAGE_SIZE;
        const url = `${this.baseUrl}/api/jobs?q=${keyword}&page[offset]=${initialOffset}&page[limit]=${FORASNA_PAGE_SIZE}`;
        const raw = await fetchHtmlPage('ForasnaJobSource', url, apiHeaders, this.defaultTimeoutMs);
        if (!raw || !raw.trimStart().startsWith('{')) {
          return raw;
        }

        try {
          const parsed = JSON.parse(raw) as ForasnaApiPayload;
          const total = Number(parsed.meta?.totalItems ?? 0);
          const firstDate = tryParsePublicationDate(parsed.data?.[0]?.attributes?.postedAt?.date);
          if (
            page === 1 &&
            total > FORASNA_PAGE_SIZE &&
            isListingOlderThan(firstDate, DEFAULT_MAX_AGE_MS)
          ) {
            tailTotalItems = total;
            const tailOffset = Math.max(0, total - FORASNA_PAGE_SIZE);
            const tailUrl = `${this.baseUrl}/api/jobs?q=${keyword}&page[offset]=${tailOffset}&page[limit]=${FORASNA_PAGE_SIZE}`;
            return fetchHtmlPage('ForasnaJobSource', tailUrl, apiHeaders, this.defaultTimeoutMs);
          }
          return raw;
        } catch (err: unknown) {
          logger.warn(
            `[ForasnaJobSource] JSON parse error (htmlLength=${raw.length}): ${(err as Error).message}`,
          );
          return null;
        }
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
      const parsed = JSON.parse(payload) as ForasnaApiPayload;
      const entries = [...(parsed.data ?? [])].reverse();
      const items: Job[] = [];
      let reachedStaleCutoff = false;

      for (const entry of entries) {
        const attrs = entry.attributes;
        if (!attrs?.title || !entry.id) continue;

        const explicitDate = tryParsePublicationDate(attrs.postedAt?.date, context.now);
        if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
          reachedStaleCutoff = true;
          break;
        }

        const title = attrs.title.trim();
        const company =
          attrs.company?.nameAr?.trim() || attrs.company?.nameEn?.trim() || 'فرصنا Employer';
        const location =
          [attrs.location?.governate?.name, attrs.location?.country?.name]
            .filter(Boolean)
            .join(', ') ||
          query.location ||
          'Egypt';
        const description = attrs.description
          ? sanitizeSingleLine(attrs.description)
          : `${title} at ${company} in ${location}`;
        const isRemote =
          query.workType === WorkType.REMOTE ||
          /remote|عن بعد/i.test(`${title} ${location} ${description}`);

        items.push(
          buildPaginatedJob({
            title,
            company,
            source: JobSourceType.FORASNA,
            link: `${this.baseUrl}/job/p/${entry.id}`,
            location,
            description,
            isRemote,
            publishedAt: explicitDate ?? context.now,
            scrapedAt: context.now,
            query,
          }),
        );
      }

      if (items.length === 0 && !reachedStaleCutoff) {
        logZeroYieldHtml('ForasnaJobSource', payload.length);
      }
      return { items, reachedStaleCutoff };
    } catch (err: unknown) {
      logger.warn(
        `[ForasnaJobSource] JSON parse error (htmlLength=${payload.length}): ${(err as Error).message}`,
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
        link = `${this.baseUrl}${link}`;
      }
      if (!title || !link) continue;

      const company =
        $(el).find('[class*="company"], .employer-name').first().text().trim() || 'فرصنا Employer';
      const location =
        $(el).find('[class*="location"]').first().text().trim() || query.location || 'Egypt';
      const isRemote =
        query.workType === WorkType.REMOTE || /remote|عن بعد/i.test(`${title} ${location}`);

      items.push(
        buildPaginatedJob({
          title,
          company,
          source: JobSourceType.FORASNA,
          link,
          location,
          description: `${title} at ${company} in ${location}`,
          isRemote,
          publishedAt: explicitDate ?? context.now,
          scrapedAt: context.now,
          query,
        }),
      );
    }

    if (items.length === 0 && !reachedStaleCutoff && html.trim().length > 0) {
      logZeroYieldHtml('ForasnaJobSource', html.length);
    }

    return { items, reachedStaleCutoff };
  }
}

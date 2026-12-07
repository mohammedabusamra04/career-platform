import * as cheerio from 'cheerio';

import type { Job, JobSearchQuery } from '../job.types.js';
import { JobSourceType } from '../job.types.js';
import { BaseJobSource } from './base.source.js';
import { WorkType } from '../../../shared/types/job.js';
import { tryParsePublicationDate } from '../sanitization/dateNormalizer.js';
import { sanitizeSingleLine } from '../sanitization/htmlSanitizer.js';
import logger from '../../../shared/utils/logger.js';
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
} from './paginatedSourceCollector.js';

interface WuzzufApiAttributes {
  title?: string;
  slug?: string;
  uri?: string;
  description?: string;
  requirements?: string;
  keywords?: unknown;
  postedAt?: string;
  workplaceArrangement?: { translations?: { displayed_name?: { en?: string } } };
  location?: { city?: { name?: string }; country?: { name?: string } };
}

interface WuzzufApiPayload {
  data?: Array<{
    type?: string;
    id?: string;
    attributes?: WuzzufApiAttributes;
    relationships?: { company?: { data?: { id?: string } } };
  }>;
  included?: Array<{ type?: string; id?: string; attributes?: { name?: string } }>;
}

const WUZZUF_PAGE_SIZE = 20;

/**
 * Fetches Wuzzuf jobs via its public JSON:API search + batch job endpoints (bypassing Cloudflare HTML blocks)
 * with HTML parser fallback and explicit HTTP/length diagnostics.
 */
export class WuzzufJobSource extends BaseJobSource {
  public readonly type = JobSourceType.WUZZUF;
  public readonly displayName = { ar: 'وظف (Wuzzuf)', en: 'Wuzzuf' };
  private readonly baseUrl = 'https://wuzzuf.net';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: (searchQuery, page) => this.fetchSearchOrDetailsPage(searchQuery, page),
      parsePage: (payload, searchQuery, context) => this.parsePage(payload, searchQuery, context),
    });
  }

  private async fetchSearchOrDetailsPage(
    searchQuery: JobSearchQuery,
    page: number,
  ): Promise<string | null> {
    const offset = (page - 1) * WUZZUF_PAGE_SIZE;
    const apiHeaders = {
      ...this.defaultHeaders,
      Accept: 'application/vnd.api+json, application/json, text/html, */*;q=0.8',
    };
    const searchUrl = `${this.baseUrl}/api/search/job?q=${encodeURIComponent(searchQuery.jobTitle.trim())}&page[offset]=${offset}&page[limit]=${WUZZUF_PAGE_SIZE}`;
    const raw = await fetchHtmlPage(
      'WuzzufJobSource',
      searchUrl,
      apiHeaders,
      this.defaultTimeoutMs,
    );
    if (!raw || !raw.trimStart().startsWith('{')) return raw;

    try {
      const parsed = JSON.parse(raw) as WuzzufApiPayload;
      const items = parsed.data ?? [];
      if (!items.some((entry) => entry.type === 'jobSearch' && !entry.attributes?.title))
        return raw;

      const ids = items.map((entry) => entry.id).filter((id): id is string => Boolean(id));
      if (ids.length === 0) {
        logZeroYieldHtml('WuzzufJobSource', raw.length, searchUrl);
        return null;
      }
      const detailsUrl = `${this.baseUrl}/api/job?filter[id]=${ids.join(',')}&include=company`;
      return fetchHtmlPage('WuzzufJobSource', detailsUrl, apiHeaders, this.defaultTimeoutMs);
    } catch (err: unknown) {
      logger.warn(
        `[WuzzufJobSource] JSON parse error (htmlLength=${raw.length}): ${(err as Error).message}`,
      );
      return null;
    }
  }

  private parsePage(
    payload: string,
    query: JobSearchQuery,
    context: { maxAgeMs: number; now: Date },
  ): PageParseResult<Job> {
    return payload.trimStart().startsWith('{')
      ? this.parseJsonApiPage(payload, query, context)
      : this.parseHtmlPage(payload, query, context);
  }

  private parseJsonApiPage(
    payload: string,
    query: JobSearchQuery,
    context: { maxAgeMs: number; now: Date },
  ): PageParseResult<Job> {
    try {
      const parsed = JSON.parse(payload) as WuzzufApiPayload;
      const companyNames = new Map<string, string>();
      for (const inc of parsed.included ?? []) {
        if (inc.type === 'company' && inc.id && inc.attributes?.name) {
          companyNames.set(inc.id, inc.attributes.name.trim());
        }
      }

      const items: Job[] = [];
      let reachedStaleCutoff = false;

      for (const entry of parsed.data ?? []) {
        const attrs = entry.attributes;
        if (!attrs?.title) continue;

        const explicitDate = tryParsePublicationDate(attrs.postedAt, context.now);
        if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
          reachedStaleCutoff = true;
          break;
        }

        const link = attrs.uri
          ? `${this.baseUrl}/${attrs.uri.replace(/^\//, '')}`
          : attrs.slug
            ? `${this.baseUrl}/jobs/p/${attrs.slug}`
            : '';
        if (!link) continue;

        const company =
          (entry.relationships?.company?.data?.id
            ? companyNames.get(entry.relationships.company.data.id)
            : undefined) || 'Wuzzuf Employer';
        const location =
          [attrs.location?.city?.name, attrs.location?.country?.name].filter(Boolean).join(', ') ||
          query.location ||
          'Egypt';
        const isRemote =
          query.workType === WorkType.REMOTE ||
          attrs.workplaceArrangement?.translations?.displayed_name?.en === 'remote' ||
          /remote|عن بعد/i.test(`${attrs.title} ${location}`);
        const rawDesc = [attrs.description, attrs.requirements].filter(Boolean).join(' ');
        items.push(
          buildPaginatedJob({
            title: attrs.title.trim(),
            company,
            source: JobSourceType.WUZZUF,
            link,
            location,
            description: rawDesc
              ? sanitizeSingleLine(rawDesc)
              : `${attrs.title} at ${company} in ${location}`,
            isRemote,
            publishedAt: explicitDate ?? context.now,
            scrapedAt: context.now,
            query,
            skills: Array.isArray(attrs.keywords)
              ? attrs.keywords.map(String).filter(Boolean)
              : query.skills || [],
          }),
        );
      }

      if (items.length === 0 && !reachedStaleCutoff) {
        logZeroYieldHtml('WuzzufJobSource', payload.length);
      }
      return { items, reachedStaleCutoff };
    } catch (err: unknown) {
      logger.warn(
        `[WuzzufJobSource] JSON parse error (htmlLength=${payload.length}): ${(err as Error).message}`,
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
        link = `${this.baseUrl}${link}`;
      }
      if (!title || !link) continue;

      const company =
        $(el).find('a.css-ipsyv7, a[class*="company"], .css-d7j1kk').first().text().trim() ||
        'Wuzzuf Employer';
      const location =
        $(el).find('span.css-5wys0k, span[class*="location"]').first().text().trim() ||
        query.location ||
        'Egypt';
      const isRemote =
        query.workType === WorkType.REMOTE || /remote|عن بعد/i.test(`${title} ${location}`);

      items.push(
        buildPaginatedJob({
          title,
          company,
          source: JobSourceType.WUZZUF,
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
      logZeroYieldHtml('WuzzufJobSource', html.length);
    }

    return { items, reachedStaleCutoff };
  }
}

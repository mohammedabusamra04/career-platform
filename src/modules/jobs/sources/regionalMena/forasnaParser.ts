import * as cheerio from 'cheerio';

import type { Job, JobSearchQuery } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import { sanitizeSingleLine } from '../../sanitization/htmlSanitizer.js';
import logger from '../../../../shared/utils/logger.js';
import {
  buildPaginatedJob,
  extractHtmlListingDate,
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

export interface ForasnaApiItem {
  id?: string;
  attributes?: {
    title?: string;
    description?: string;
    company?: { nameEn?: string; nameAr?: string };
    location?: { country?: { name?: string }; governate?: { name?: string } };
    postedAt?: { date?: string };
  };
}

export interface ForasnaApiPayload {
  meta?: { totalItems?: string | number };
  data?: ForasnaApiItem[];
}

export function parseForasnaPage(
  baseUrl: string,
  payload: string,
  query: JobSearchQuery,
  context: { maxAgeMs: number; now: Date },
): PageParseResult<Job> {
  return payload.trimStart().startsWith('{')
    ? parseForasnaJsonApiPage(baseUrl, payload, query, context)
    : parseForasnaHtmlPage(baseUrl, payload, query, context);
}

function parseForasnaJsonApiPage(
  baseUrl: string,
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
      const link = `${baseUrl}/job/p/${entry.id}`;
      if (
        isPaywalledOrMiddlemanUrl(link) ||
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(`${title} ${description}`) ||
        isExcludedNonTechTitle(title)
      ) {
        continue;
      }

      const workType = resolveWorkMode(`${title} ${location} ${description}`, {
        remote: /remote|عن بعد/i.test(`${title} ${location} ${description}`),
      });

      items.push(
        buildPaginatedJob({
          title,
          company,
          source: JobSourceType.FORASNA,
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

function parseForasnaHtmlPage(
  baseUrl: string,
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
      link = `${baseUrl}${link}`;
    }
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

    const company =
      $(el).find('[class*="company"], .employer-name').first().text().trim() || 'فرصنا Employer';
    const location =
      $(el).find('[class*="location"]').first().text().trim() || query.location || 'Egypt';
    const workType = resolveWorkMode(`${title} ${location}`, {
      remote: /remote|عن بعد/i.test(`${title} ${location}`),
    });

    items.push(
      buildPaginatedJob({
        title,
        company,
        source: JobSourceType.FORASNA,
        link,
        location,
        description: `${title} at ${company} in ${location}`,
        isRemote: workType === WorkType.REMOTE,
        workType,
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

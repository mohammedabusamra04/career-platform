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

export interface WuzzufApiAttributes {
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

export interface WuzzufApiPayload {
  data?: Array<{
    type?: string;
    id?: string;
    attributes?: WuzzufApiAttributes;
    relationships?: { company?: { data?: { id?: string } } };
  }>;
  included?: Array<{ type?: string; id?: string; attributes?: { name?: string } }>;
}

export function parseWuzzufPage(
  baseUrl: string,
  payload: string,
  query: JobSearchQuery,
  context: { maxAgeMs: number; now: Date },
): PageParseResult<Job> {
  return payload.trimStart().startsWith('{')
    ? parseWuzzufJsonApiPage(baseUrl, payload, query, context)
    : parseWuzzufHtmlPage(baseUrl, payload, query, context);
}

function parseWuzzufJsonApiPage(
  baseUrl: string,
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
        ? `${baseUrl}/${attrs.uri.replace(/^\//, '')}`
        : attrs.slug
          ? `${baseUrl}/jobs/p/${attrs.slug}`
          : '';
      const title = attrs.title.trim();
      const rawDesc = [attrs.description, attrs.requirements].filter(Boolean).join(' ');
      if (
        !link ||
        isPaywalledOrMiddlemanUrl(link) ||
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(`${title} ${rawDesc}`) ||
        isExcludedNonTechTitle(title)
      ) {
        continue;
      }

      const company =
        (entry.relationships?.company?.data?.id
          ? companyNames.get(entry.relationships.company.data.id)
          : undefined) || 'Wuzzuf Employer';
      const location =
        [attrs.location?.city?.name, attrs.location?.country?.name].filter(Boolean).join(', ') ||
        query.location ||
        'Egypt';
      const workplaceName = attrs.workplaceArrangement?.translations?.displayed_name?.en;
      const workType = resolveWorkMode(`${title} ${location} ${rawDesc}`, {
        workplace: workplaceName,
        remote: workplaceName === 'remote' || /remote|عن بعد/i.test(`${title} ${location}`),
      });

      items.push(
        buildPaginatedJob({
          title,
          company,
          source: JobSourceType.WUZZUF,
          link,
          location,
          description: rawDesc
            ? sanitizeSingleLine(rawDesc)
            : `${attrs.title} at ${company} in ${location}`,
          isRemote: workType === WorkType.REMOTE,
          workType,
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

function parseWuzzufHtmlPage(
  baseUrl: string,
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
      $(el).find('a.css-ipsyv7, a[class*="company"], .css-d7j1kk').first().text().trim() ||
      'Wuzzuf Employer';
    const location =
      $(el).find('span.css-5wys0k, span[class*="location"]').first().text().trim() ||
      query.location ||
      'Egypt';
    const workType = resolveWorkMode(`${title} ${location}`, {
      remote: /remote|عن بعد/i.test(`${title} ${location}`),
    });

    items.push(
      buildPaginatedJob({
        title,
        company,
        source: JobSourceType.WUZZUF,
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
    logZeroYieldHtml('WuzzufJobSource', html.length);
  }

  return { items, reachedStaleCutoff };
}

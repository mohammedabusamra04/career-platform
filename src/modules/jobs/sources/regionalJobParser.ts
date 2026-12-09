import * as cheerio from 'cheerio';
import type { Job, JobSearchQuery, JobSourceType } from '../job.types.js';
import { WorkType } from '../../../shared/types/job.js';
import { sanitizeSingleLine } from '../sanitization/htmlSanitizer.js';
import {
  extractHtmlListingDate,
  isListingOlderThan,
  type PageParseResult,
} from './paginatedSourceCollector.js';
import { extractJsonLdJobPostings } from './jsonLdJobExtractor.js';
import {
  REMOTE_HINT_RE,
  buildNormalizedScrapedJob,
  isDeferredInternship,
  resolveAbsoluteUrl,
} from './regionalJobSupport.js';

export interface RegionalHtmlPageConfig {
  source: JobSourceType;
  baseUrl: string;
  cardSelector: string;
  titleSelector: string;
  companySelector: string;
  locationSelector: string;
  descriptionSelector: string;
  categorySelector?: string;
  fallbackCompany: string;
  fallbackLocation: string;
  navLinkPattern?: RegExp;
}

/**
 * Parses a regional HTML listing page by checking Schema.org JSON-LD first,
 * then falling back to configured Cheerio card selectors while keeping internships deferred.
 */
export function parseRegionalHtmlPage(
  html: string,
  query: JobSearchQuery,
  context: { maxAgeMs: number; now: Date },
  config: RegionalHtmlPageConfig,
): PageParseResult<Job> {
  const jsonLdResult = extractJsonLdJobPostings(html, {
    source: config.source,
    baseUrl: config.baseUrl,
    fallbackCompany: config.fallbackCompany,
    fallbackLocation: query.location || config.fallbackLocation,
    skills: query.skills,
    maxAgeMs: context.maxAgeMs,
    now: context.now,
  });

  if (jsonLdResult.items.length > 0 || jsonLdResult.reachedStaleCutoff) {
    return jsonLdResult;
  }

  const $ = cheerio.load(html);
  const items: Job[] = [];
  const seenUrls = new Set<string>();
  let reachedStaleCutoff = false;

  for (const el of $(config.cardSelector).toArray()) {
    const explicitDate = extractHtmlListingDate($, el, context.now);
    if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
      reachedStaleCutoff = true;
      break;
    }

    const card = $(el);
    const titleEl = card.find(config.titleSelector).first();
    const title = sanitizeSingleLine(titleEl.text());
    const link = resolveAbsoluteUrl(titleEl.attr('href'), config.baseUrl);
    if (!title || !link || seenUrls.has(link)) {
      continue;
    }

    if (config.navLinkPattern && config.navLinkPattern.test(link)) {
      continue;
    }

    const categoryText = config.categorySelector
      ? sanitizeSingleLine(card.find(config.categorySelector).first().text())
      : '';
    if (isDeferredInternship(title, categoryText, link)) {
      continue;
    }

    seenUrls.add(link);
    const company =
      sanitizeSingleLine(card.find(config.companySelector).first().text()) ||
      config.fallbackCompany;
    const location =
      sanitizeSingleLine(card.find(config.locationSelector).first().text()) ||
      query.location ||
      config.fallbackLocation;
    const description =
      sanitizeSingleLine(card.find(config.descriptionSelector).first().text()) ||
      `${title} at ${company} in ${location}`;
    const isRemote =
      query.workType === WorkType.REMOTE ||
      REMOTE_HINT_RE.test(`${title} ${location} ${description}`);

    items.push(
      buildNormalizedScrapedJob({
        title,
        company,
        source: config.source,
        url: link,
        location,
        remote: isRemote,
        workType: isRemote ? WorkType.REMOTE : query.workType || WorkType.ON_SITE,
        description,
        skills: query.skills,
        publishedAt: explicitDate ?? context.now,
        now: context.now,
      }),
    );
  }

  return { items, reachedStaleCutoff };
}

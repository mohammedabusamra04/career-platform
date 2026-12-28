import * as cheerio from 'cheerio';
import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
import { sanitizeSingleLine } from '../../sanitization/htmlSanitizer.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import { DEFAULT_MAX_JOBS_PER_SOURCE } from '../core/paginatedSourceCollector.js';
import {
  buildNormalizedScrapedJob,
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  matchesSearchQuery,
  resolveAbsoluteUrl,
  resolveWorkMode,
} from '../core/regionalJobSupport.js';
import { resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const BUILDSAUDI_JOBS_URL = 'https://buildsaudi.co/jobs';

interface JsonLdListItem {
  url?: string;
  name?: string;
}

function parseJsonLdItemList(html: string): JsonLdListItem[] {
  const $ = cheerio.load(html);
  const items: JsonLdListItem[] = [];
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    const raw = $(script).html()?.trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as {
        '@type'?: string;
        itemListElement?: Array<{ item?: JsonLdListItem; url?: string; name?: string }>;
      };
      if (parsed?.['@type'] === 'ItemList' && Array.isArray(parsed.itemListElement)) {
        for (const el of parsed.itemListElement) {
          const entry = el.item ?? el;
          if (entry?.name && entry?.url) {
            items.push({ name: entry.name, url: entry.url });
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD
    }
  }
  return items;
}

/**
 * Scrapes Saudi startup & tech listings from BuildSaudi (`https://buildsaudi.co/jobs`),
 * extracting direct ATS links (skipping `/go/ai-apply` promo links) across all work modes.
 */
export class BuildSaudiJobSource extends BaseJobSource {
  public readonly type = JobSourceType.BUILD_SAUDI;
  public readonly displayName = { ar: 'بيلد سعودي (BuildSaudi)', en: 'BuildSaudi' };
  private readonly baseUrl = 'https://buildsaudi.co';
  private readonly targetUrl: string;

  constructor(targetUrl: string = BUILDSAUDI_JOBS_URL) {
    super();
    this.targetUrl = targetUrl;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const res = await this.fetchWithTimeout(this.targetUrl, {
      headers: { Accept: 'text/html,application/xhtml+xml' },
    });
    if (!res || !res.ok) return [];

    const html = await res.text();
    return this.parseHtml(html, query);
  }

  private parseHtml(html: string, query?: JobSearchQuery): Job[] {
    const $ = cheerio.load(html);
    const now = new Date();
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    for (const h2 of $('h2').toArray()) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const heading = $(h2);
      const title = sanitizeSingleLine(heading.text());
      if (!title || title.length < 3) continue;

      const card = heading.closest('div.group, article, li, div.border');
      if (card.length === 0) continue;

      const directLink = card
        .find('a[target="_blank"]:not([href*="/go/ai-apply"])')
        .first()
        .attr('href');
      const fallbackLink = card.find('a[href*="/jobs/"]').first().attr('href');
      const link = resolveAbsoluteUrl(directLink || fallbackLink, this.baseUrl);

      if (!link || seenUrls.has(link) || isPaywalledOrMiddlemanUrl(link)) continue;

      const cardText = sanitizeSingleLine(card.text());
      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(cardText) ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const company =
        sanitizeSingleLine(card.find('a[href^="/company/"]').last().text()) ||
        'Saudi Startup Employer';
      const rawLocation =
        sanitizeSingleLine(card.find('span:has(svg.lucide-map-pin)').first().text()) ||
        'Saudi Arabia';
      const dateMatch = /آخر ظهور\s+(\d{4}-\d{2}-\d{2})/.exec(cardText);
      const publishedAt = tryParsePublicationDate(dateMatch?.[1], now) ?? now;

      const searchable = `${title} ${company} ${rawLocation} ${cardText}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      seenUrls.add(link);
      const workType = resolveWorkMode(`${title} ${rawLocation} ${cardText}`);
      const isRemote = workType === WorkType.REMOTE;
      const geo = resolveGeoMetadata(rawLocation, isRemote);

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.BUILD_SAUDI,
          url: link,
          applicationUrl: link,
          location: geo.location || rawLocation,
          country: geo.country || 'SA',
          remote: isRemote,
          remoteScope: geo.remoteScope,
          workType,
          description: cardText || `${title} at ${company} in ${rawLocation}`,
          skills: query?.skills || [],
          publishedAt,
          now,
        }),
      );
    }

    if (collected.length > 0) {
      return collected;
    }

    // Fallback to Schema.org ItemList if DOM card layout shifts
    for (const item of parseJsonLdItemList(html)) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const title = sanitizeSingleLine(item.name || '');
      const link = resolveAbsoluteUrl(item.url, this.baseUrl);
      if (
        !title ||
        !link ||
        seenUrls.has(link) ||
        isPaywalledOrMiddlemanUrl(link) ||
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(title) ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }
      if (!matchesSearchQuery(title, query)) continue;
      seenUrls.add(link);
      const workType = resolveWorkMode(title);
      collected.push(
        buildNormalizedScrapedJob({
          title,
          company: 'BuildSaudi Employer',
          source: JobSourceType.BUILD_SAUDI,
          url: link,
          applicationUrl: link,
          location: 'Saudi Arabia',
          country: 'SA',
          remote: workType === WorkType.REMOTE,
          workType,
          description: `${title} in Saudi Arabia`,
          skills: query?.skills || [],
          publishedAt: now,
          now,
        }),
      );
    }

    return collected;
  }
}

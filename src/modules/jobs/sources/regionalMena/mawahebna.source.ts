import * as cheerio from 'cheerio';
import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
import { sanitizeSingleLine } from '../../sanitization/htmlSanitizer.js';
import {
  DEFAULT_MAX_JOBS_PER_SOURCE,
  extractHtmlListingDate,
} from '../core/paginatedSourceCollector.js';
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

export const MAWAHEBNA_JOBS_URL = 'https://mawahebna.com/jobs/';

/**
 * Scrapes MENA startup & tech opportunities from Mawahebna (`https://mawahebna.com/jobs/`),
 * preserving category, location, and Remote/Hybrid/On-site mode tags.
 */
export class MawahebnaJobSource extends BaseJobSource {
  public readonly type = JobSourceType.MAWAHEBNA;
  public readonly displayName = { ar: 'مواهبنا (Mawahebna)', en: 'Mawahebna' };
  private readonly baseUrl = 'https://mawahebna.com';
  private readonly targetUrl: string;

  constructor(targetUrl: string = MAWAHEBNA_JOBS_URL) {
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

    for (const el of $(
      '.mwbjs-list a.mwbjs-job, a.mwbjs-job, .mwbjs-list a[href*="/job/"]',
    ).toArray()) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const card = $(el);
      const link = resolveAbsoluteUrl(card.attr('href'), this.baseUrl);
      const title = sanitizeSingleLine(card.find('h3, h2').first().text());

      if (!title || !link || seenUrls.has(link) || isPaywalledOrMiddlemanUrl(link)) continue;

      const category = sanitizeSingleLine(card.find('.cat').first().text());
      const hasValidCategory = !category || isAllowedTechCategory([category]);

      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(card.text()) ||
        !hasValidCategory ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const coClone = card.find('.mwbjs-co').clone();
      coClone.find('.cat').remove();
      const company = sanitizeSingleLine(coClone.text()) || 'Mawahebna Employer';
      const rawLocation = sanitizeSingleLine(card.find('.mwbjs-meta .pl').first().text()) || 'MENA';
      const metaText = sanitizeSingleLine(card.find('.mwbjs-meta').text());
      const searchable = `${title} ${company} ${category} ${rawLocation} ${metaText}`;

      if (!matchesSearchQuery(searchable, query)) continue;

      seenUrls.add(link);
      const workType = resolveWorkMode(`${title} ${rawLocation} ${metaText}`);
      const isRemote = workType === WorkType.REMOTE;
      const geo = resolveGeoMetadata(rawLocation, isRemote);

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.MAWAHEBNA,
          url: link,
          applicationUrl: link,
          location: geo.location || rawLocation,
          country: geo.country,
          remote: isRemote,
          remoteScope: geo.remoteScope,
          workType,
          description: `${title} at ${company} (${category || 'Tech'}) in ${rawLocation}`,
          skills: [category, ...(query?.skills || [])].filter(Boolean),
          publishedAt: extractHtmlListingDate($, el, now) ?? now,
          now,
        }),
      );
    }

    return collected;
  }
}

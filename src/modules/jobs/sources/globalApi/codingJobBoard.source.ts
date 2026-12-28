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
import { isGeoEligibleLocation, resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const CODING_JOB_BOARD_URL = 'https://codingjobboard.com/jobs-in/remote';

/**
 * Scrapes `https://codingjobboard.com/jobs-in/remote`, preserving company, employment type,
 * location/region eligibility, and relative posting timestamps.
 */
export class CodingJobBoardJobSource extends BaseJobSource {
  public readonly type = JobSourceType.CODING_JOB_BOARD;
  public readonly displayName = { ar: 'كودينج جوب بورد (CodingJobBoard)', en: 'CodingJobBoard' };
  private readonly baseUrl = 'https://codingjobboard.com';
  private readonly targetUrl: string;

  constructor(targetUrl: string = CODING_JOB_BOARD_URL) {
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

    const anchors = $('a[href^="/job/"]').toArray();
    for (const anchor of anchors) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const a = $(anchor);
      const heading = a.find('h2.jobl-title, h2, h3').first();
      if (heading.length === 0) continue;

      const headingClone = heading.clone();
      headingClone.find('.new, span.badge').remove();
      const title = sanitizeSingleLine(headingClone.text());
      const link = resolveAbsoluteUrl(a.attr('href'), this.baseUrl);

      if (!title || !link || seenUrls.has(link) || isPaywalledOrMiddlemanUrl(link)) continue;

      const card = a.closest('div, li, tr, article');
      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(card.text()) ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const company =
        sanitizeSingleLine(card.find('li:has(.fa-building)').first().text()) ||
        'CodingJobBoard Employer';
      const empType = sanitizeSingleLine(card.find('li:has(.fa-braille)').first().text());
      const rawLoc = sanitizeSingleLine(card.find('li:has(.fa-map-marker)').first().text());
      const regionCountries = sanitizeSingleLine(
        card.find('li:has(.fa-location-arrow)').first().text(),
      );
      const locationText = regionCountries || rawLoc || 'Remote';

      if (
        regionCountries &&
        !isGeoEligibleLocation(regionCountries, {
          allowPalestine: true,
          allowMena: true,
          allowEmea: true,
          allowEmptyAsWorldwide: true,
        })
      ) {
        continue;
      }

      const searchable = `${title} ${company} ${locationText} ${empType}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      seenUrls.add(link);
      const workType = resolveWorkMode(`${title} ${rawLoc} ${empType}`, {
        remote: /remote/i.test(`${rawLoc} ${this.targetUrl}`),
      });
      const isRemote = workType === WorkType.REMOTE;
      const geo = resolveGeoMetadata(locationText, isRemote);
      const publishedAt = extractHtmlListingDate($, card.get(0) ?? anchor, now) ?? now;

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.CODING_JOB_BOARD,
          url: link,
          applicationUrl: link,
          location: geo.location || locationText,
          country: geo.country,
          remote: isRemote,
          remoteScope: geo.remoteScope,
          workType,
          description: [
            `${title} at ${company}`,
            empType ? `Employment Type: ${empType}` : '',
            locationText ? `Location: ${locationText}` : '',
          ]
            .filter(Boolean)
            .join(' | '),
          skills: query?.skills || [],
          publishedAt,
          now,
        }),
      );
    }

    return collected;
  }
}

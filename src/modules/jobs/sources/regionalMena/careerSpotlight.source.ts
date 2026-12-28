import * as cheerio from 'cheerio';
import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { RemoteScope } from '../../../../shared/types/domain.types.js';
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

export const CAREER_SPOTLIGHT_MENA_URL = 'https://thecareerspotlight.com/remote-jobs/mena/';

/**
 * Scrapes `https://thecareerspotlight.com/remote-jobs/mena/` (`article.csj-card`),
 * preserving direct ATS apply URLs, work modes (`Remote`, `Hybrid`, `On-site`), and MENA/EMEA scope.
 */
export class CareerSpotlightJobSource extends BaseJobSource {
  public readonly type = JobSourceType.CAREER_SPOTLIGHT;
  public readonly displayName = {
    ar: 'ذا كارير سبوتلايت (Career Spotlight)',
    en: 'Career Spotlight',
  };
  private readonly baseUrl = 'https://thecareerspotlight.com';
  private readonly targetUrl: string;

  constructor(targetUrl: string = CAREER_SPOTLIGHT_MENA_URL) {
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

    for (const el of $('article.csj-card, .csj-card').toArray()) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const card = $(el);
      const titleEl = card.find('h3 a, h2 a').first();
      const title = sanitizeSingleLine(titleEl.text());
      const listingUrl = resolveAbsoluteUrl(titleEl.attr('href'), this.baseUrl);
      const directApply = resolveAbsoluteUrl(
        card.find('a.csj-btn-apply, .csj-card-actions a').first().attr('href'),
        this.baseUrl,
      );
      const applyUrl = directApply || listingUrl;

      if (
        !title ||
        !listingUrl ||
        seenUrls.has(listingUrl) ||
        isPaywalledOrMiddlemanUrl(applyUrl)
      ) {
        continue;
      }

      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(card.text()) ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const company =
        sanitizeSingleLine(card.find('.csj-company').first().text()) || 'Career Spotlight Employer';
      const workModeBadge = sanitizeSingleLine(card.find('.csj-wt').first().text());
      const regionText =
        sanitizeSingleLine(card.find('.csj-countries, .csj-badge').first().text()) || 'MENA / EMEA';
      const snippet = sanitizeSingleLine(
        card.find('p:not(.csj-company):not(.csj-card-actions)').first().text(),
      );

      const searchable = `${title} ${company} ${regionText} ${workModeBadge} ${snippet}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      seenUrls.add(listingUrl);
      const workType = resolveWorkMode(`${title} ${workModeBadge} ${snippet}`, {
        workplace: workModeBadge,
        remote: /remote/i.test(workModeBadge) || true,
      });
      const isRemote = workType === WorkType.REMOTE;
      const geo = resolveGeoMetadata(regionText, isRemote);

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.CAREER_SPOTLIGHT,
          url: listingUrl,
          applicationUrl: applyUrl,
          location: geo.location || regionText,
          country: geo.country,
          remote: isRemote,
          remoteScope: geo.remoteScope ?? RemoteScope.REGION,
          workType,
          description: snippet || `${title} at ${company} (${regionText})`,
          skills: query?.skills || [],
          publishedAt: extractHtmlListingDate($, el, now) ?? now,
          now,
        }),
      );
    }

    return collected;
  }
}

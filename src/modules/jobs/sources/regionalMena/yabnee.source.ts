import * as cheerio from 'cheerio';
import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
import { sanitizeSingleLine } from '../../sanitization/htmlSanitizer.js';
import {
  DEFAULT_MAX_JOBS_PER_SOURCE,
  extractHtmlListingDate,
} from '../core/paginatedSourceCollector.js';
import { extractJsonLdJobPostings } from '../core/jsonLdJobExtractor.js';
import {
  DEFAULT_SOURCE_MAX_AGE_MS,
  REMOTE_HINT_RE,
  buildNormalizedScrapedJob,
  formatSlugDisplayName,
  isClosedOrExpiredListing,
  isPaywalledOrMiddlemanUrl,
  isAllowedTechCategory,
  isInvalidScrapedTitle,
  matchesSearchQuery,
  resolveAbsoluteUrl,
  resolveWorkMode,
} from '../core/regionalJobSupport.js';
import { resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const DEFAULT_YABNEE_PAGES: readonly string[] = [
  'https://www.yabnee.dev/',
  'https://www.yabnee.dev/companies/salla',
];

function inferCompanyFromUrl(url: string): string | undefined {
  const match = /\/companies\/([a-z0-9-_]+)/i.exec(url);
  return match?.[1] ? formatSlugDisplayName(match[1]) : undefined;
}

/**
 * Scrapes `https://www.yabnee.dev/` and featured Gulf/MENA company pages (such as `/companies/salla`),
 * prioritizing Remote tech roles.
 */
export class YabneeJobSource extends BaseJobSource {
  public readonly type = JobSourceType.YABNEE;
  public readonly displayName = { ar: 'يبني (Yabnee)', en: 'Yabnee' };
  private readonly baseUrl = 'https://www.yabnee.dev';
  private readonly pageUrls: readonly string[];

  constructor(pageUrls: readonly string[] = DEFAULT_YABNEE_PAGES) {
    super();
    this.pageUrls = pageUrls;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const now = new Date();
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    const results = await Promise.allSettled(
      this.pageUrls.map(async (pageUrl) => {
        const res = await this.fetchWithTimeout(pageUrl, {
          headers: { Accept: 'text/html,application/xhtml+xml' },
        });
        if (!res || !res.ok) return [];
        const html = await res.text();
        return this.parseHtml(html, pageUrl, query, now);
      }),
    );

    for (const result of results) {
      if (result.status !== 'fulfilled') continue;
      for (const job of result.value) {
        if (seenUrls.has(job.url)) continue;
        seenUrls.add(job.url);
        collected.push(job);
      }
    }

    // Prioritize remote Gulf/MENA roles first
    collected.sort((a, b) => Number(Boolean(b.remote)) - Number(Boolean(a.remote)));
    return collected.slice(0, DEFAULT_MAX_JOBS_PER_SOURCE);
  }

  private parseHtml(
    html: string,
    pageUrl: string,
    query: JobSearchQuery | undefined,
    now: Date,
  ): Job[] {
    const fallbackCompany = inferCompanyFromUrl(pageUrl) || 'Yabnee Tech Employer';
    const jsonLd = extractJsonLdJobPostings(html, {
      source: JobSourceType.YABNEE,
      baseUrl: this.baseUrl,
      fallbackCompany,
      fallbackLocation: 'Remote (MENA / Gulf)',
      maxAgeMs: DEFAULT_SOURCE_MAX_AGE_MS,
      now,
    });

    if (jsonLd.items.length > 0) {
      return jsonLd.items.filter(
        (job) =>
          !isInvalidScrapedTitle(job.title) &&
          !isClosedOrExpiredListing(`${job.title} ${job.description}`) &&
          isAllowedTechCategory([job.title]) &&
          matchesSearchQuery(`${job.title} ${job.company} ${job.description}`, query),
      );
    }

    const $ = cheerio.load(html);
    const items: Job[] = [];
    const cards = $('.job-card, .job-item, article.job, li.job').toArray();
    const nodes = cards.length > 0 ? cards : $('a[href*="/jobs/"]').toArray();

    for (const el of nodes) {
      const card = $(el);
      const titleEl = card.is('a') ? card : card.find('h2 a, h3 a, a[href*="/jobs/"]').first();
      const headingText = card.find('h2, h3, .job-title').first().text();
      const isolatedAnchorText =
        titleEl.find('h2, h3, .job-title').first().text() || titleEl.text();
      const title = sanitizeSingleLine(headingText || isolatedAnchorText);
      const link = resolveAbsoluteUrl(titleEl.attr('href'), this.baseUrl);
      if (!title || !link || isPaywalledOrMiddlemanUrl(link)) continue;
      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(card.text()) ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const company =
        sanitizeSingleLine(
          card.find('.company, .company-name, [class*="company"]').first().text(),
        ) || fallbackCompany;
      const rawLocation =
        sanitizeSingleLine(card.find('.location, [class*="location"], .badge').first().text()) ||
        'Remote (MENA)';
      const snippet = sanitizeSingleLine(card.find('.description, p').first().text());

      if (!matchesSearchQuery(`${title} ${company} ${rawLocation} ${snippet}`, query)) {
        continue;
      }

      const workType = resolveWorkMode(`${title} ${rawLocation} ${snippet}`, {
        remote: REMOTE_HINT_RE.test(`${title} ${rawLocation} ${snippet}`),
      });
      const isRemote = workType === WorkType.REMOTE;
      const geo = resolveGeoMetadata(rawLocation, isRemote);

      items.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.YABNEE,
          url: link,
          location: geo.location,
          country: geo.country,
          remote: isRemote,
          remoteScope: geo.remoteScope,
          workType,
          description: snippet || `${title} at ${company} in ${geo.location}`,
          skills: query?.skills || [],
          publishedAt: extractHtmlListingDate($, el, now) ?? now,
          now,
        }),
      );
    }

    return items;
  }
}

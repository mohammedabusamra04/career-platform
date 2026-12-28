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

/**
 * Scrapes `https://tabby.ai/en-AE/careers`, filtering for tech, infrastructure, and data openings
 * across all work modes (`Remote`, `Hybrid`, `On-site`).
 */
export class TabbyJobSource extends BaseJobSource {
  public readonly type = JobSourceType.TABBY;
  public readonly displayName = { ar: 'تابي (Tabby Careers)', en: 'Tabby' };
  private readonly baseUrl = 'https://tabby.ai';
  private readonly targetUrl = 'https://tabby.ai/en-AE/careers';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const response = await this.fetchWithTimeout(this.targetUrl, {
      headers: { Accept: 'text/html,application/xhtml+xml' },
    });
    if (!response || !response.ok) {
      return [];
    }

    const html = await response.text();
    return this.parseHtml(html, query);
  }

  private isEligibleTechListing(title: string, department: string, statusText: string): boolean {
    const hasValidDept = !department || isAllowedTechCategory([department]);
    return (
      !isInvalidScrapedTitle(title) &&
      !isClosedOrExpiredListing(statusText) &&
      hasValidDept &&
      isAllowedTechCategory([title])
    );
  }

  private parseHtml(html: string, query?: JobSearchQuery): Job[] {
    const now = new Date();
    const jsonLd = extractJsonLdJobPostings(html, {
      source: JobSourceType.TABBY,
      baseUrl: this.baseUrl,
      fallbackCompany: 'Tabby',
      fallbackLocation: 'UAE / MENA',
      maxAgeMs: DEFAULT_SOURCE_MAX_AGE_MS,
      now,
    });

    if (jsonLd.items.length > 0) {
      return jsonLd.items
        .filter((job) =>
          this.isEligibleTechListing(job.title, '', `${job.title} ${job.description || ''}`),
        )
        .filter((job) =>
          matchesSearchQuery(`${job.title} ${job.location || ''} ${job.description || ''}`, query),
        )
        .slice(0, DEFAULT_MAX_JOBS_PER_SOURCE);
    }

    const $ = cheerio.load(html);
    const collected: Job[] = [];
    const seenUrls = new Set<string>();
    const cards = $('.job-card, .career-card, .opening, li.job, article.job').toArray();
    const nodes =
      cards.length > 0
        ? cards
        : $(
            'a[href*="/careers/"], a[href*="lever.co"], a[href*="greenhouse.io"], a[href*="ashbyhq.com"], a[href*="workable.com"]',
          ).toArray();

    for (const el of nodes) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const card = $(el);
      const titleEl = card.is('a') ? card : card.find('h2 a, h3 a, a').first();
      const rawHref = titleEl.attr('href') || '';
      const link = resolveAbsoluteUrl(rawHref, this.baseUrl);
      const title = sanitizeSingleLine(
        titleEl.text() || card.find('h2, h3, .job-title').first().text(),
      );

      if (
        !title ||
        !link ||
        rawHref.startsWith('#') ||
        seenUrls.has(link) ||
        isPaywalledOrMiddlemanUrl(link)
      ) {
        continue;
      }

      const location = sanitizeSingleLine(
        card.find('.location, [class*="location"], .workplace').first().text(),
      );
      const department = sanitizeSingleLine(
        card.find('.department, .team, .category, [class*="department"]').first().text(),
      );
      const snippet = sanitizeSingleLine(card.find('.description, p').first().text());
      const combined = `${title} ${department} ${location} ${snippet}`;

      if (!this.isEligibleTechListing(title, department, card.text())) {
        continue;
      }

      if (!matchesSearchQuery(combined, query)) {
        continue;
      }

      seenUrls.add(link);
      const workType = resolveWorkMode(combined);
      const isRemote = workType === WorkType.REMOTE;
      const geo = resolveGeoMetadata(location || (isRemote ? 'Remote (MENA)' : 'UAE'), isRemote);

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company: 'Tabby',
          source: JobSourceType.TABBY,
          url: link,
          location: geo.location,
          country: geo.country,
          remote: isRemote,
          remoteScope: geo.remoteScope,
          workType,
          description: snippet || `${title}${department ? ` (${department})` : ''} at Tabby`,
          skills: [department, ...(query?.skills || [])].filter(Boolean),
          publishedAt: extractHtmlListingDate($, el, now) ?? now,
          now,
        }),
      );
    }

    return collected;
  }
}

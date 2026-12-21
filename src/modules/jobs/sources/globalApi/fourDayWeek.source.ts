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
} from '../core/regionalJobSupport.js';
import { hasLocationOrTimezoneLock } from '../core/geoEligibilityFilter.js';

function extractSalaryFields(text: string): {
  salaryMin?: number;
  salaryMax?: number;
  currency?: string;
} {
  const match = /([$€£])\s*(\d{2,3})[kK]?(?:\s*[-–—]\s*[$€£]?\s*(\d{2,3})[kK]?)?/.exec(text);
  if (!match) return {};
  const symbolMap: Record<string, string> = { $: 'USD', '€': 'EUR', '£': 'GBP' };
  const scale = text.toLowerCase().includes('k') ? 1000 : 1;
  const min = parseInt(match[2], 10) * (match[2].length <= 3 ? 1000 : scale);
  const max = match[3] ? parseInt(match[3], 10) * (match[3].length <= 3 ? 1000 : scale) : undefined;
  return {
    salaryMin: min,
    ...(max ? { salaryMax: max } : {}),
    currency: symbolMap[match[1]] || 'USD',
  };
}

/**
 * Scrapes worldwide-only work-from-anywhere roles from `https://4dayweek.io/work-from-anywhere-jobs`,
 * extracting title, company, salary, seniority, and category while rejecting geo/timezone-locked postings.
 */
export class FourDayWeekJobSource extends BaseJobSource {
  public readonly type = JobSourceType.FOUR_DAY_WEEK;
  public readonly displayName = { ar: 'فور داي ويك (4 Day Week)', en: '4 Day Week' };
  private readonly baseUrl = 'https://4dayweek.io';
  private readonly targetUrl = 'https://4dayweek.io/work-from-anywhere-jobs';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const response = await this.fetchWithTimeout(this.targetUrl, {
      headers: { Accept: 'text/html,application/xhtml+xml' },
    });
    if (!response || !response.ok) {
      return [];
    }

    const html = await response.text();
    return this.parsePage(html, query);
  }

  private parsePage(html: string, query?: JobSearchQuery): Job[] {
    const now = new Date();
    const jsonLd = extractJsonLdJobPostings(html, {
      source: JobSourceType.FOUR_DAY_WEEK,
      baseUrl: this.baseUrl,
      fallbackCompany: '4 Day Week Employer',
      fallbackLocation: 'Worldwide (4-Day Week)',
      defaultRemote: true,
      maxAgeMs: DEFAULT_SOURCE_MAX_AGE_MS,
      now,
    });

    if (jsonLd.items.length > 0) {
      return jsonLd.items
        .filter((job) =>
          this.isEligibleListing(job.title, job.location, `${job.title} ${job.description}`),
        )
        .filter((job) =>
          matchesSearchQuery(`${job.title} ${job.company} ${job.description}`, query),
        )
        .slice(0, DEFAULT_MAX_JOBS_PER_SOURCE);
    }

    const $ = cheerio.load(html);
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    const cards = $('.job-card, .job-listing, article.job, li.job, div[data-job-id]').toArray();
    const nodes =
      cards.length > 0 ? cards : $('a[href*="/remote-job/"], a[href*="/job/"]').toArray();

    for (const el of nodes) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const card = $(el);
      const titleEl = card.is('a')
        ? card
        : card.find('h2 a, h3 a, a[href*="/remote-job/"], a[href*="/job/"]').first();
      const title = sanitizeSingleLine(
        titleEl.text() || card.find('h2, h3, .job-title').first().text(),
      );
      const link = resolveAbsoluteUrl(titleEl.attr('href'), this.baseUrl);
      if (!title || !link || seenUrls.has(link) || isPaywalledOrMiddlemanUrl(link)) continue;

      const company =
        sanitizeSingleLine(
          card.find('.company-name, .company, [class*="company"]').first().text(),
        ) || '4 Day Week Employer';
      const locationText = sanitizeSingleLine(
        card.find('.location, [class*="location"]').first().text(),
      );
      const salaryText = sanitizeSingleLine(card.find('.salary, [class*="salary"]').first().text());
      const seniority = sanitizeSingleLine(
        card.find('.seniority, [class*="seniority"], [class*="level"]').first().text(),
      );
      const category = sanitizeSingleLine(
        card.find('.category, [class*="category"], .tag').first().text(),
      );

      if (!this.isEligibleListing(title, locationText, card.text(), category)) {
        continue;
      }

      const searchable = `${title} ${company} ${seniority} ${category} ${locationText}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      seenUrls.add(link);
      const publishedAt = extractHtmlListingDate($, el, now) ?? now;
      const metadataParts = [
        seniority ? `Seniority: ${seniority}` : '',
        category ? `Category: ${category}` : '',
        salaryText ? `Salary: ${salaryText}` : '',
      ].filter(Boolean);

      const job = buildNormalizedScrapedJob({
        title,
        company,
        source: JobSourceType.FOUR_DAY_WEEK,
        url: link,
        location: 'Worldwide (4-Day Week)',
        remote: true,
        remoteScope: RemoteScope.WORLDWIDE,
        workType: WorkType.REMOTE,
        description: metadataParts.join(' | ') || `${title} at ${company}`,
        skills: [category, ...(query?.skills || [])].filter(Boolean),
        publishedAt,
        now,
      });

      const salary = extractSalaryFields(salaryText);
      if (salary.salaryMin) job.salaryMin = salary.salaryMin;
      if (salary.salaryMax) job.salaryMax = salary.salaryMax;
      if (salary.currency) job.currency = salary.currency;

      collected.push(job);
    }

    return collected;
  }

  private isEligibleListing(
    title: string,
    locationText: string | undefined,
    statusText: string,
    category?: string,
  ): boolean {
    const hasValidCategory = !category || isAllowedTechCategory([category]);
    return (
      !hasLocationOrTimezoneLock(locationText) &&
      !isInvalidScrapedTitle(title) &&
      !isClosedOrExpiredListing(statusText) &&
      hasValidCategory &&
      isAllowedTechCategory([title])
    );
  }
}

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
} from '../core/regionalJobSupport.js';
import { isGeoEligibleLocation, resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const JOBSPRESSO_TECH_PAGES: readonly string[] = [
  'https://jobspresso.co/remote-software-jobs/',
];

function parseTrailingMeta(text: string, title: string): { company: string; location: string } {
  const withoutTitle = text.replace(title, '').trim();
  const match = /\bat\s+(.+?)\s*\(([^)]+)\)/i.exec(withoutTitle);
  if (match) {
    return {
      company: sanitizeSingleLine(match[1]) || 'Jobspresso Employer',
      location: sanitizeSingleLine(match[2]) || 'Remote',
    };
  }
  return { company: 'Jobspresso Employer', location: 'Remote' };
}

/**
 * Collects remote engineering listings from Jobspresso (`/remote-software-jobs/`),
 * enforcing geo-eligibility, closed-listing, and non-tech guards across JSON-LD and HTML paths.
 */
export class JobspressoJobSource extends BaseJobSource {
  public readonly type = JobSourceType.JOBSPRESSO;
  public readonly displayName = { ar: 'جوبسبريسو (Jobspresso)', en: 'Jobspresso' };
  private readonly baseUrl = 'https://jobspresso.co';
  private readonly pageUrls: readonly string[];

  constructor(pageUrls: readonly string[] = JOBSPRESSO_TECH_PAGES) {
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
        return this.parseHtml(html, query, now);
      }),
    );

    for (const result of results) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      if (result.status !== 'fulfilled') continue;

      for (const job of result.value) {
        if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
        if (seenUrls.has(job.url)) continue;
        seenUrls.add(job.url);
        collected.push(job);
      }
    }

    return collected;
  }

  private isEligibleJob(title: string, location: string, statusText: string): boolean {
    return (
      !isInvalidScrapedTitle(title) &&
      !isClosedOrExpiredListing(statusText) &&
      isAllowedTechCategory([title]) &&
      isGeoEligibleLocation(location, {
        allowPalestine: true,
        allowMena: true,
        allowEmea: true,
        allowEmptyAsWorldwide: true,
      })
    );
  }

  private parseHtml(html: string, query: JobSearchQuery | undefined, now: Date): Job[] {
    const jsonLd = extractJsonLdJobPostings(html, {
      source: JobSourceType.JOBSPRESSO,
      baseUrl: this.baseUrl,
      fallbackCompany: 'Jobspresso Employer',
      fallbackLocation: 'Remote',
      defaultRemote: true,
      maxAgeMs: DEFAULT_SOURCE_MAX_AGE_MS,
      now,
    });

    if (jsonLd.items.length > 0) {
      return jsonLd.items
        .filter((job) =>
          this.isEligibleJob(
            job.title,
            job.location || 'Remote',
            `${job.title} ${job.description || ''}`,
          ),
        )
        .filter((job) =>
          matchesSearchQuery(`${job.title} ${job.company} ${job.description || ''}`, query),
        )
        .slice(0, DEFAULT_MAX_JOBS_PER_SOURCE);
    }

    const $ = cheerio.load(html);
    const items: Job[] = [];

    for (const el of $('li:has(a[href*="/job/"]), .job_listing').toArray()) {
      if (items.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const card = $(el);
      const titleEl = card.find('a[href*="/job/"]').first();
      const title = sanitizeSingleLine(titleEl.text());
      const link = resolveAbsoluteUrl(titleEl.attr('href'), this.baseUrl);
      if (!title || !link || isPaywalledOrMiddlemanUrl(link)) continue;

      const meta = parseTrailingMeta(sanitizeSingleLine(card.text()), title);
      if (!this.isEligibleJob(title, meta.location, card.text())) {
        continue;
      }

      if (!matchesSearchQuery(`${title} ${meta.company} ${meta.location}`, query)) {
        continue;
      }

      const geo = resolveGeoMetadata(meta.location, true);
      items.push(
        buildNormalizedScrapedJob({
          title,
          company: meta.company,
          source: JobSourceType.JOBSPRESSO,
          url: link,
          applicationUrl: link,
          location: geo.location || meta.location,
          country: geo.country,
          remote: true,
          remoteScope: geo.remoteScope,
          workType: WorkType.REMOTE,
          description: `${title} at ${meta.company} (${meta.location})`,
          skills: query?.skills || [],
          publishedAt: extractHtmlListingDate($, el, now) ?? now,
          now,
        }),
      );
    }

    return items;
  }
}

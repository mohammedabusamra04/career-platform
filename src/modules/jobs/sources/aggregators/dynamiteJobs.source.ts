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

export const DYNAMITE_JOBS_URL = 'https://dynamitejobs.com/remote-jobs';

/**
 * Collects geo-eligible remote tech jobs from Dynamite Jobs (`https://dynamitejobs.com/remote-jobs`),
 * preserving employment type, tags, and location eligibility across JSON-LD and HTML paths.
 */
export class DynamiteJobsJobSource extends BaseJobSource {
  public readonly type = JobSourceType.DYNAMITE_JOBS;
  public readonly displayName = { ar: 'ديناميت جوبز (Dynamite Jobs)', en: 'Dynamite Jobs' };
  private readonly baseUrl = 'https://dynamitejobs.com';
  private readonly targetUrl: string;

  constructor(targetUrl: string = DYNAMITE_JOBS_URL) {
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

  private isEligibleJob(
    title: string,
    rawLocation: string,
    statusText: string,
    tags: string[] = [],
  ): boolean {
    const hasValidTags = tags.length === 0 || isAllowedTechCategory([...tags, title]);
    return (
      !isInvalidScrapedTitle(title) &&
      !isClosedOrExpiredListing(statusText) &&
      hasValidTags &&
      isAllowedTechCategory([title]) &&
      isGeoEligibleLocation(rawLocation, {
        allowPalestine: true,
        allowMena: true,
        allowEmea: true,
        allowEmptyAsWorldwide: true,
      })
    );
  }

  private parseHtml(html: string, query?: JobSearchQuery): Job[] {
    const now = new Date();
    const jsonLd = extractJsonLdJobPostings(html, {
      source: JobSourceType.DYNAMITE_JOBS,
      baseUrl: this.baseUrl,
      fallbackCompany: 'Dynamite Jobs Employer',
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
            job.skills,
          ),
        )
        .filter((job) =>
          matchesSearchQuery(`${job.title} ${job.company} ${job.description || ''}`, query),
        )
        .slice(0, DEFAULT_MAX_JOBS_PER_SOURCE);
    }

    const $ = cheerio.load(html);
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    for (const el of $('li.result-item, article.job, .job-card').toArray()) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const card = $(el);
      const titleEl = card.find('a[href*="/remote-job/"], h2 a, h3 a').first();
      const title = sanitizeSingleLine(titleEl.text());
      const link = resolveAbsoluteUrl(titleEl.attr('href'), this.baseUrl);
      if (!title || !link || seenUrls.has(link) || isPaywalledOrMiddlemanUrl(link)) continue;

      const cardText = sanitizeSingleLine(card.text());
      const metaNodes = card
        .find('span, p, div')
        .toArray()
        .map((n) => sanitizeSingleLine($(n).text()))
        .filter((t) => t.length > 1 && t.length < 80 && t !== title);
      const company =
        sanitizeSingleLine(card.find('[class*="company"], a[href*="/company/"]').eq(1).text()) ||
        metaNodes[0] ||
        'Dynamite Jobs Employer';
      const empType =
        metaNodes.find((t) => /^(?:full[- ]?time|part[- ]?time|contract|intern)/i.test(t)) || '';
      const rawLocation =
        sanitizeSingleLine(card.find('[class*="location"]').first().text()) ||
        metaNodes.find((t) =>
          /anywhere|worldwide|emea|mena|palestine|united states|europe|uk|canada|latam/i.test(t),
        ) ||
        'Remote';

      if (!this.isEligibleJob(title, rawLocation, cardText)) continue;
      if (!matchesSearchQuery(`${title} ${company} ${rawLocation} ${cardText}`, query)) continue;

      seenUrls.add(link);
      const geo = resolveGeoMetadata(rawLocation, true);

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.DYNAMITE_JOBS,
          url: link,
          applicationUrl: link,
          location: geo.location || rawLocation,
          country: geo.country,
          remote: true,
          remoteScope: geo.remoteScope,
          workType: WorkType.REMOTE,
          description: [
            `${title} at ${company}`,
            empType ? `Employment Type: ${empType}` : '',
            cardText,
          ]
            .filter(Boolean)
            .join(' | '),
          skills: query?.skills || [],
          publishedAt: extractHtmlListingDate($, el, now) ?? now,
          now,
        }),
      );
    }

    return collected;
  }
}

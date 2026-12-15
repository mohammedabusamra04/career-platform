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
  buildNormalizedScrapedJob,
  isPaywalledOrMiddlemanUrl,
  matchesSearchQuery,
  resolveAbsoluteUrl,
} from '../core/regionalJobSupport.js';
import { isGeoEligibleLocation, resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

/**
 * Scrapes `https://jobgether.com/remote-jobs/software-engineer`, retaining
 * `Remote — Anywhere` and `Remote — EMEA` roles while dropping country-locked postings.
 */
export class JobgetherJobSource extends BaseJobSource {
  public readonly type = JobSourceType.JOBGETHER;
  public readonly displayName = { ar: 'جوبجيذر (Jobgether)', en: 'Jobgether' };
  private readonly baseUrl = 'https://jobgether.com';
  private readonly targetUrl = 'https://jobgether.com/remote-jobs/software-engineer';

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

  private parseHtml(html: string, query?: JobSearchQuery): Job[] {
    const now = new Date();
    const jsonLd = extractJsonLdJobPostings(html, {
      source: JobSourceType.JOBGETHER,
      baseUrl: this.baseUrl,
      fallbackCompany: 'Jobgether Employer',
      fallbackLocation: '',
      defaultRemote: true,
      maxAgeMs: Number.MAX_SAFE_INTEGER,
      now,
    });

    if (jsonLd.items.length > 0) {
      return jsonLd.items
        .filter((job) =>
          isGeoEligibleLocation(job.location, {
            allowEmea: true,
            allowMena: true,
            allowPalestine: true,
            allowEmptyAsWorldwide: false,
          }),
        )
        .filter((job) =>
          matchesSearchQuery(`${job.title} ${job.company} ${job.description}`, query),
        )
        .slice(0, DEFAULT_MAX_JOBS_PER_SOURCE);
    }

    const $ = cheerio.load(html);
    const collected: Job[] = [];
    const seenUrls = new Set<string>();
    const cards = $('.offer-card, .job-card, article.job, article[data-offer-id]').toArray();
    const nodes =
      cards.length > 0 ? cards : $('a[href*="/offer/"], a[href*="/remote-jobs/"]').toArray();

    for (const el of nodes) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const card = $(el);
      const titleEl = card.is('a')
        ? card
        : card.find('h2 a, h3 a, .offer-title a, a[href*="/offer/"]').first();
      const title = sanitizeSingleLine(titleEl.text() || card.find('h2, h3').first().text());
      const link = resolveAbsoluteUrl(titleEl.attr('href'), this.baseUrl);
      if (!title || !link || seenUrls.has(link) || isPaywalledOrMiddlemanUrl(link)) continue;

      const rawLocation = sanitizeSingleLine(
        card
          .find('.location, .remote-badge, [class*="location"], [class*="remote"]')
          .first()
          .text(),
      );

      if (
        !isGeoEligibleLocation(rawLocation, {
          allowEmea: true,
          allowMena: true,
          allowPalestine: true,
          allowEmptyAsWorldwide: false,
        })
      ) {
        continue;
      }

      const company =
        sanitizeSingleLine(
          card.find('.company-name, .company, [class*="company"]').first().text(),
        ) || 'Jobgether Employer';
      const snippet = sanitizeSingleLine(
        card.find('.description, .job-description, p').first().text(),
      );

      if (!matchesSearchQuery(`${title} ${company} ${rawLocation} ${snippet}`, query)) {
        continue;
      }

      seenUrls.add(link);
      const geo = resolveGeoMetadata(rawLocation, true);

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company,
          source: JobSourceType.JOBGETHER,
          url: link,
          location: geo.location,
          country: geo.country,
          remote: true,
          remoteScope: geo.remoteScope,
          workType: WorkType.REMOTE,
          description: snippet || `${title} at ${company} in ${geo.location}`,
          skills: query?.skills || [],
          publishedAt: extractHtmlListingDate($, el, now) ?? now,
          now,
        }),
      );
    }

    return collected;
  }
}

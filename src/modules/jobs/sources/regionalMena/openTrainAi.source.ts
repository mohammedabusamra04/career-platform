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

export const OPENTRAIN_PALESTINE_URL = 'https://www.opentrain.ai/ar/jobs/country/palestine/';

/**
 * Collects AI/tech remote roles open to Palestine from OpenTrain AI (`/ar/jobs/country/palestine/`),
 * filtering out non-technical legal/admin openings across JSON-LD and HTML paths.
 */
export class OpenTrainAiJobSource extends BaseJobSource {
  public readonly type = JobSourceType.OPENTRAIN_AI;
  public readonly displayName = { ar: 'أوبن ترين (OpenTrain AI)', en: 'OpenTrain AI' };
  private readonly baseUrl = 'https://www.opentrain.ai';
  private readonly targetUrl: string;

  constructor(targetUrl: string = OPENTRAIN_PALESTINE_URL) {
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

  private isEligibleJob(title: string, statusText: string): boolean {
    return (
      !isInvalidScrapedTitle(title) &&
      !isClosedOrExpiredListing(statusText) &&
      isAllowedTechCategory([title])
    );
  }

  private parseHtml(html: string, query?: JobSearchQuery): Job[] {
    const now = new Date();
    const jsonLd = extractJsonLdJobPostings(html, {
      source: JobSourceType.OPENTRAIN_AI,
      baseUrl: this.baseUrl,
      fallbackCompany: 'OpenTrain AI',
      fallbackLocation: 'Palestine (Remote)',
      defaultRemote: true,
      maxAgeMs: DEFAULT_SOURCE_MAX_AGE_MS,
      now,
    });

    if (jsonLd.items.length > 0) {
      return jsonLd.items
        .map((job) => ({ ...job, country: job.country || 'PS' }))
        .filter((job) => this.isEligibleJob(job.title, `${job.title} ${job.description || ''}`))
        .filter((job) =>
          matchesSearchQuery(`${job.title} ${job.company} ${job.description || ''}`, query),
        )
        .slice(0, DEFAULT_MAX_JOBS_PER_SOURCE);
    }

    const $ = cheerio.load(html);
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    for (const el of $('a[href^="/jobs/"]').toArray()) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      const anchor = $(el);
      const href = anchor.attr('href') || '';
      if (href.includes('?apply=1')) continue;

      const title = sanitizeSingleLine(anchor.find('bdi').text() || anchor.text());
      if (!title || /^(?:عرض الوظيفة|قدم الآن|view job|apply now)$/i.test(title)) continue;

      const link = resolveAbsoluteUrl(href, this.baseUrl);
      if (!link || seenUrls.has(link) || isPaywalledOrMiddlemanUrl(link)) continue;

      const card = anchor.closest('article, li, div.rounded-lg, div.border, div');
      const cardText = sanitizeSingleLine(card.text());
      if (!this.isEligibleJob(title, cardText)) continue;

      if (!matchesSearchQuery(`${title} OpenTrain AI Palestine ${cardText}`, query)) continue;

      seenUrls.add(link);
      const workType = resolveWorkMode(`${title} ${cardText}`, { remote: true });

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company: 'OpenTrain AI',
          source: JobSourceType.OPENTRAIN_AI,
          url: link,
          applicationUrl: link,
          location: 'Palestine (Remote)',
          country: 'PS',
          remote: workType === WorkType.REMOTE,
          workType,
          description: cardText || `${title} at OpenTrain AI (Palestine)`,
          skills: ['AI', ...(query?.skills || [])],
          publishedAt: extractHtmlListingDate($, card.get(0) ?? el, now) ?? now,
          now,
        }),
      );
    }

    return collected;
  }
}

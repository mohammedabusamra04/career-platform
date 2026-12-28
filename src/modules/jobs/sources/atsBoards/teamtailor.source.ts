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
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  matchesSearchQuery,
  resolveAbsoluteUrl,
  resolveWorkMode,
} from '../core/regionalJobSupport.js';
import { resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const DEFAULT_TEAMTAILOR_BOARDS: readonly string[] = [
  'foothill',
  'virtasant',
  'printfulinc',
  'worksterjobs',
  'propertyfinder',
];

const TEAMTAILOR_HOST_OVERRIDES: Record<string, string> = {
  foothill: 'https://foothill.na.teamtailor.com',
};

function resolveTeamtailorOrigin(board: string): { slug: string; origin: string } {
  const trimmed = board.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    const parsed = new URL(trimmed);
    const slug = parsed.hostname.split('.')[0] || trimmed;
    return { slug, origin: `${parsed.protocol}//${parsed.host}` };
  }
  const lower = trimmed.toLowerCase();
  const origin = TEAMTAILOR_HOST_OVERRIDES[lower] || `https://${lower}.teamtailor.com`;
  return { slug: trimmed, origin };
}

/**
 * Shared configurable Teamtailor HTML/JSON-LD adapter (configured initially with `['foothill']`).
 */
export class TeamtailorJobSource extends BaseJobSource {
  public readonly type = JobSourceType.TEAMTAILOR;
  public readonly displayName = { ar: 'تيم تايلور (Teamtailor ATS)', en: 'Teamtailor' };
  private readonly boards: readonly string[];
  private readonly maxJobs: number;

  constructor(
    boards: readonly string[] = DEFAULT_TEAMTAILOR_BOARDS,
    options?: { maxJobs?: number },
  ) {
    super();
    this.boards = boards.map((b) => b.trim()).filter(Boolean);
    this.maxJobs = options?.maxJobs ?? DEFAULT_MAX_JOBS_PER_SOURCE;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const now = new Date();
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    const results = await Promise.allSettled(
      this.boards.map(async (board) => {
        const { slug, origin } = resolveTeamtailorOrigin(board);
        const res = await this.fetchWithTimeout(`${origin}/jobs`, {
          headers: { Accept: 'text/html,application/xhtml+xml' },
        });
        if (!res || !res.ok) return [];
        const html = await res.text();
        return this.parseBoardHtml(slug, origin, html, query, now);
      }),
    );

    for (const result of results) {
      if (collected.length >= this.maxJobs) break;
      if (result.status !== 'fulfilled') continue;

      for (const job of result.value) {
        if (collected.length >= this.maxJobs) break;
        if (seenUrls.has(job.url)) continue;
        seenUrls.add(job.url);
        collected.push(job);
      }
    }

    return collected;
  }

  private parseBoardHtml(
    slug: string,
    origin: string,
    html: string,
    query: JobSearchQuery | undefined,
    now: Date,
  ): Job[] {
    const companyName = formatSlugDisplayName(slug);
    const jsonLd = extractJsonLdJobPostings(html, {
      source: JobSourceType.TEAMTAILOR,
      baseUrl: origin,
      fallbackCompany: companyName,
      fallbackLocation: slug.toLowerCase() === 'foothill' ? 'Palestine / Remote' : 'Remote',
      maxAgeMs: DEFAULT_SOURCE_MAX_AGE_MS,
      now,
    });

    if (jsonLd.items.length > 0) {
      return jsonLd.items.filter(
        (job) =>
          !isInvalidScrapedTitle(job.title) &&
          !isClosedOrExpiredListing(`${job.title} ${job.description}`) &&
          isAllowedTechCategory([job.title]) &&
          matchesSearchQuery(
            `${job.title} ${job.company} ${job.location} ${job.description}`,
            query,
          ),
      );
    }

    const $ = cheerio.load(html);
    const jobs: Job[] = [];
    const cards = $(
      'li[data-job-id], .jobs-list li, #jobs_list_container li, article.job',
    ).toArray();
    const nodes = cards.length > 0 ? cards : $('a[href*="/jobs/"]').toArray();

    for (const el of nodes) {
      const card = $(el);
      const titleEl = card.is('a') ? card : card.find('a[href*="/jobs/"]').first();
      const rawHref = titleEl.attr('href') || '';
      const link = resolveAbsoluteUrl(rawHref, origin);
      const title = sanitizeSingleLine(
        card
          .find('[data-job-title], .text-block-base-link, span.font-bold, h2, h3')
          .first()
          .text() || titleEl.text(),
      );

      if (!title || !link || /\/jobs\/?$/i.test(link) || isPaywalledOrMiddlemanUrl(link)) {
        continue;
      }

      const metaText = sanitizeSingleLine(
        card.find('.mt-1, .job-meta, [class*="location"], .text-md').text(),
      );
      const department = sanitizeSingleLine(card.find('[class*="department"]').first().text());
      const rawLocation =
        sanitizeSingleLine(card.find('[class*="location"]').first().text()) || metaText;

      const hasValidDept = !department || isAllowedTechCategory([department]);
      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(card.text()) ||
        !hasValidDept ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      if (!matchesSearchQuery(`${title} ${companyName} ${department} ${rawLocation}`, query)) {
        continue;
      }

      const workType = resolveWorkMode(`${title} ${rawLocation} ${metaText}`, {
        remote: REMOTE_HINT_RE.test(`${title} ${rawLocation} ${metaText}`),
      });
      const isRemote = workType === WorkType.REMOTE;
      const geo = resolveGeoMetadata(rawLocation || 'Remote', isRemote);

      jobs.push(
        buildNormalizedScrapedJob({
          title,
          company: companyName,
          source: JobSourceType.TEAMTAILOR,
          url: link,
          location: geo.location || 'Remote',
          country: geo.country,
          remote: isRemote,
          remoteScope: geo.remoteScope,
          workType,
          description: `${title} at ${companyName}${geo.location ? ` in ${geo.location}` : ''}`,
          skills: [department, ...(query?.skills || [])].filter(Boolean),
          publishedAt: extractHtmlListingDate($, el, now) ?? now,
          now,
        }),
      );
    }

    return jobs;
  }
}

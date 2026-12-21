import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
import { isPaywalledOrMiddlemanUrl } from '../../sanitization/urlSanitizer.js';
import { DEFAULT_MAX_JOBS_PER_SOURCE } from '../core/paginatedSourceCollector.js';
import {
  buildNormalizedScrapedJob,
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  matchesSearchQuery,
} from '../core/regionalJobSupport.js';
import { parseRssOrAtomFeed } from '../core/rssFeedParser.js';
import { resolveGeoMetadata } from '../core/geoEligibilityFilter.js';
import {
  UNAMBIGUOUS_NON_TECH_RULES,
  findMatchingExclusionRule,
} from '../../classifier/negativeExclusion.matcher.js';

export const DJINNI_RSS_FEEDS: readonly string[] = [
  'https://djinni.co/jobs/rss/?region=europe&primary_keyword=Fullstack',
  'https://djinni.co/jobs/rss/?region=europe&primary_keyword=Node.js',
  'https://djinni.co/jobs/rss/?region=europe&primary_keyword=Python',
  'https://djinni.co/jobs/rss/?region=europe&primary_keyword=JavaScript',
  'https://djinni.co/jobs/rss/?region=europe&primary_keyword=DevOps',
  'https://djinni.co/jobs/rss/?region=europe&primary_keyword=QA',
  'https://djinni.co/jobs/rss/?region=europe&primary_keyword=Data+Science',
  'https://djinni.co/jobs/rss/?region=europe&primary_keyword=Flutter',
];

const DJINNI_UKRAINE_ONLY_RE =
  /\b(?:remote\s+from\s+ukraine(?:\s+(?:or|and)\s+poland)?|only\s+(?:in\s+)?(?:ukraine|poland|eu))\b/i;

const DJINNI_TECH_CATEGORY_RE =
  /(?:\b(?:node\.?js|python|javascript|typescript|react|angular|vue|fullstack|full[- ]?stack|backend|frontend|devops|qa|data\s*science|machine\s*learning|ml|ai|flutter|ios|android|golang|java|php|ruby|rust|security|sysadmin|ui\/?ux|design)\b|(?<!\w)(?:\.net|c\+\+|c#)(?!\w))/i;

/**
 * Collects remote tech jobs from Djinni's public category-filtered RSS feeds.
 * Excludes non-tech categories, closed postings, and Ukraine/Poland-only restricted roles.
 */
export class DjinniJobSource extends BaseJobSource {
  public readonly type = JobSourceType.DJINNI;
  public readonly displayName = {
    ar: 'جيني (Djinni)',
    en: 'Djinni',
  };
  private readonly feedUrls: readonly string[];

  constructor(feedUrls: readonly string[] = DJINNI_RSS_FEEDS) {
    super();
    this.feedUrls = feedUrls;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const now = new Date();
    const responses = await Promise.allSettled(
      this.feedUrls.map(async (feedUrl) => {
        const res = await this.fetchWithTimeout(feedUrl, {
          headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
        });
        if (!res || !res.ok) return [];
        const xml = await res.text();
        return parseRssOrAtomFeed(xml, now);
      }),
    );

    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    for (const result of responses) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      if (result.status !== 'fulfilled') continue;

      for (const entry of result.value) {
        if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
        if (!entry.link || seenUrls.has(entry.link) || isPaywalledOrMiddlemanUrl(entry.link)) {
          continue;
        }

        const title = entry.title.trim();
        if (
          isInvalidScrapedTitle(title) ||
          isClosedOrExpiredListing(`${title} ${entry.description}`) ||
          !this.isEligibleTitleAndCategories(title, entry.categories)
        ) {
          continue;
        }

        if (DJINNI_UKRAINE_ONLY_RE.test(`${title} ${entry.location || ''} ${entry.description}`)) {
          continue;
        }

        const rawLocation = entry.location || entry.region || 'Europe / Remote';
        const geo = resolveGeoMetadata(rawLocation, true);
        const company = entry.company || 'Djinni Employer';
        const searchable = `${title} ${company} ${entry.categories.join(' ')} ${entry.description}`;
        if (!matchesSearchQuery(searchable, query)) continue;

        seenUrls.add(entry.link);
        collected.push(
          buildNormalizedScrapedJob({
            title,
            company,
            source: JobSourceType.DJINNI,
            url: entry.link,
            applicationUrl: entry.link,
            location: geo.location || rawLocation,
            country: geo.country,
            remote: true,
            remoteScope: geo.remoteScope,
            workType: WorkType.REMOTE,
            description: entry.description,
            skills: entry.categories,
            publishedAt: entry.pubDate ?? now,
            now,
          }),
        );
      }
    }

    return collected;
  }

  private isEligibleTitleAndCategories(title: string, categories: string[]): boolean {
    const isTechTitle =
      isAllowedTechCategory([title]) ||
      (!findMatchingExclusionRule(title, UNAMBIGUOUS_NON_TECH_RULES) &&
        DJINNI_TECH_CATEGORY_RE.test(title));
    if (!isTechTitle) {
      return false;
    }

    if (categories.length === 0) {
      return true;
    }

    const joinedCategories = categories.join(' ');
    return (
      !findMatchingExclusionRule(joinedCategories, UNAMBIGUOUS_NON_TECH_RULES) &&
      (isAllowedTechCategory(categories) || DJINNI_TECH_CATEGORY_RE.test(joinedCategories))
    );
  }
}

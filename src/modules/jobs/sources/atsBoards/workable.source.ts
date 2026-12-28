import * as cheerio from 'cheerio';
import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { RemoteScope } from '../../../../shared/types/domain.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
import { sanitizeSingleLine } from '../../sanitization/htmlSanitizer.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import { DEFAULT_MAX_JOBS_PER_SOURCE } from '../core/paginatedSourceCollector.js';
import {
  REMOTE_HINT_RE,
  buildNormalizedScrapedJob,
  formatSlugDisplayName,
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  matchesSearchQuery,
  resolveAbsoluteUrl,
} from '../core/regionalJobSupport.js';
import { resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const DEFAULT_WORKABLE_BOARDS: readonly string[] = [
  'lucidya',
  'foodics',
  'squadio23',
  'mozn-ai',
  'open-252',
  'remotebase',
  'arabicai',
  'workmotion',
  'bask-health-1',
  'mrsool-3',
  'sihamco',
  'mullers-solutions-1',
  'robustagroup',
  '99brightminds',
  'parcelat',
];

interface WorkableLocation {
  city?: string;
  region?: string;
  country?: string;
  countryCode?: string;
}

interface WorkableJobItem {
  id?: string | number;
  shortcode?: string;
  title?: string;
  remote?: boolean;
  workplace?: string;
  workplaceType?: string;
  location?: WorkableLocation;
  published?: string;
  type?: string;
  department?: string[];
  description?: string;
  url?: string;
}

interface WorkableApiResponse {
  results?: WorkableJobItem[];
  jobs?: WorkableJobItem[];
}

function mapWorkableWorkType(rawWorkplace?: string, isRemote?: boolean): WorkType {
  const norm = (rawWorkplace || '').trim().toLowerCase().replace(/[_-]+/g, '');
  if (norm === 'remote' || isRemote) return WorkType.REMOTE;
  if (norm === 'hybrid') return WorkType.HYBRID;
  if (norm === 'onsite') return WorkType.ON_SITE;
  return WorkType.ON_SITE;
}

function extractWorkableCountryRestriction(
  title: string,
  loc: WorkableLocation | undefined,
  rawLocation: string,
): { country?: string; remoteScope?: RemoteScope } {
  if (/\bsaudi\s*(?:only|national|citizens?)\b/i.test(`${title} ${rawLocation}`)) {
    return { country: 'SA', remoteScope: RemoteScope.COUNTRY };
  }
  if (loc?.countryCode && loc.countryCode.trim().length === 2) {
    return { country: loc.countryCode.trim().toUpperCase(), remoteScope: RemoteScope.COUNTRY };
  }
  const geo = resolveGeoMetadata(rawLocation, true);
  return { country: geo.country, remoteScope: geo.remoteScope };
}

/**
 * Shared configurable Workable ATS adapter (`https://apply.workable.com/api/v3/accounts/{slug}/jobs`
 * with HTML fallback), preserving `workplaceType` and country restrictions.
 */
export class WorkableJobSource extends BaseJobSource {
  public readonly type = JobSourceType.WORKABLE;
  public readonly displayName = { ar: 'ووركابل (Workable ATS)', en: 'Workable' };
  private readonly boardSlugs: readonly string[];
  private readonly maxJobs: number;

  constructor(
    boardSlugs: readonly string[] = DEFAULT_WORKABLE_BOARDS,
    options?: { maxJobs?: number },
  ) {
    super();
    this.boardSlugs = boardSlugs.map((s) => s.trim()).filter(Boolean);
    this.maxJobs = options?.maxJobs ?? DEFAULT_MAX_JOBS_PER_SOURCE;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const collected: Job[] = [];
    const seenUrls = new Set<string>();
    const now = new Date();

    const boardResults = await Promise.allSettled(
      this.boardSlugs.map((slug) => this.fetchBoardJobs(slug, query, now)),
    );

    for (const result of boardResults) {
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

  private async fetchBoardJobs(
    slug: string,
    query: JobSearchQuery | undefined,
    now: Date,
  ): Promise<Job[]> {
    const apiUrl = `https://apply.workable.com/api/v3/accounts/${encodeURIComponent(slug)}/jobs`;
    const apiResponse = await this.fetchWithTimeout(apiUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query: '', location: [], department: [], worktype: [], remote: [] }),
    });

    if (apiResponse && apiResponse.ok) {
      const payload = (await apiResponse.json()) as WorkableApiResponse | null;
      const items = payload?.results ?? payload?.jobs;
      if (Array.isArray(items)) {
        return this.mapApiJobs(slug, items, query, now);
      }
    }

    const htmlUrl = `https://apply.workable.com/${encodeURIComponent(slug)}/`;
    const htmlResponse = await this.fetchWithTimeout(htmlUrl, {
      headers: { Accept: 'text/html,application/xhtml+xml' },
    });
    if (!htmlResponse || !htmlResponse.ok) {
      return [];
    }

    const html = await htmlResponse.text();
    return this.parseHtmlFallback(slug, html, query, now);
  }

  private mapApiJobs(
    slug: string,
    items: WorkableJobItem[],
    query: JobSearchQuery | undefined,
    now: Date,
  ): Job[] {
    const companyName = formatSlugDisplayName(slug);
    const jobs: Job[] = [];

    for (const item of items) {
      const title = (item.title || '').trim();
      const jobUrl = (
        item.url ||
        (item.shortcode ? `https://apply.workable.com/${slug}/j/${item.shortcode}/` : '')
      ).trim();
      if (!title || !jobUrl || isPaywalledOrMiddlemanUrl(jobUrl)) continue;

      const workplace = item.workplaceType || item.workplace || '';
      const isRemote =
        Boolean(item.remote) || workplace.toLowerCase() === 'remote' || REMOTE_HINT_RE.test(title);
      const locParts = [item.location?.city, item.location?.country].filter(Boolean);
      const rawLocation = locParts.join(', ') || (isRemote ? 'Remote' : '');
      const depts = Array.isArray(item.department) ? item.department.filter(Boolean) : [];
      const hasValidDept = depts.length === 0 || isAllowedTechCategory(depts);
      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(`${title} ${item.description || ''}`) ||
        !hasValidDept ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }
      const searchable = `${title} ${companyName} ${rawLocation} ${depts.join(' ')} ${item.description || ''}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      const geo = extractWorkableCountryRestriction(title, item.location, rawLocation);
      const workType = mapWorkableWorkType(workplace, isRemote);
      const publishedAt = tryParsePublicationDate(item.published, now) ?? now;
      const fallbackDesc = `${title} at ${companyName}${rawLocation ? ` in ${rawLocation}` : ''}`;

      jobs.push(
        buildNormalizedScrapedJob({
          title,
          company: companyName,
          source: JobSourceType.WORKABLE,
          url: jobUrl,
          applicationUrl: jobUrl,
          location: rawLocation || workplace || 'Remote',
          country: geo.country,
          remote: workType === WorkType.REMOTE,
          remoteScope: geo.remoteScope,
          workType,
          description: item.description || fallbackDesc,
          skills: [...depts, ...(query?.skills || [])],
          publishedAt,
          now,
        }),
      );
    }

    return jobs;
  }

  private parseHtmlFallback(
    slug: string,
    html: string,
    query: JobSearchQuery | undefined,
    now: Date,
  ): Job[] {
    const $ = cheerio.load(html);
    const companyName = formatSlugDisplayName(slug);
    const baseUrl = `https://apply.workable.com`;
    const jobs: Job[] = [];
    const seenUrls = new Set<string>();
    const cards = $('li[data-ui="job"], .job-item').toArray();
    const nodes = cards.length > 0 ? cards : $('a[href*="/j/"]').toArray();

    for (const el of nodes) {
      const card = $(el);
      const titleEl = card.is('a') ? card : card.find('h2 a, h3 a, a[href*="/j/"]').first();
      const title = sanitizeSingleLine(titleEl.text() || card.find('h2, h3').first().text());
      const link = resolveAbsoluteUrl(titleEl.attr('href'), baseUrl);
      if (!title || !link || seenUrls.has(link) || isPaywalledOrMiddlemanUrl(link)) continue;
      seenUrls.add(link);

      const workplace = sanitizeSingleLine(
        card.find('[data-ui="job-workplace"], .workplace').first().text(),
      );
      const rawLocation = sanitizeSingleLine(
        card.find('[data-ui="job-location"], .location').first().text(),
      );
      const department = sanitizeSingleLine(
        card.find('[data-ui="job-department"], .department').first().text(),
      );
      const hasValidDept = !department || isAllowedTechCategory([department]);
      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(card.text()) ||
        !hasValidDept ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }
      if (
        !matchesSearchQuery(
          `${title} ${companyName} ${department} ${rawLocation} ${workplace}`,
          query,
        )
      ) {
        continue;
      }

      const isRemote = /remote/i.test(`${workplace} ${rawLocation} ${title}`);
      const geo = extractWorkableCountryRestriction(title, undefined, rawLocation);
      const workType = mapWorkableWorkType(workplace, isRemote);

      jobs.push(
        buildNormalizedScrapedJob({
          title,
          company: companyName,
          source: JobSourceType.WORKABLE,
          url: link,
          location: rawLocation || (isRemote ? 'Remote' : ''),
          country: geo.country,
          remote: workType === WorkType.REMOTE,
          remoteScope: geo.remoteScope,
          workType,
          description: `${title} at ${companyName}${rawLocation ? ` in ${rawLocation}` : ''}`,
          skills: query?.skills || [],
          publishedAt: now,
          now,
        }),
      );
    }

    return jobs;
  }
}

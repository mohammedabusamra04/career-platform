import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import { DEFAULT_MAX_JOBS_PER_SOURCE } from '../core/paginatedSourceCollector.js';
import {
  buildNormalizedScrapedJob,
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  matchesSearchQuery,
  resolveWorkMode,
} from '../core/regionalJobSupport.js';
import { resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const DEEL_CAREERS_URL = 'https://www.deel.com/careers/';

interface DeelJobPayload {
  ashby_id?: string;
  title?: string;
  department_name?: string;
  team_name?: string;
  location_name?: string;
  employment_type?: string;
  is_listed?: boolean;
  ashby_published_date?: string;
  application_deadline?: string | null;
  external_link?: string;
  all_locations?: string[];
}

function extractDeelJobObjects(html: string): DeelJobPayload[] {
  const unescaped = html.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  const results: DeelJobPayload[] = [];
  const marker = '"ashby_id":"';
  let pos = 0;

  while (pos < unescaped.length) {
    const idx = unescaped.indexOf(marker, pos);
    if (idx === -1) break;
    const start = unescaped.lastIndexOf('{', idx);
    if (start === -1) {
      pos = idx + marker.length;
      continue;
    }

    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;

    for (let i = start; i < unescaped.length && i < start + 15000; i++) {
      const ch = unescaped[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            end = i + 1;
            break;
          }
        }
      }
    }

    if (end !== -1) {
      try {
        const obj = JSON.parse(unescaped.slice(start, end)) as DeelJobPayload;
        if (obj.title && obj.external_link) {
          results.push(obj);
        }
      } catch {
        // Ignore malformed embedded fragment
      }
      pos = end;
    } else {
      pos = idx + marker.length;
    }
  }

  return results;
}

/**
 * Collects Deel's direct engineering, data, security, design, and QA roles from `https://www.deel.com/careers/`,
 * extracting its embedded Ashby-backed JSON records while filtering out non-tech departments.
 */
export class DeelCareersJobSource extends BaseJobSource {
  public readonly type = JobSourceType.DEEL_CAREERS;
  public readonly displayName = { ar: 'ديل (Deel Careers)', en: 'Deel Careers' };
  private readonly targetUrl: string;

  constructor(targetUrl: string = DEEL_CAREERS_URL) {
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

  private parseHtml(html: string, query?: JobSearchQuery): Job[] {
    const now = new Date();
    const items = extractDeelJobObjects(html);
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    for (const item of items) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      if (item.is_listed === false) continue;

      const title = (item.title || '').trim();
      const applyUrl = (item.external_link || '').trim();
      if (!title || !applyUrl || seenUrls.has(applyUrl) || isPaywalledOrMiddlemanUrl(applyUrl)) {
        continue;
      }

      if (item.application_deadline) {
        const deadline = tryParsePublicationDate(item.application_deadline, now);
        if (deadline && deadline.getTime() < now.getTime()) continue;
      }

      const categories = [item.department_name || '', item.team_name || ''].filter(Boolean);
      const hasValidDept = categories.length === 0 || isAllowedTechCategory(categories);
      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(title) ||
        !hasValidDept ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const allLocations = Array.isArray(item.all_locations)
        ? item.all_locations.filter(Boolean).join(', ')
        : '';
      const rawLocation = (item.location_name || allLocations || 'Remote').trim();
      const empType = (item.employment_type || '').trim();
      const searchable = `${title} Deel ${categories.join(' ')} ${rawLocation} ${empType}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      seenUrls.add(applyUrl);
      const workType = resolveWorkMode(`${title} ${rawLocation}`, { remote: true });
      const isRemote = workType === WorkType.REMOTE;
      const geo = resolveGeoMetadata(rawLocation, isRemote);

      collected.push(
        buildNormalizedScrapedJob({
          title,
          company: 'Deel',
          source: JobSourceType.DEEL_CAREERS,
          url: applyUrl,
          applicationUrl: applyUrl,
          location: rawLocation || geo.location,
          country: geo.country,
          remote: isRemote,
          remoteScope: geo.remoteScope,
          workType,
          description: [
            `${title} at Deel`,
            categories.length > 0 ? `Department: ${categories.join(' / ')}` : '',
            empType ? `Employment Type: ${empType}` : '',
            rawLocation ? `Locations: ${rawLocation}` : '',
          ]
            .filter(Boolean)
            .join(' | '),
          skills: [...new Set([...categories, ...(query?.skills || [])].filter(Boolean))],
          publishedAt: tryParsePublicationDate(item.ashby_published_date || undefined, now) ?? now,
          now,
        }),
      );
    }

    return collected;
  }
}

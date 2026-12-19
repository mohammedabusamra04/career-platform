import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import { extractDirectAtsUrl, isPaywalledOrMiddlemanUrl } from '../../sanitization/urlSanitizer.js';
import { DEFAULT_MAX_JOBS_PER_SOURCE } from '../core/paginatedSourceCollector.js';
import {
  buildNormalizedScrapedJob,
  isAllowedTechCategory,
  isInvalidScrapedTitle,
  matchesSearchQuery,
} from '../core/regionalJobSupport.js';
import { resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

interface RemoteOkJobItem {
  id?: string | number;
  slug?: string;
  epoch?: number;
  date?: string;
  company?: string;
  position?: string;
  tags?: string[];
  description?: string;
  location?: string;
  apply_url?: string;
  url?: string;
  salary_min?: number;
  salary_max?: number;
  legal?: string;
}

/**
 * Collects remote tech listings from Remote OK's public JSON feed (`https://remoteok.com/api`),
 * skipping the index-0 legal metadata entry and preserving tags, location, salary, and description.
 */
export class RemoteOkJobSource extends BaseJobSource {
  public readonly type = JobSourceType.REMOTE_OK;
  public readonly displayName = { ar: 'ريموت أوك (Remote OK)', en: 'Remote OK' };
  private readonly apiUrl = 'https://remoteok.com/api';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const response = await this.fetchWithTimeout(this.apiUrl, {
      headers: { Accept: 'application/json' },
    });
    if (!response || !response.ok) {
      return [];
    }

    const payload = (await response.json()) as RemoteOkJobItem[] | null;
    if (!Array.isArray(payload) || payload.length <= 1) {
      return [];
    }

    const now = new Date();
    const collected: Job[] = [];

    for (const item of payload.slice(1)) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;
      if (!item || item.legal || !item.position) continue;

      const title = item.position.trim();
      const rawUrl = (
        item.url || (item.slug ? `https://remoteok.com/remote-jobs/${item.slug}` : '')
      ).trim();
      if (!title || !rawUrl) continue;

      const rawDescription = item.description || '';
      const directAtsUrl = extractDirectAtsUrl(rawDescription);
      const applyUrl = (directAtsUrl || item.apply_url || rawUrl).trim();
      if (isPaywalledOrMiddlemanUrl(applyUrl)) continue;

      const tags = Array.isArray(item.tags) ? item.tags.filter(Boolean) : [];
      if (isInvalidScrapedTitle(title)) continue;
      if (!isAllowedTechCategory(tags.length > 0 ? [title, ...tags] : [title])) continue;
      const rawLocation = (item.location || '').trim();
      const searchable = `${title} ${item.company || ''} ${tags.join(' ')} ${rawLocation} ${rawDescription}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      const geo = resolveGeoMetadata(rawLocation || 'Remote', true);
      const publishedAt = tryParsePublicationDate(item.date ?? item.epoch, now) ?? now;

      const job = buildNormalizedScrapedJob({
        title,
        company: item.company || 'Remote OK Employer',
        source: JobSourceType.REMOTE_OK,
        url: rawUrl,
        applicationUrl: applyUrl,
        location: geo.location,
        country: geo.country,
        remote: true,
        remoteScope: geo.remoteScope,
        workType: WorkType.REMOTE,
        description: rawDescription,
        skills: tags,
        publishedAt,
        now,
      });

      if (item.salary_min && item.salary_min > 0) job.salaryMin = item.salary_min;
      if (item.salary_max && item.salary_max > 0) job.salaryMax = item.salary_max;
      if (job.salaryMin || job.salaryMax) job.currency = 'USD';

      collected.push(job);
    }

    return collected;
  }
}

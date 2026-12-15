import type { Job, JobSearchQuery } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { BaseJobSource } from '../core/base.source.js';
import { ExperienceLevel } from '../../../../shared/types/job.js';
import logger from '../../../../shared/utils/logger.js';
import {
  DEFAULT_MAX_JOBS_PER_SOURCE,
  collectPaginatedItems,
  fetchHtmlPage,
  logZeroYieldHtml,
} from '../core/paginatedSourceCollector.js';
import { isInternshipQuery, mergeUniqueJobsByUrl } from '../core/regionalJobSupport.js';
import { parseWuzzufPage, type WuzzufApiPayload } from './wuzzufParser.js';

const WUZZUF_PAGE_SIZE = 20;

/**
 * Fetches Wuzzuf jobs via its public JSON:API search + batch job endpoints (bypassing Cloudflare HTML blocks)
 * with HTML parser fallback and Student/Internship section targeting.
 */
export class WuzzufJobSource extends BaseJobSource {
  public readonly type = JobSourceType.WUZZUF;
  public readonly displayName = { ar: 'وظف (Wuzzuf)', en: 'Wuzzuf' };
  private readonly baseUrl = 'https://wuzzuf.net';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    if (isInternshipQuery(query)) {
      return this.collectSearchPages(query, true, 30, 2);
    }

    if (query?.jobTitle?.trim()) {
      return this.collectSearchPages(query, false, DEFAULT_MAX_JOBS_PER_SOURCE, 2);
    }
    const [mainResult, internResult] = await Promise.allSettled([
      this.collectSearchPages(query, false, 40, 2),
      this.collectSearchPages(
        { ...query, jobTitle: 'internship', experienceLevel: ExperienceLevel.INTERN },
        true,
        20,
        1,
      ),
    ]);
    const jobs = mainResult.status === 'fulfilled' ? mainResult.value : [];
    const internJobs = internResult.status === 'fulfilled' ? internResult.value : [];
    return mergeUniqueJobsByUrl(jobs, internJobs);
  }

  private collectSearchPages(
    query: JobSearchQuery | undefined,
    studentMode: boolean,
    maxJobs: number,
    maxPages: number,
  ): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs,
      maxPages,
      fetchPage: (sq, page) => this.fetchSearchOrDetailsPage(sq, page, studentMode),
      parsePage: (payload, sq, ctx) => parseWuzzufPage(this.baseUrl, payload, sq, ctx),
    });
  }

  private async fetchSearchOrDetailsPage(
    searchQuery: JobSearchQuery,
    page: number,
    studentMode = false,
  ): Promise<string | null> {
    const offset = (page - 1) * WUZZUF_PAGE_SIZE;
    const apiHeaders = {
      ...this.defaultHeaders,
      Accept: 'application/vnd.api+json, application/json, text/html, */*;q=0.8',
    };
    const keyword = encodeURIComponent(searchQuery.jobTitle.trim() || 'internship');
    const studentParams = studentMode
      ? '&filters[career_level][0]=Student&filters[job_types][0]=Internship'
      : '';
    const searchUrl = `${this.baseUrl}/api/search/job?q=${keyword}${studentParams}&page[offset]=${offset}&page[limit]=${WUZZUF_PAGE_SIZE}`;
    const raw = await fetchHtmlPage(
      'WuzzufJobSource',
      searchUrl,
      apiHeaders,
      this.defaultTimeoutMs,
    );
    if (!raw || !raw.trimStart().startsWith('{')) return raw;

    try {
      const parsed = JSON.parse(raw) as WuzzufApiPayload;
      const items = parsed.data ?? [];
      if (!items.some((entry) => entry.type === 'jobSearch' && !entry.attributes?.title))
        return raw;

      const ids = items.map((entry) => entry.id).filter((id): id is string => Boolean(id));
      if (ids.length === 0) {
        logZeroYieldHtml('WuzzufJobSource', raw.length, searchUrl);
        return null;
      }
      const detailsUrl = `${this.baseUrl}/api/job?filter[id]=${ids.join(',')}&include=company`;
      return fetchHtmlPage('WuzzufJobSource', detailsUrl, apiHeaders, this.defaultTimeoutMs);
    } catch (err: unknown) {
      logger.warn(
        `[WuzzufJobSource] JSON parse error (htmlLength=${raw.length}): ${(err as Error).message}`,
      );
      return null;
    }
  }
}

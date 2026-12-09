import type { Job, JobSearchQuery } from '../job.types.js';
import { JobSourceType } from '../job.types.js';
import { BaseJobSource } from './base.source.js';
import { ExperienceLevel } from '../../../shared/types/job.js';
import { tryParsePublicationDate } from '../sanitization/dateNormalizer.js';
import logger from '../../../shared/utils/logger.js';
import {
  DEFAULT_MAX_AGE_MS,
  DEFAULT_MAX_JOBS_PER_SOURCE,
  collectPaginatedItems,
  fetchHtmlPage,
  isListingOlderThan,
} from './paginatedSourceCollector.js';
import { isInternshipQuery, mergeUniqueJobsByUrl } from './regionalJobSupport.js';
import { parseForasnaPage, type ForasnaApiPayload } from './forasnaParser.js';

const FORASNA_PAGE_SIZE = 50;

/**
 * Fetches Forasna listings via its public JSON:API `/api/jobs` endpoint (jumping to newest tail pages
 * because the API sorts oldest-first) with HTML fallback and Student/Internship targeting.
 */
export class ForasnaJobSource extends BaseJobSource {
  public readonly type = JobSourceType.FORASNA;
  public readonly displayName = { ar: 'فرصنا (Forasna)', en: 'Forasna' };
  private readonly baseUrl = 'https://forasna.com';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    if (isInternshipQuery(query)) {
      return this.collectForasnaPages(query, true, 30, 2);
    }

   if (query?.jobTitle?.trim()) {
     return this.collectForasnaPages(query, false, DEFAULT_MAX_JOBS_PER_SOURCE, 2);
   }
    const [jobsResult, internResult] = await Promise.allSettled([
      this.collectForasnaPages(
        query,
      false,
      DEFAULT_MAX_JOBS_PER_SOURCE,
        2,
        ),      
         this.collectForasnaPages(
           { ...query, jobTitle: 'تدريب', experienceLevel: ExperienceLevel.INTERN },
      true,
      25,
          1,
        ),
      ]);
      const jobs = jobsResult.status === 'fulfilled' ? jobsResult.value : [];
      const internJobs = internResult.status === 'fulfilled' ? internResult.value : [];
    return mergeUniqueJobsByUrl(jobs, internJobs);
  }

  private collectForasnaPages(
    query: JobSearchQuery | undefined,
    internshipMode: boolean,
    maxJobs: number,
    maxPages: number,
  ): Promise<Job[]> {
    let tailTotalItems: number | null = null;

    return collectPaginatedItems<Job>({
      query,
      maxJobs,
      maxPages,
      fetchPage: async (searchQuery, page) => {
        const keyword = encodeURIComponent(searchQuery.jobTitle.trim() || 'تدريب');
        const internFilter = internshipMode ? '&filters[jobType]=internship' : '';
        const apiHeaders = {
          ...this.defaultHeaders,
          Accept: 'application/vnd.api+json, application/json, text/html, */*;q=0.8',
        };

        if (tailTotalItems !== null) {
          const offset = Math.max(0, tailTotalItems - page * FORASNA_PAGE_SIZE);
          const url = `${this.baseUrl}/api/jobs?q=${keyword}${internFilter}&page[offset]=${offset}&page[limit]=${FORASNA_PAGE_SIZE}`;
          return fetchHtmlPage('ForasnaJobSource', url, apiHeaders, this.defaultTimeoutMs);
        }

        const initialOffset = (page - 1) * FORASNA_PAGE_SIZE;
        const url = `${this.baseUrl}/api/jobs?q=${keyword}${internFilter}&page[offset]=${initialOffset}&page[limit]=${FORASNA_PAGE_SIZE}`;
        const raw = await fetchHtmlPage('ForasnaJobSource', url, apiHeaders, this.defaultTimeoutMs);
        if (!raw || !raw.trimStart().startsWith('{')) {
          return raw;
        }

        try {
          const parsed = JSON.parse(raw) as ForasnaApiPayload;
          const total = Number(parsed.meta?.totalItems ?? 0);
          const firstDate = tryParsePublicationDate(parsed.data?.[0]?.attributes?.postedAt?.date);
          if (
            page === 1 &&
            total > FORASNA_PAGE_SIZE &&
            isListingOlderThan(firstDate, DEFAULT_MAX_AGE_MS)
          ) {
            tailTotalItems = total;
            const tailOffset = Math.max(0, total - FORASNA_PAGE_SIZE);
            const tailUrl = `${this.baseUrl}/api/jobs?q=${keyword}${internFilter}&page[offset]=${tailOffset}&page[limit]=${FORASNA_PAGE_SIZE}`;
            return fetchHtmlPage('ForasnaJobSource', tailUrl, apiHeaders, this.defaultTimeoutMs);
          }
          return raw;
        } catch (err: unknown) {
          logger.warn(
            `[ForasnaJobSource] JSON parse error (htmlLength=${raw.length}): ${(err as Error).message}`,
          );
          return null;
        }
      },
      parsePage: (payload, sq, ctx) => parseForasnaPage(this.baseUrl, payload, sq, ctx),
    });
  }
}

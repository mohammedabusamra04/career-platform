import type { Job, JobSearchQuery } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { BaseJobSource } from '../core/base.source.js';
import {
  DEFAULT_MAX_JOBS_PER_SOURCE,
  DEFAULT_MAX_PAGES_PER_QUERY,
  collectPaginatedItems,
  fetchHtmlPage,
} from '../core/paginatedSourceCollector.js';
import { parseRegionalHtmlPage } from '../core/regionalJobParser.js';
import { isInternshipQuery, mergeUniqueJobsByUrl } from '../core/regionalJobSupport.js';

/**
 * Scrapes For9a.com free job and remote internship listings across MENA.
 */
export class For9aJobSource extends BaseJobSource {
  public readonly type = JobSourceType.FOR9A;
  public readonly displayName = { ar: 'فرصة (For9a)', en: 'For9a' };
  private readonly baseUrl = 'https://www.for9a.com';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const wantsInternships = isInternshipQuery(query);
    const isBackgroundCycle = !query?.jobTitle?.trim();

    if (wantsInternships) {
      return this.fetchSection('/opportunities/internships?remote=1', query);
    }

    const jobs = await this.fetchSection('/opportunities/jobs', query);
    if (!isBackgroundCycle) {
      return jobs;
    }

    const internships = await this.fetchSection(
      '/opportunities/internships?remote=1',
      query,
      25,
      2,
    );
    return mergeUniqueJobsByUrl(jobs, internships);
  }

  private fetchSection(
    sectionPath: string,
    query?: JobSearchQuery,
    maxJobs: number = DEFAULT_MAX_JOBS_PER_SOURCE,
    maxPages: number = DEFAULT_MAX_PAGES_PER_QUERY,
  ): Promise<Job[]> {
    const separator = sectionPath.includes('?') ? '&' : '?';
    return collectPaginatedItems<Job>({
      query,
      maxJobs,
      maxPages,
      fetchPage: (searchQuery, page) => {
        const keyword = encodeURIComponent(searchQuery.jobTitle.trim());
        const basePath = `${this.baseUrl}${sectionPath}${separator}keyword=${keyword}`;
        const url = page > 1 ? `${basePath}&page=${page}` : basePath;
        return fetchHtmlPage('For9aJobSource', url, this.defaultHeaders, this.defaultTimeoutMs);
      },
      parsePage: (html, searchQuery, context) =>
        parseRegionalHtmlPage(html, searchQuery, context, {
          source: JobSourceType.FOR9A,
          baseUrl: this.baseUrl,
          cardSelector: '.opportunity-card, .job-card, article.opportunity, .card-item, article',
          titleSelector: 'h2 a, h3 a, .opportunity-title a, a[href*="/opportunities/"]',
          companySelector: '.company-name, .organization-name, span[class*="company"]',
          locationSelector: '.location, .country, span[class*="location"]',
          descriptionSelector: '.opportunity-description, .description, p',
          categorySelector: '.category-badge, .opportunity-type, .badge',
          fallbackCompany: 'For9a Employer',
          fallbackLocation: 'Middle East / North Africa',
          navLinkPattern: /\/(?:login|register|about|scholarships|courses)\b/i,
        }),
    });
  }
}

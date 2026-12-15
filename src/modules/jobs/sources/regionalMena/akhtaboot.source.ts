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

/**
 * Scrapes Akhtaboot.com free MENA/Jordan/GCC job listings across paginated pages.
 */
export class AkhtabootJobSource extends BaseJobSource {
  public readonly type = JobSourceType.AKHTABOOT;
  public readonly displayName = { ar: 'أخطبوط (Akhtaboot)', en: 'Akhtaboot' };
  private readonly baseUrl = 'https://www.akhtaboot.com';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: (searchQuery, page) => {
        const keyword = encodeURIComponent(searchQuery.jobTitle.trim());
        const basePath = `${this.baseUrl}/en/jobs?q=${keyword}`;
        const url = page > 1 ? `${basePath}&page=${page}` : basePath;
        return fetchHtmlPage('AkhtabootJobSource', url, this.defaultHeaders, this.defaultTimeoutMs);
      },
      parsePage: (html, searchQuery, context) =>
        parseRegionalHtmlPage(html, searchQuery, context, {
          source: JobSourceType.AKHTABOOT,
          baseUrl: this.baseUrl,
          cardSelector: '.job-card, .job-item, .job-listing, article.job, .search-result-item',
          titleSelector: 'h2 a, h3 a, .job-title a, a[href*="/jobs/"]',
          companySelector: '.company-name, .employer-name, span[class*="company"]',
          locationSelector: '.job-location, .location, span[class*="location"]',
          descriptionSelector: '.job-description, .job-snippet, p',
          fallbackCompany: 'Akhtaboot Employer',
          fallbackLocation: 'Middle East',
          navLinkPattern: /\/(?:login|register|employers|job-seekers)\b/i,
        }),
    });
  }
}

import type { Job, JobSearchQuery } from '../job.types.js';
import { JobSourceType } from '../job.types.js';
import { BaseJobSource } from './base.source.js';
import {
  DEFAULT_MAX_JOBS_PER_SOURCE,
  DEFAULT_MAX_PAGES_PER_QUERY,
  collectPaginatedItems,
  fetchHtmlPage,
} from './paginatedSourceCollector.js';
import { parseRegionalHtmlPage } from './regionalJobParser.js';

/**
 * Scrapes For9a.com free job listings across MENA (excluding deferred internship listings).
 */
export class For9aJobSource extends BaseJobSource {
  public readonly type = JobSourceType.FOR9A;
  public readonly displayName = { ar: 'فرصة (For9a)', en: 'For9a' };
  private readonly baseUrl = 'https://www.for9a.com';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: (searchQuery, page) => {
        const keyword = encodeURIComponent(searchQuery.jobTitle.trim());
        const basePath = `${this.baseUrl}/opportunities/jobs?keyword=${keyword}`;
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

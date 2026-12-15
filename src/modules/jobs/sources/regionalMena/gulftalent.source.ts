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
 * Scrapes GulfTalent.com GCC & Middle East job listings without paid aggregators.
 */
export class GulfTalentJobSource extends BaseJobSource {
  public readonly type = JobSourceType.GULF_TALENT;
  public readonly displayName = { ar: 'جلف تالنت (GulfTalent)', en: 'GulfTalent' };
  private readonly baseUrl = 'https://www.gulftalent.com';

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    return collectPaginatedItems<Job>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: (searchQuery, page) => {
        const keyword = encodeURIComponent(searchQuery.jobTitle.trim());
        const basePath = `${this.baseUrl}/jobs/search?q=${keyword}`;
        const url = page > 1 ? `${basePath}&page=${page}` : basePath;
        return fetchHtmlPage(
          'GulfTalentJobSource',
          url,
          this.defaultHeaders,
          this.defaultTimeoutMs,
        );
      },
      parsePage: (html, searchQuery, context) =>
        parseRegionalHtmlPage(html, searchQuery, context, {
          source: JobSourceType.GULF_TALENT,
          baseUrl: this.baseUrl,
          cardSelector: 'tr.job-item, .job-card, .job-listing, article.job, [data-job-id]',
          titleSelector: 'h2 a, h3 a, a.job-title, a[href*="/jobs/"]',
          companySelector: '.company-name, .employer-name, span[class*="company"]',
          locationSelector: '.location, .job-location, span[class*="location"]',
          descriptionSelector: '.job-desc, .job-description, p',
          fallbackCompany: 'GulfTalent Employer',
          fallbackLocation: 'Gulf Region',
          navLinkPattern: /\/(?:login|register|candidates|recruiters)\b/i,
        }),
    });
  }
}

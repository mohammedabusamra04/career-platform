import type { Job, JobSearchQuery } from '../job.types.js';
import { JobSourceType } from '../job.types.js';
import { BaseJobSource } from './base.source.js';
import env from '../../../config/env.js';
import logger from '../../../shared/utils/logger.js';

interface GoogleCseItem {
  title?: string;
  link?: string;
  snippet?: string;
}

interface GoogleCseResponse {
  items?: GoogleCseItem[];
}

export class GoogleBooleanJobSource extends BaseJobSource {
  public readonly type = JobSourceType.GOOGLE_BOOLEAN;
  public readonly displayName = {
    ar: 'بحث جوجل المخصص (ATS)',
    en: 'Google Boolean ATS',
  };

  private static readonly CSE_ENDPOINT =
    'https://www.googleapis.com/customsearch/v1';

  private static readonly ATS_SITES =
    '(site:boards.greenhouse.io OR site:jobs.lever.co OR site:jobs.ashbyhq.com)';

  private static readonly SPECIALIZATION_QUERIES: ReadonlyArray<{
    label: string;
    terms: string;
  }> = [
    {
      label: 'Backend',
      terms:
        '("Backend Engineer" OR "Backend Developer" OR "Node.js" OR "Python" OR "Go" OR "Java")',
    },
    {
      label: 'Frontend/Full-Stack',
      terms:
        '("Frontend Engineer" OR "Frontend Developer" OR "Full-Stack" OR "Full Stack" OR "React" OR "TypeScript")',
    },
    {
      label: 'DevOps/Security',
      terms:
        '("DevOps" OR "Site Reliability" OR "SRE" OR "Cloud Engineer" OR "Security Engineer")',
    },
    {
      label: 'Data/AI',
      terms:
        '("Data Engineer" OR "Data Scientist" OR "Machine Learning" OR "AI Engineer")',
    },
    {
      label: 'QA/UIUX',
      terms:
        '("QA Engineer" OR "Quality Assurance" OR "UI/UX" OR "Product Designer")',
    },
    {
      label: 'Internship',
      terms: '("Intern" OR "Internship" OR "Graduate" OR "Junior")',
    },
  ];

  public async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const apiKey = env.googleCseApiKey;
    const cx = env.googleCseCx;
    if (!apiKey || !cx) {
      return [];
    }

    const seenUrls = new Set<string>();
    const jobs: Job[] = [];
    const titleFilter = query?.jobTitle?.trim().toLowerCase();

    for (const spec of GoogleBooleanJobSource.SPECIALIZATION_QUERIES) {
      const searchQuery = `${GoogleBooleanJobSource.ATS_SITES} ${spec.terms}`;
      const params = new URLSearchParams({
        key: apiKey,
        cx,
        dateRestrict: 'w1',
        q: searchQuery,
      });

      try {
        const response = await this.fetchWithTimeout(
          `${GoogleBooleanJobSource.CSE_ENDPOINT}?${params.toString()}`,
        );
        if (!response || !response.ok) {
          logger.warn(
`[GoogleBooleanJobSource] CSE request failed (${spec.terms}): status=${response?.status ?? 'no_response'}`,
);
          continue;
        }

        const data = (await response.json()) as GoogleCseResponse;
        const items = Array.isArray(data.items) ? data.items : [];

        for (const item of items) {
          const rawUrl = item.link?.trim();
          if (!rawUrl) {
            continue;
          }

          const normalizedUrl = this.normalizeUrl(rawUrl);
          if (seenUrls.has(normalizedUrl)) {
            continue;
          }
          seenUrls.add(normalizedUrl);

          const rawTitle = item.title?.trim() ?? '';
          if (!rawTitle) {
            continue;
          }

          const title = rawTitle.split(' - ')[0]?.trim() || rawTitle;
          if (titleFilter && !title.toLowerCase().includes(titleFilter)) {
            continue;
          }

          const now = new Date();
          jobs.push({
            title,
            company: this.extractCompanyFromUrl(normalizedUrl),
            location: query?.location ?? 'Remote',
            description: item.snippet?.trim() ?? '',
            source: JobSourceType.GOOGLE_BOOLEAN,
            url: normalizedUrl,
            applicationUrl: normalizedUrl,
            skills: [spec.label],
            publicationDate: now,
            scrapedAt: now,
          });
        }
      } catch {
        continue;
      }
    }

    return jobs;
  }

  private normalizeUrl(rawUrl: string): string {
    try {
      const parsed = new URL(rawUrl);
      parsed.hash = '';
      return parsed.toString();
    } catch {
      return rawUrl;
    }
  }

  private extractCompanyFromUrl(jobUrl: string): string {
    try {
      const parsed = new URL(jobUrl);
      const segments = parsed.pathname.split('/').filter(Boolean);
      return segments[0] ?? 'Unknown';
    } catch {
      return 'Unknown';
    }
  }
}

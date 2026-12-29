import type { Job, JobSearchQuery } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { BaseJobSource } from '../core/base.source.js';
import {
  isInvalidCompanyPlaceholder,
  sanitizeCompanyName,
} from '../../sanitization/companySanitizer.js';
import { WorkType } from '../../../../shared/types/job.js';
import { formatSlugDisplayName, resolveWorkMode } from '../core/regionalJobSupport.js';
import env from '../../../../config/env.js';
import logger from '../../../../shared/utils/logger.js';

interface GoogleCseItem {
  title?: string;
  link?: string;
  snippet?: string;
}

interface GoogleCseResponse {
  items?: GoogleCseItem[];
  organic?: GoogleCseItem[];
}

export class GoogleBooleanJobSource extends BaseJobSource {
  public readonly type = JobSourceType.GOOGLE_BOOLEAN;
  public readonly displayName = {
    ar: 'بحث جوجل المخصص (ATS)',
    en: 'Google Boolean ATS',
  };

  private static readonly CSE_ENDPOINT = 'https://www.googleapis.com/customsearch/v1';
  private static readonly SERPER_ENDPOINT = 'https://google.serper.dev/search';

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
      terms: '("DevOps" OR "Site Reliability" OR "SRE" OR "Cloud Engineer" OR "Security Engineer")',
    },
    {
      label: 'Data/AI',
      terms: '("Data Engineer" OR "Data Scientist" OR "Machine Learning" OR "AI Engineer")',
    },
    {
      label: 'QA/UIUX',
      terms: '("QA Engineer" OR "Quality Assurance" OR "UI/UX" OR "Product Designer")',
    },
    {
      label: 'Internship',
      terms: '("Intern" OR "Internship" OR "Graduate" OR "Junior")',
    },
  ];

  public async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const serperKey = env.serperApiKey;
    const apiKey = env.googleCseApiKey;
    const cx = env.googleCseCx;
    if (!serperKey && (!apiKey || !cx)) {
      return [];
    }

    const seenUrls = new Set<string>();
    const jobs: Job[] = [];
    const titleFilter = query?.jobTitle?.trim().toLowerCase();

    await Promise.allSettled(
      GoogleBooleanJobSource.SPECIALIZATION_QUERIES.map(async (spec) => {
        const searchQuery = `${GoogleBooleanJobSource.ATS_SITES} ${spec.terms}`;
        try {
          let response: Response | null;
          if (serperKey) {
            response = await this.fetchWithTimeout(GoogleBooleanJobSource.SERPER_ENDPOINT, {
              method: 'POST',
              headers: {
                'X-API-KEY': serperKey,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ q: searchQuery, num: 10, tbs: 'qdr:w' }),
            });
          } else {
            const params = new URLSearchParams({
              key: apiKey,
              cx,
              dateRestrict: 'w1',
              q: searchQuery,
            });
            response = await this.fetchWithTimeout(
              `${GoogleBooleanJobSource.CSE_ENDPOINT}?${params.toString()}`,
            );
          }
          if (!response || !response.ok) {
            logger.warn(
              `[GoogleBooleanJobSource] Search request failed (${spec.terms}): status=${response?.status ?? 'no_response'}`,
            );
            return;
          }

          const data = (await response.json()) as GoogleCseResponse;
          const items = serperKey
            ? Array.isArray(data.organic)
              ? data.organic
              : []
            : Array.isArray(data.items)
              ? data.items
              : [];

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

            const description = item.snippet?.trim() ?? '';
            const workType = resolveWorkMode(`${rawTitle} ${description}`);
            const remote = workType === WorkType.REMOTE;
            const now = new Date();
            jobs.push({
              title,
              company: this.extractCompany(rawTitle, normalizedUrl),
              location:
                query?.location ||
                (remote ? 'Remote' : workType === WorkType.HYBRID ? 'Hybrid' : 'Not specified'),
              remote,
              workType,
              description,
              source: JobSourceType.GOOGLE_BOOLEAN,
              url: normalizedUrl,
              applicationUrl: normalizedUrl,
              skills: [spec.label],
              publicationDate: now,
              scrapedAt: now,
            });
          }
        } catch {
          return;
        }
      }),
    );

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

  private extractCompany(rawTitle: string, jobUrl: string): string {
    const titleParts = rawTitle
      .split(/\s+[-|–—]\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (titleParts.length > 1) {
      const candidate = titleParts[titleParts.length - 1];
      if (
        !isInvalidCompanyPlaceholder(candidate) &&
        !/^(?:greenhouse|lever|ashby)$/i.test(candidate)
      ) {
        return sanitizeCompanyName(candidate);
      }
    }

    try {
      const parsed = new URL(jobUrl);
      const ignoredSegments = new Set(['jobs', 'job', 'careers', 'career', 'apply']);
      const segments = parsed.pathname.split('/').filter(Boolean);
      for (const seg of segments) {
        const formatted = formatSlugDisplayName(seg);
        if (!ignoredSegments.has(seg.toLowerCase()) && !isInvalidCompanyPlaceholder(formatted)) {
          return sanitizeCompanyName(formatted);
        }
      }
    } catch {
      return 'Direct Employer';
    }

    return 'Direct Employer';
  }
}

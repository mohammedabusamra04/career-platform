import type { Job, JobSearchQuery } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { BaseJobSource } from '../core/base.source.js';
import { ExperienceLevel, WorkType } from '../../../../shared/types/job.js';
import { RemoteScope } from '../../../../shared/types/domain.types.js';
import { extractDirectAtsUrl, isPaywalledOrMiddlemanUrl } from '../../sanitization/urlSanitizer.js';
import { normalizeLocation } from '../../sanitization/locationNormalizer.js';
import {
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
} from '../core/regionalJobSupport.js';
import logger from '../../../../shared/utils/logger.js';

interface RemotiveJobItem {
  id: number;
  url: string;
  title: string;
  company_name: string;
  category?: string;
  tags?: string[];
  job_type?: string;
  publication_date: string;
  candidate_required_location?: string;
  description?: string;
}

interface RemotiveApiResponse {
  jobs: RemotiveJobItem[];
}

export class RemotiveJobSource extends BaseJobSource {
  public readonly type = JobSourceType.REMOTIVE;
  public readonly displayName = { ar: 'ريموتيف (Remotive)', en: 'Remotive' };

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const effectiveQuery: JobSearchQuery = query ?? { jobTitle: '' };
    const searchTerm = effectiveQuery.jobTitle.trim();
    const searchParam = searchTerm ? `&search=${encodeURIComponent(searchTerm)}` : '';
    const url = `https://remotive.com/api/remote-jobs?category=software-dev${searchParam}`;

    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'AICareerPlatform/1.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        return [];
      }

      const data = (await response.json()) as RemotiveApiResponse;

      if (!data || !Array.isArray(data.jobs)) {
        return [];
      }

      return data.jobs
        .map((item) => this.mapToJob(item, effectiveQuery))
        .filter((job): job is Job => job !== null);
    } catch (err: unknown) {
      logger.warn(`[RemotiveJobSource] Fetch error: ${(err as Error).message}`);
      return [];
    }
  }

  private mapToJob(item: RemotiveJobItem, _query: JobSearchQuery): Job | null {
    if (!item.title || isInvalidScrapedTitle(item.title)) {
      return null;
    }
    if (isClosedOrExpiredListing(`${item.title} ${item.description || ''}`)) {
      return null;
    }
    if (item.category && !isAllowedTechCategory([item.category])) {
      return null;
    }
    if (!isAllowedTechCategory([item.title])) {
      return null;
    }
    const cleanDescription = (item.description || '')
      .replace(/<[^>]*>?/gm, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const directAtsUrl = extractDirectAtsUrl(item.description || '');
    const listingUrl = item.url || 'https://remotive.com';
    const applicationUrl = directAtsUrl || listingUrl;
    if (isPaywalledOrMiddlemanUrl(applicationUrl)) {
      return null;
    }

    const rawLocation = item.candidate_required_location?.trim() || '';
    const loc = normalizeLocation(rawLocation, true);
    const isWorldwide = /\b(?:worldwide|anywhere|global)\b/i.test(rawLocation);
    const pubDate = new Date(item.publication_date);
    const validPubDate = Number.isNaN(pubDate.getTime()) ? new Date() : pubDate;

    return {
      title: item.title,
      company: item.company_name || 'Remote Company',
      source: JobSourceType.REMOTIVE,
      applicationUrl,
      url: listingUrl,
      location: rawLocation || 'Remote (Worldwide)',
      country: loc.country,
      remote: true,
      ...(isWorldwide ? { remoteScope: RemoteScope.WORLDWIDE } : {}),
      workType: WorkType.REMOTE,
      experienceLevel: ExperienceLevel.UNKNOWN,
      description: cleanDescription,
      skills: Array.isArray(item.tags) ? item.tags : [],
      publicationDate: validPubDate,
      publishedAt: validPubDate,
      scrapedAt: new Date(),
    };
  }
}

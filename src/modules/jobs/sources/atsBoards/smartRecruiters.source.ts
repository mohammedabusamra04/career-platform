import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { ExperienceLevel, WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import { DEFAULT_MAX_JOBS_PER_SOURCE } from '../core/paginatedSourceCollector.js';
import {
  buildNormalizedScrapedJob,
  formatSlugDisplayName,
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  matchesSearchQuery,
  resolveWorkMode,
} from '../core/regionalJobSupport.js';
import { resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const DEFAULT_SMART_RECRUITERS_BOARDS: readonly string[] = ['Silvaco1', 'DeliveryHero'];

interface SmartRecruitersLocation {
  city?: string;
  region?: string;
  country?: string;
  remote?: boolean;
  hybrid?: boolean;
  fullLocation?: string;
}

interface SmartRecruitersCustomField {
  fieldLabel?: string;
  valueLabel?: string;
}

interface SmartRecruitersPosting {
  id?: string;
  name?: string;
  releasedDate?: string;
  company?: { identifier?: string; name?: string };
  location?: SmartRecruitersLocation;
  department?: { id?: string; label?: string };
  function?: { id?: string; label?: string };
  typeOfEmployment?: { id?: string; label?: string };
  experienceLevel?: { id?: string; label?: string };
  customField?: SmartRecruitersCustomField[];
}

interface SmartRecruitersResponse {
  content?: SmartRecruitersPosting[];
}

function mapSmartRecruitersExperience(id?: string, label?: string): ExperienceLevel {
  const norm = `${id || ''} ${label || ''}`.trim().toLowerCase();
  if (!norm) return ExperienceLevel.UNKNOWN;
  if (norm.includes('intern')) return ExperienceLevel.INTERN;
  if (norm.includes('entry') || norm.includes('junior') || norm.includes('associate')) {
    return ExperienceLevel.JUNIOR;
  }
  if (norm.includes('mid')) return ExperienceLevel.MID;
  if (norm.includes('senior') || norm.includes('director')) return ExperienceLevel.SENIOR;
  return ExperienceLevel.UNKNOWN;
}

/**
 * Shared configurable SmartRecruiters ATS adapter
 * (`https://api.smartrecruiters.com/v1/companies/{slug}/postings?limit=100`).
 */
export class SmartRecruitersJobSource extends BaseJobSource {
  public readonly type = JobSourceType.SMART_RECRUITERS;
  public readonly displayName = {
    ar: 'سمارت ريكروترز (SmartRecruiters)',
    en: 'SmartRecruiters',
  };
  private readonly boardSlugs: readonly string[];
  private readonly maxJobs: number;

  constructor(
    boardSlugs: readonly string[] = DEFAULT_SMART_RECRUITERS_BOARDS,
    options?: { maxJobs?: number },
  ) {
    super();
    this.boardSlugs = boardSlugs.map((s) => s.trim()).filter(Boolean);
    this.maxJobs = options?.maxJobs ?? DEFAULT_MAX_JOBS_PER_SOURCE;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const now = new Date();
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    const boardResults = await Promise.allSettled(
      this.boardSlugs.map((slug) => this.fetchBoardPostings(slug, query, now)),
    );

    for (const result of boardResults) {
      if (collected.length >= this.maxJobs) break;
      if (result.status !== 'fulfilled') continue;

      for (const job of result.value) {
        if (collected.length >= this.maxJobs) break;
        if (seenUrls.has(job.url)) continue;
        seenUrls.add(job.url);
        collected.push(job);
      }
    }

    return collected;
  }

  private async fetchBoardPostings(
    slug: string,
    query: JobSearchQuery | undefined,
    now: Date,
  ): Promise<Job[]> {
    const apiUrl = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings?limit=100`;
    const res = await this.fetchWithTimeout(apiUrl, {
      headers: { Accept: 'application/json' },
    });
    if (!res || !res.ok) return [];

    const payload = (await res.json()) as SmartRecruitersResponse | null;
    const postings = Array.isArray(payload?.content) ? payload.content : [];
    const fallbackCompany = formatSlugDisplayName(slug);
    const jobs: Job[] = [];

    for (const item of postings) {
      const title = (item.name || '').trim();
      const companyId = (item.company?.identifier || slug).trim();
      const id = (item.id || '').trim();
      if (!title || !id || !companyId) continue;

      const jobUrl = `https://jobs.smartrecruiters.com/${encodeURIComponent(companyId)}/${encodeURIComponent(id)}`;
      if (isPaywalledOrMiddlemanUrl(jobUrl)) continue;

      const jobFamilies = Array.isArray(item.customField)
        ? item.customField
            .filter((f) => /job\s*family/i.test(f.fieldLabel || '') && f.valueLabel)
            .map((f) => f.valueLabel as string)
        : [];
      const categories = [item.department?.label || '', item.function?.label || '', ...jobFamilies]
        .map((v) => v.trim())
        .filter(Boolean);
      const hasValidCategory = categories.length === 0 || isAllowedTechCategory(categories);

      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(title) ||
        !hasValidCategory ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const company = (item.company?.name || '').trim() || fallbackCompany;
      const loc = item.location;
      const rawLocation =
        (loc?.fullLocation || '').trim() ||
        [loc?.city, loc?.region, loc?.country?.toUpperCase()].filter(Boolean).join(', ') ||
        (loc?.remote ? 'Remote' : '');
      const workType = resolveWorkMode(`${title} ${rawLocation}`, {
        remote: loc?.remote,
        hybrid: loc?.hybrid,
      });

      const empType = (item.typeOfEmployment?.label || '').trim();
      const searchable = `${title} ${company} ${categories.join(' ')} ${rawLocation} ${empType}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      const geo = resolveGeoMetadata(rawLocation, workType === WorkType.REMOTE);
      const rawCountry = (loc?.country || '').trim().toUpperCase();
      const country = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : geo.country;

      const descParts = [
        `${title} at ${company}`,
        categories.length > 0 ? `Department: ${categories.join(', ')}` : '',
        empType ? `Employment Type: ${empType}` : '',
        rawLocation ? `Location: ${rawLocation}` : '',
      ].filter(Boolean);

      const job = buildNormalizedScrapedJob({
        title,
        company,
        source: JobSourceType.SMART_RECRUITERS,
        url: jobUrl,
        applicationUrl: jobUrl,
        location: rawLocation || geo.location,
        country,
        remote: workType === WorkType.REMOTE,
        remoteScope: geo.remoteScope,
        workType,
        description: descParts.join(' | '),
        skills: [...new Set([...categories, ...(query?.skills || [])].filter(Boolean))],
        publishedAt: tryParsePublicationDate(item.releasedDate, now) ?? now,
        now,
      });

      const explicitExp = mapSmartRecruitersExperience(
        item.experienceLevel?.id,
        item.experienceLevel?.label,
      );
      if (explicitExp !== ExperienceLevel.UNKNOWN) {
        job.experienceLevel = explicitExp;
      }

      jobs.push(job);
    }

    return jobs;
  }
}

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

export const DEFAULT_RECRUITEE_BOARDS: readonly string[] = [
  'tether',
  'sahl',
  'azmtalent',
  'novakidschool',
  'digitalforms',
];

export const RECRUITEE_ORIGIN_OVERRIDES: Readonly<Record<string, string>> = {
  tether: 'https://careers.tether.io',
};

interface RecruiteeSalary {
  min?: number | null;
  max?: number | null;
  currency?: string | null;
}

interface RecruiteeOffer {
  id?: number | string;
  title?: string;
  company_name?: string | null;
  department?: string | null;
  location?: string | null;
  city?: string | null;
  country?: string | null;
  country_code?: string | null;
  remote?: boolean;
  hybrid?: boolean;
  on_site?: boolean;
  description?: string | null;
  requirements?: string | null;
  careers_url?: string | null;
  careers_apply_url?: string | null;
  published_at?: string | null;
  close_at?: string | null;
  status?: string | null;
  employment_type_code?: string | null;
  experience_code?: string | null;
  salary?: RecruiteeSalary | null;
  tags?: string[] | null;
}

interface RecruiteeOffersResponse {
  offers?: RecruiteeOffer[];
}

function mapRecruiteeExperience(code?: string | null): ExperienceLevel {
  const norm = (code || '').trim().toLowerCase();
  if (!norm) return ExperienceLevel.UNKNOWN;
  if (norm.includes('intern') || norm.includes('student') || norm.includes('trainee')) {
    return ExperienceLevel.INTERN;
  }
  if (norm.includes('entry') || norm.includes('junior') || norm.includes('associate')) {
    return ExperienceLevel.JUNIOR;
  }
  if (norm.includes('mid')) return ExperienceLevel.MID;
  if (norm.includes('senior')) return ExperienceLevel.SENIOR;
  if (norm.includes('lead') || norm.includes('director') || norm.includes('executive')) {
    return ExperienceLevel.LEAD;
  }
  return ExperienceLevel.UNKNOWN;
}

function formatEmploymentCode(code?: string | null): string {
  const norm = (code || '').trim().toLowerCase();
  if (!norm) return '';
  if (norm.includes('fulltime') || norm.includes('full_time')) return 'Full-time';
  if (norm.includes('parttime') || norm.includes('part_time')) return 'Part-time';
  if (norm.includes('contract') || norm.includes('freelance')) return 'Contract';
  if (norm.includes('intern')) return 'Internship';
  return '';
}

/**
 * Shared configurable Recruitee ATS adapter (`https://{slug}.recruitee.com/api/offers/`
 * with custom origin overrides and automatic `{slug}.recruitee.com` fallback).
 */
export class RecruiteeJobSource extends BaseJobSource {
  public readonly type = JobSourceType.RECRUITEE;
  public readonly displayName = { ar: 'ريكروتي (Recruitee ATS)', en: 'Recruitee' };
  private readonly boardSlugs: readonly string[];
  private readonly maxJobs: number;

  constructor(
    boardSlugs: readonly string[] = DEFAULT_RECRUITEE_BOARDS,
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
      this.boardSlugs.map((slug) => this.fetchBoardOffers(slug, query, now)),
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

  private async fetchBoardOffers(
    slug: string,
    query: JobSearchQuery | undefined,
    now: Date,
  ): Promise<Job[]> {
    const lower = slug.toLowerCase();
    const overrideOrigin = RECRUITEE_ORIGIN_OVERRIDES[lower];
    const defaultOrigin = `https://${encodeURIComponent(lower)}.recruitee.com`;
    const candidateUrls = overrideOrigin
      ? [`${overrideOrigin}/api/offers/`, `${defaultOrigin}/api/offers/`]
      : [`${defaultOrigin}/api/offers/`];

    let offers: RecruiteeOffer[] | null = null;
    for (const url of candidateUrls) {
      const res = await this.fetchWithTimeout(url, {
        headers: { Accept: 'application/json' },
      });
      if (!res || !res.ok) continue;
      const payload = (await res.json()) as RecruiteeOffersResponse | null;
      if (payload && Array.isArray(payload.offers)) {
        offers = payload.offers;
        break;
      }
    }

    if (!offers) return [];

    const fallbackCompany = formatSlugDisplayName(slug);
    const jobs: Job[] = [];

    for (const offer of offers) {
      const title = (offer.title || '').trim();
      const jobUrl = (offer.careers_url || offer.careers_apply_url || '').trim();
      const applyUrl = (offer.careers_apply_url || jobUrl).trim();
      if (!title || !jobUrl || isPaywalledOrMiddlemanUrl(applyUrl)) continue;

      if (offer.status && offer.status.toLowerCase() !== 'published') continue;
      if (offer.close_at) {
        const closeDate = tryParsePublicationDate(offer.close_at, now);
        if (closeDate && closeDate.getTime() < now.getTime()) continue;
      }

      const dept = (offer.department || '').trim();
      const fullDescription = [offer.description, offer.requirements].filter(Boolean).join('\n');
      const hasValidDept = !dept || isAllowedTechCategory([dept]);

      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(`${title} ${fullDescription}`) ||
        !hasValidDept ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const company = (offer.company_name || '').trim() || fallbackCompany;
      const workType = resolveWorkMode(`${title} ${offer.location || ''} ${fullDescription}`, {
        remote: offer.remote,
        hybrid: offer.hybrid,
        onSite: offer.on_site,
      });
      const rawLocation =
        [offer.city, offer.country].filter(Boolean).join(', ') ||
        (offer.location || '').trim() ||
        (workType === WorkType.REMOTE ? 'Remote' : '');

      const searchable = `${title} ${company} ${dept} ${rawLocation} ${fullDescription}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      const geo = resolveGeoMetadata(rawLocation, workType === WorkType.REMOTE);
      const empLabel = formatEmploymentCode(offer.employment_type_code);
      const enrichedDescription = empLabel
        ? `Employment Type: ${empLabel}\n${fullDescription || `${title} at ${company}`}`
        : fullDescription || `${title} at ${company}`;
      const tags = Array.isArray(offer.tags) ? offer.tags.filter(Boolean) : [];

      const job = buildNormalizedScrapedJob({
        title,
        company,
        source: JobSourceType.RECRUITEE,
        url: jobUrl,
        applicationUrl: applyUrl,
        location: rawLocation || geo.location,
        country: offer.country_code?.trim().toUpperCase() || geo.country,
        remote: workType === WorkType.REMOTE,
        remoteScope: geo.remoteScope,
        workType,
        description: enrichedDescription,
        skills: [...new Set([dept, ...tags, ...(query?.skills || [])].filter(Boolean))],
        publishedAt: tryParsePublicationDate(offer.published_at || undefined, now) ?? now,
        now,
      });

      const explicitExp = mapRecruiteeExperience(offer.experience_code);
      if (explicitExp !== ExperienceLevel.UNKNOWN) {
        job.experienceLevel = explicitExp;
      }
      if (offer.salary?.min && offer.salary.min > 0) job.salaryMin = offer.salary.min;
      if (offer.salary?.max && offer.salary.max > 0) job.salaryMax = offer.salary.max;
      if (offer.salary?.currency) job.currency = offer.salary.currency;

      jobs.push(job);
    }

    return jobs;
  }
}

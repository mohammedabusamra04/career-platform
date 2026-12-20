import { JobSourceType, type Job, type JobSearchQuery } from '../../job.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { BaseJobSource } from '../core/base.source.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import { DEFAULT_MAX_JOBS_PER_SOURCE } from '../core/paginatedSourceCollector.js';
import {
  buildNormalizedScrapedJob,
  isAllowedTechCategory,
  isClosedOrExpiredListing,
  isInvalidScrapedTitle,
  isPaywalledOrMiddlemanUrl,
  matchesSearchQuery,
} from '../core/regionalJobSupport.js';
import { resolveGeoMetadata } from '../core/geoEligibilityFilter.js';

export const UNIFONIC_OFFERS_API_URL = 'https://jobs.unifonic.com/api/offers/';

interface RecruiteeOffer {
  id?: number | string;
  title?: string;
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
}

interface RecruiteeOffersResponse {
  offers?: RecruiteeOffer[];
}

function resolveWorkType(offer: RecruiteeOffer): WorkType {
  if (offer.remote) return WorkType.REMOTE;
  if (offer.hybrid) return WorkType.HYBRID;
  return WorkType.ON_SITE;
}

/**
 * Collects engineering and tech roles from Unifonic's public Recruitee careers JSON API.
 * Strictly filters departments and titles to exclude Finance, Revenue, HR, and Sales roles.
 */
export class UnifonicJobSource extends BaseJobSource {
  public readonly type = JobSourceType.UNIFONIC;
  public readonly displayName = {
    ar: 'يونيفونيك (Unifonic)',
    en: 'Unifonic',
  };
  private readonly apiUrl: string;

  constructor(apiUrl: string = UNIFONIC_OFFERS_API_URL) {
    super();
    this.apiUrl = apiUrl;
  }

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const now = new Date();
    const res = await this.fetchWithTimeout(this.apiUrl, {
      headers: { Accept: 'application/json' },
    });
    if (!res || !res.ok) return [];

    const payload = (await res.json()) as RecruiteeOffersResponse | null;
    const offers = Array.isArray(payload?.offers) ? payload.offers : [];
    const collected: Job[] = [];
    const seenUrls = new Set<string>();

    for (const offer of offers) {
      if (collected.length >= DEFAULT_MAX_JOBS_PER_SOURCE) break;

      const title = (offer.title || '').trim();
      const url = (offer.careers_url || offer.careers_apply_url || '').trim();
      if (!title || !url || seenUrls.has(url) || isPaywalledOrMiddlemanUrl(url)) continue;

      if (offer.status && offer.status.toLowerCase() !== 'published') continue;
      if (offer.close_at) {
        const closeDate = tryParsePublicationDate(offer.close_at, now);
        if (closeDate && closeDate.getTime() < now.getTime()) continue;
      }

      const dept = (offer.department || '').trim();
      const hasValidDept = !dept || isAllowedTechCategory([dept]);
      const fullDescription = [offer.description, offer.requirements].filter(Boolean).join('\n');

      if (
        isInvalidScrapedTitle(title) ||
        isClosedOrExpiredListing(`${title} ${fullDescription}`) ||
        !hasValidDept ||
        !isAllowedTechCategory([title])
      ) {
        continue;
      }

      const workType = resolveWorkType(offer);
      const rawLocation =
        [offer.city, offer.country].filter(Boolean).join(', ') ||
        (offer.location || '').trim() ||
        (workType === WorkType.REMOTE ? 'Remote (MENA)' : '');

      const searchable = `${title} Unifonic ${dept} ${rawLocation} ${fullDescription}`;
      if (!matchesSearchQuery(searchable, query)) continue;

      const geo = resolveGeoMetadata(rawLocation, workType === WorkType.REMOTE);
      const publishedAt = tryParsePublicationDate(offer.published_at || undefined, now) ?? now;

      seenUrls.add(url);
      collected.push(
        buildNormalizedScrapedJob({
          title,
          company: 'Unifonic',
          source: JobSourceType.UNIFONIC,
          url,
          applicationUrl: (offer.careers_apply_url || url).trim(),
          location: rawLocation || geo.location,
          country: offer.country_code?.trim().toUpperCase() || geo.country,
          remote: workType === WorkType.REMOTE,
          remoteScope: geo.remoteScope,
          workType,
          description: fullDescription || `${title} at Unifonic`,
          skills: [dept, ...(query?.skills || [])].filter(Boolean),
          publishedAt,
          now,
        }),
      );
    }

    return collected;
  }
}

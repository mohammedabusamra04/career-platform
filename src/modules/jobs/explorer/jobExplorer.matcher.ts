import type { ScorableJob } from '../../matching/scoring.calculator.js';
import { EquivalenceMatchingService } from '../../matching/equivalenceMatching.service.js';
import {
  ARAB_COUNTRY_CODES,
  ARAB_SOURCES,
  hardFilterEngine,
} from '../../matching/hardFilter.engine.js';
import type {
  FrameworkFilterMode,
  MarketScope,
  RegionPreference,
  Specialization,
} from '../../preferences/preference.taxonomy.js';
import { RegionPreference as RegionPrefEnum } from '../../preferences/preference.taxonomy.js';
import { negativeExclusionMatcher } from '../classifier/negativeExclusion.matcher.js';
import { sanitizeCompanyName } from '../sanitization/companySanitizer.js';
import { isPaywalledOrMiddlemanUrl } from '../sanitization/urlSanitizer.js';
import type { JobEntity } from '../repositories/job.repository.interface.js';
import type { ExplorerJobItem, RegionQueryFilter } from './jobExplorer.types.js';

export interface RawDatabaseJob {
  id: string;
  title: string;
  company?: string | null;
  source?: string | null;
  url?: string | null;
  applicationUrl?: string | null;
  location?: string | null;
  country?: string | null;
  remoteScope?: string | null;
  primarySpecialization?: Specialization | string | null;
  secondarySpecialization?: Specialization | string | null;
  experienceLevel?: string | null;
  workType?: string | null;
  publishedAt?: Date | null;
  skills?: string[];
  description?: string | null;
}

/**
 * Explicitly maps database job records into strongly-typed ScorableJob models,
 * validating required fields and eliminating unsafe unchecked casts.
 */
export function mapToScorableJob(job: RawDatabaseJob): ScorableJob {
  return {
    id: job.id,
    title: job.title,
    company: job.company ?? null,
    primarySpecialization: (job.primarySpecialization as Specialization) ?? null,
    secondarySpecialization: (job.secondarySpecialization as Specialization) ?? null,
    remoteScope: job.remoteScope,
    country: job.country,
    location: job.location,
    workType: job.workType,
    source: job.source,
    url: job.url,
    applicationUrl: job.applicationUrl,
    experienceLevel: job.experienceLevel,
    publishedAt: job.publishedAt,
    publicationDate: job.publishedAt,
    ...(Array.isArray(job.skills) ? { skills: job.skills } : {}),
    ...(typeof job.description === 'string' ? { description: job.description } : {}),
  };
}

/**
 * Builds database-level regional eligibility filter matching hard-filter taxonomy.
 * Applies criteria at the repository layer to prevent truncating candidate results.
 */
export function buildDatabaseRegionFilter(regionPref: RegionPreference): RegionQueryFilter {
  if (regionPref === RegionPrefEnum.BOTH) {
    return {};
  }

  const arabCountries = Array.from(ARAB_COUNTRY_CODES);
  const arabSources = Array.from(ARAB_SOURCES);

  if (regionPref === RegionPrefEnum.ARAB) {
    return {
      OR: [
        { remoteScope: 'WORLDWIDE' },
        { country: { in: arabCountries } },
        { source: { in: arabSources } },
      ],
    };
  }

  // INTERNATIONAL: Exclude on-site local roles restricted to Arab countries
  return {
    OR: [{ remoteScope: 'WORLDWIDE' }, { country: { notIn: arabCountries } }, { country: null }],
  };
}

/**
 * Filters raw candidate rows by status, freshness, URL validity, negative exclusions,
 * region, and experience compatibility, then scores them via EquivalenceMatchingService.
 */
export function filterAndScoreExplorerCandidates(
  rawJobs: readonly JobEntity[],
  params: {
    specializations: Specialization[];
    regionPreference: RegionPreference;
    targetMarkets?: MarketScope[];
    targetCountry?: string | null;
    frameworks?: string[];
    frameworkFilterMode?: FrameworkFilterMode;
    preferenceHash: string;
    experienceLevel?: string | null;
    workType?: string | null;
    cutoffDate: Date;
  },
): ExplorerJobItem[] {
  const {
    specializations,
    regionPreference,
    targetMarkets,
    targetCountry,
    frameworks,
    frameworkFilterMode,
    preferenceHash,
    experienceLevel,
    workType,
    cutoffDate,
  } = params;

  const regionallyFiltered = rawJobs.filter((job) => {
    if (job.status && job.status !== 'ACTIVE') {
      return false;
    }
    if (job.analysisStatus && job.analysisStatus !== 'READY') {
      return false;
    }
    const jobDate = job.publishedAt ?? job.scrapedAt;
    if (jobDate && jobDate.getTime() < cutoffDate.getTime()) {
      return false;
    }
    if (isPaywalledOrMiddlemanUrl(job.applicationUrl || job.url)) {
      return false;
    }

    return (
      !/job_list|with-salaries|search\?|create_job|create_widget/i.test(job.url) &&
      !negativeExclusionMatcher.evaluate(job.title).isExcluded &&
      hardFilterEngine.isMarketCompatible(
        {
          id: job.id,
          title: job.title,
          primarySpecialization: (job.primarySpecialization as Specialization) ?? null,
          secondarySpecialization: (job.secondarySpecialization as Specialization) ?? null,
          remoteScope: job.remoteScope,
          country: job.country,
          location: job.location,
          workType: job.workType,
          source: job.source,
          experienceLevel: job.experienceLevel,
        },
        {
          specializations,
          regionPreference,
          targetMarkets,
          targetCountry,
          experienceLevel,
        },
      ) &&
      hardFilterEngine.isExperienceCompatible(
        {
          id: job.id,
          title: job.title,
          experienceLevel: job.experienceLevel,
        },
        experienceLevel,
      )
    );
  });

  if (regionallyFiltered.length === 0) {
    return [];
  }

  const scorableJobs = regionallyFiltered.map((j) => mapToScorableJob(j as RawDatabaseJob));
  const matcher = new EquivalenceMatchingService();
  const scoredJobs = matcher.matchGroup(
    {
      preferenceHash,
      specializations,
      regionPreference,
      targetMarkets,
      targetCountry,
      ...(frameworks && frameworks.length > 0 ? { frameworks } : {}),
      ...(frameworkFilterMode ? { frameworkFilterMode } : {}),
      experienceLevel: experienceLevel ?? null,
      workType: workType ?? null,
      userIds: [],
    },
    scorableJobs,
  );

  const rawJobSourceMap = new Map<string, string>();
  for (const rj of rawJobs) {
    if (rj.id && rj.source) {
      rawJobSourceMap.set(rj.id, rj.source);
    }
  }

  return scoredJobs.map((item) => {
    const rawCompany =
      'company' in item.job ? String((item.job as { company?: unknown }).company || '') : '';
    const jobId = item.job.id as string;
    const jobSource =
      ('source' in item.job ? (item.job as { source?: string }).source : undefined) ||
      rawJobSourceMap.get(jobId) ||
      null;

    return {
      id: jobId,
      title: item.job.title || 'Untitled Role',
      company: sanitizeCompanyName(rawCompany),
      source: jobSource,
      url: item.job.url || item.job.applicationUrl || '',
      applicationUrl: item.job.applicationUrl,
      location: item.job.location,
      country: item.job.country,
      remoteScope: item.job.remoteScope,
      experienceLevel: item.job.experienceLevel,
      score: item.scoring.score,
      ...(item.scoring.breakdown.frameworkScore !== undefined
        ? { frameworkScore: item.scoring.breakdown.frameworkScore }
        : {}),
      primarySpecialization: (item.job.primarySpecialization as Specialization) ?? null,
      secondarySpecialization: (item.job.secondarySpecialization as Specialization) ?? null,
      publishedAt: item.job.publishedAt ?? null,
    };
  });
}

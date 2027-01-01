import { load } from 'cheerio';
import ms from 'ms';
import { RemoteScope, WorkType } from '../../shared/types/domain.types.js';
import type { JobEntity } from '../jobs/repositories/job.repository.interface.js';
import {
  isPlaceholderCompany,
  sanitizeCompanyName,
} from '../jobs/sanitization/companySanitizer.js';

const DEFAULT_VALID_THROUGH_MS = ms('21d');
const MAX_DESCRIPTION_CHARS = 5000;
const PLACEHOLDER_LOCATION_RE = /^(?:not\s+specified|unspecified|unknown|n\/?a|none|null|tbd|-+)$/i;
const REMOTE_HINT_RE =
  /\b(?:fully\s+remote|100%\s+remote|remote[- ]first|work\s+from\s+home|telecommute)\b|\bremote\s+(?:[a-z-]+\s+)?(?:company|role|position|job|work|team|startup)\b|^\s*remote\s*$|عن\s*بُعد|عن\s*بعد/i;

function stripHtmlToPlainText(raw: string): string {
  if (!raw.includes('<') && !raw.includes('&')) {
    return raw.replace(/\s+/g, ' ').trim();
  }
  const $ = load(raw);
  $('script, style').remove();
  $('p, div, li, br, h1, h2, h3, h4, h5, h6, tr').after(' ');
  return $.root().text().replace(/\s+/g, ' ').trim();
}

function mapEmploymentType(
  workType: WorkType | string,
  title: string,
  plainDesc: string,
): string | undefined {
  switch (workType) {
    case WorkType.FULL_TIME:
      return 'FULL_TIME';
    case WorkType.PART_TIME:
      return 'PART_TIME';
    case WorkType.CONTRACT:
      return 'CONTRACTOR';
    case WorkType.INTERNSHIP:
      return 'INTERN';
    default: {
      const sample = `${title} ${plainDesc.slice(0, 2500)}`;
      if (/\bfull[- ]?time\b|دوام كامل/i.test(sample)) return 'FULL_TIME';
      if (/\bpart[- ]?time\b|دوام جزئي/i.test(sample)) return 'PART_TIME';
      if (/\bintern(?:ship)?\b|تدريب/i.test(sample)) return 'INTERN';
      if (/\bcontract(?:or)?\b|\bfreelance\b/i.test(sample)) return 'CONTRACTOR';
      return undefined;
    }
  }
}

function resolveValidThroughIso(job: JobEntity): string {
  const anchor = job.lastSeenAt ?? job.publishedAt ?? job.scrapedAt;
  return new Date(anchor.getTime() + DEFAULT_VALID_THROUGH_MS).toISOString();
}

function extractCountryFromLocality(locality: string): string | undefined {
  const parts = locality
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) {
    return undefined;
  }
  const last = parts[parts.length - 1];
  if (PLACEHOLDER_LOCATION_RE.test(last) || /^remote$/i.test(last)) {
    return undefined;
  }
  return last;
}

function buildJobLocation(
  job: JobEntity,
): { '@type': 'Place'; address: Record<string, string> } | undefined {
  const rawLocality = job.location?.trim() ?? '';
  const locality = rawLocality && !PLACEHOLDER_LOCATION_RE.test(rawLocality) ? rawLocality : '';
  const rawCountry = job.country?.trim() ?? '';
  const country =
    rawCountry && !PLACEHOLDER_LOCATION_RE.test(rawCountry)
      ? rawCountry
      : locality
        ? extractCountryFromLocality(locality)
        : undefined;

  if (!locality && !country) {
    return undefined;
  }

  const address: Record<string, string> = { '@type': 'PostalAddress' };
  if (locality) {
    address.addressLocality = locality;
  }
  if (country) {
    address.addressCountry = country;
  }

  return {
    '@type': 'Place',
    address,
  };
}

/**
 * Builds a Schema.org `JobPosting` JSON-LD object without inventing missing fields
 * or emitting `undefined` values.
 */
export function buildJobPostingJsonLd(
  job: JobEntity,
  canonicalUrl: string,
): Record<string, unknown> {
  const cleanTitle = job.title.trim();
  const plainDesc = stripHtmlToPlainText(job.description || '');
  const description = (plainDesc || cleanTitle).slice(0, MAX_DESCRIPTION_CHARS);
  const datePosted = (job.publishedAt ?? job.scrapedAt).toISOString();
  const validThrough = resolveValidThroughIso(job);
  const employmentType = mapEmploymentType(job.workType, cleanTitle, plainDesc);
  const company = sanitizeCompanyName(job.company);

  const payload: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: cleanTitle,
    description,
    datePosted,
    validThrough,
    directApply: true,
    url: canonicalUrl,
    identifier: {
      '@type': 'PropertyValue',
      name: 'DeployMe',
      value: job.id,
    },
  };

  if (employmentType) {
    payload.employmentType = employmentType;
  }

  if (company && !isPlaceholderCompany(company)) {
    payload.hiringOrganization = {
      '@type': 'Organization',
      name: company,
    };
  }

  const isRemote =
    job.remoteScope === RemoteScope.WORLDWIDE ||
    job.remoteScope === RemoteScope.REGION ||
    (job.remoteScope === RemoteScope.UNKNOWN &&
      (REMOTE_HINT_RE.test(job.location ?? '') ||
        REMOTE_HINT_RE.test(`${cleanTitle} ${plainDesc.slice(0, 800)}`)));

  if (isRemote) {
    payload.jobLocationType = 'TELECOMMUTE';
    const country = job.country?.trim();
    if (country && !PLACEHOLDER_LOCATION_RE.test(country)) {
      payload.applicantLocationRequirements = {
        '@type': 'Country',
        name: country,
      };
    }
  } else {
    const jobLocation = buildJobLocation(job);
    if (jobLocation) {
      payload.jobLocation = jobLocation;
    }
  }

  return payload;
}

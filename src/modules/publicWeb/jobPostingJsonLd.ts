import ms from 'ms';
import { RemoteScope, WorkType } from '../../shared/types/domain.types.js';
import type { JobEntity } from '../jobs/repositories/job.repository.interface.js';
import { sanitizeCompanyName } from '../jobs/sanitization/companySanitizer.js';
import { isPlaceholderCompany } from '../jobs/sanitization/companySanitizer.js';

const DEFAULT_VALID_THROUGH_MS = ms('21d');
const MAX_DESCRIPTION_CHARS = 5000;

function stripHtmlToPlainText(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function mapEmploymentType(workType: WorkType | string): string | undefined {
  switch (workType) {
    case WorkType.FULL_TIME:
      return 'FULL_TIME';
    case WorkType.PART_TIME:
      return 'PART_TIME';
    case WorkType.CONTRACT:
      return 'CONTRACTOR';
    case WorkType.INTERNSHIP:
      return 'INTERN';
    default:
      return undefined;
  }
}

function resolveValidThroughIso(job: JobEntity): string {
  const anchor = job.lastSeenAt ?? job.publishedAt ?? job.scrapedAt;
  return new Date(anchor.getTime() + DEFAULT_VALID_THROUGH_MS).toISOString();
}

function buildJobLocation(
  job: JobEntity,
): { '@type': 'Place'; address: Record<string, string> } | undefined {
  const locality = job.location?.trim();
  const country = job.country?.trim();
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
  const employmentType = mapEmploymentType(job.workType);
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
    job.remoteScope === RemoteScope.WORLDWIDE || job.remoteScope === RemoteScope.REGION;

  if (isRemote) {
    payload.jobLocationType = 'TELECOMMUTE';
    if (job.country?.trim()) {
      payload.applicantLocationRequirements = {
        '@type': 'Country',
        name: job.country.trim(),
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

import * as cheerio from 'cheerio';
import type { Job, JobSourceType } from '../../job.types.js';
import { RemoteScope } from '../../../../shared/types/domain.types.js';
import { WorkType } from '../../../../shared/types/job.js';
import { sanitizeSingleLine } from '../../sanitization/htmlSanitizer.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';
import { normalizeTargetCountry } from '../../../preferences/marketScope.taxonomy.js';
import { isListingOlderThan, type PageParseResult } from './paginatedSourceCollector.js';
import {
  REMOTE_HINT_RE,
  buildNormalizedScrapedJob,
  isPaywalledOrMiddlemanUrl,
  resolveAbsoluteUrl,
  resolveWorkMode,
} from './regionalJobSupport.js';
import logger from '../../../../shared/utils/logger.js';

export interface JsonLdParseOptions {
  source: JobSourceType;
  baseUrl: string;
  fallbackCompany: string;
  fallbackLocation: string;
  defaultRemote?: boolean;
  skills?: string[];
  maxAgeMs: number;
  now: Date;
}

function collectJsonLdNodes(node: unknown, output: Record<string, unknown>[]): void {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectJsonLdNodes(item, output);
    }
    return;
  }
  if (typeof node !== 'object') return;

  const record = node as Record<string, unknown>;
  if (Array.isArray(record['@graph'])) {
    collectJsonLdNodes(record['@graph'], output);
  }
  if (Array.isArray(record.itemListElement)) {
    for (const entry of record.itemListElement) {
      if (entry && typeof entry === 'object') {
        const item = (entry as Record<string, unknown>).item ?? entry;
        collectJsonLdNodes(item, output);
      }
    }
  }

  const rawType = record['@type'];
  const types = Array.isArray(rawType) ? rawType : [rawType];
  if (types.some((t) => typeof t === 'string' && t.toLowerCase() === 'jobposting')) {
    output.push(record);
  }
}

function extractJsonLdCountry(jobLocation: unknown): string | undefined {
  const entry = Array.isArray(jobLocation) ? jobLocation[0] : jobLocation;
  if (!entry || typeof entry !== 'object') return undefined;
  const loc = entry as Record<string, unknown>;
  const address = loc.address as Record<string, unknown> | undefined;
  if (!address || typeof address !== 'object') return undefined;
  const rawCountry = address.addressCountry;
  const countryStr =
    typeof rawCountry === 'string'
      ? rawCountry
      : rawCountry &&
          typeof rawCountry === 'object' &&
          typeof (rawCountry as Record<string, unknown>).name === 'string'
        ? String((rawCountry as Record<string, unknown>).name)
        : '';
  return normalizeTargetCountry(countryStr) ?? undefined;
}

function extractApplicantLocationRequirements(rawReq: unknown): string[] {
  if (!rawReq) return [];
  const entries = Array.isArray(rawReq) ? rawReq : [rawReq];
  const results: string[] = [];

  for (const item of entries) {
    if (typeof item === 'string' && item.trim()) {
      results.push(item.trim());
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      if (typeof rec.name === 'string' && rec.name.trim()) {
        results.push(rec.name.trim());
      } else if (rec.address && typeof rec.address === 'object') {
        const country = (rec.address as Record<string, unknown>).addressCountry;
        if (typeof country === 'string' && country.trim()) {
          results.push(country.trim());
        }
      }
    }
  }
  return results;
}

function resolveJsonLdScopeAndCountry(
  node: Record<string, unknown>,
  rawLocation: string,
  isTelecommute: boolean,
): { location: string; country?: string; remoteScope?: RemoteScope } {
  const reqs = extractApplicantLocationRequirements(node.applicantLocationRequirements);
  const jobLocCountry = extractJsonLdCountry(node.jobLocation);

  if (reqs.length > 0) {
    const reqText = reqs.join(', ');
    const location = rawLocation || reqText;
    if (reqs.length === 1) {
      const code = normalizeTargetCountry(reqs[0]);
      if (code) {
        return { location, country: code, remoteScope: RemoteScope.COUNTRY };
      }
      if (/\b(?:worldwide|anywhere|global)\b/i.test(reqs[0])) {
        return { location, remoteScope: RemoteScope.WORLDWIDE };
      }
    }
    return { location, remoteScope: RemoteScope.REGION };
  }

  if (isTelecommute) {
    const hasExplicitTelecommute =
      String(node.jobLocationType || '').toUpperCase() === 'TELECOMMUTE';
    if (hasExplicitTelecommute && !jobLocCountry) {
      return {
        location: rawLocation || 'Remote (Worldwide)',
        remoteScope: RemoteScope.WORLDWIDE,
      };
    }
    return {
      location: rawLocation,
      ...(jobLocCountry ? { country: jobLocCountry } : {}),
    };
  }

  if (jobLocCountry) {
    return {
      location: rawLocation,
      country: jobLocCountry,
      remoteScope: RemoteScope.COUNTRY,
    };
  }

  return { location: rawLocation };
}
function extractJsonLdLocation(jobLocation: unknown): string {
  const entry = Array.isArray(jobLocation) ? jobLocation[0] : jobLocation;
  if (!entry || typeof entry !== 'object') return '';
  const loc = entry as Record<string, unknown>;
  if (typeof loc.name === 'string' && loc.name.trim()) {
    return loc.name.trim();
  }
  const address = loc.address as Record<string, unknown> | undefined;
  if (!address || typeof address !== 'object') return '';

  return [address.addressLocality, address.addressRegion, address.addressCountry]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim())
    .join(', ');
}

function resolveFallbackJsonLdLocation(node: Record<string, unknown>): string {
  return extractJsonLdLocation(node.jobLocation);
}

/**
 * Extracts Schema.org `JobPosting` JSON-LD records from HTML before falling back to DOM selectors.
 */
export function extractJsonLdJobPostings(
  html: string,
  options: JsonLdParseOptions,
): PageParseResult<Job> {
  const $ = cheerio.load(html);
  const nodes: Record<string, unknown>[] = [];

  for (const script of $('script[type="application/ld+json"]').toArray()) {
    const raw = $(script).html()?.trim();
    if (!raw) continue;
    try {
      collectJsonLdNodes(JSON.parse(raw), nodes);
    } catch (err: unknown) {
      logger.debug(`[${options.source}] Invalid JSON-LD block ignored: ${(err as Error).message}`);
    }
  }

  const items: Job[] = [];
  let reachedStaleCutoff = false;

  for (const node of nodes) {
    const title = typeof node.title === 'string' ? sanitizeSingleLine(node.title) : '';
    const rawUrl = typeof node.url === 'string' ? node.url : '';
    const link = resolveAbsoluteUrl(rawUrl, options.baseUrl);

    if (!title || !link || isPaywalledOrMiddlemanUrl(link)) {
      continue;
    }

    const explicitDate = tryParsePublicationDate(
      typeof node.datePosted === 'string' ? node.datePosted : undefined,
      options.now,
    );
    if (isListingOlderThan(explicitDate, options.maxAgeMs, options.now)) {
      reachedStaleCutoff = true;
      break;
    }

    const org = node.hiringOrganization as Record<string, unknown> | undefined;
    const company =
      (org && typeof org.name === 'string' ? org.name : '') || options.fallbackCompany;
    const extractedLoc = resolveFallbackJsonLdLocation(node);
    const rawDesc = typeof node.description === 'string' ? node.description : '';
    const isTelecommute =
      Boolean(options.defaultRemote) ||
      String(node.jobLocationType || '').toUpperCase() === 'TELECOMMUTE' ||
      REMOTE_HINT_RE.test(`${title} ${extractedLoc}`);
    const geo = resolveJsonLdScopeAndCountry(node, extractedLoc, isTelecommute);
    const location = geo.location || options.fallbackLocation;
    const workType = resolveWorkMode(`${title} ${location} ${rawDesc}`, {
      remote: isTelecommute,
    });

    items.push(
      buildNormalizedScrapedJob({
        title,
        company,
        source: options.source,
        url: link,
        location,
        country: geo.country,
        remote: workType === WorkType.REMOTE,
        remoteScope: geo.remoteScope,
        workType,
        description: rawDesc || undefined,
        skills: options.skills,
        publishedAt: explicitDate ?? options.now,
        now: options.now,
      }),
    );
  }

  return { items, reachedStaleCutoff };
}

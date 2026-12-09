import * as cheerio from 'cheerio';
import type { Job, JobSourceType } from '../job.types.js';
import { sanitizeSingleLine } from '../sanitization/htmlSanitizer.js';
import { tryParsePublicationDate } from '../sanitization/dateNormalizer.js';
import { isListingOlderThan, type PageParseResult } from './paginatedSourceCollector.js';
import {
  REMOTE_HINT_RE,
  buildNormalizedScrapedJob,
  isDeferredInternship,
  resolveAbsoluteUrl,
} from './regionalJobSupport.js';
import logger from '../../../shared/utils/logger.js';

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
    const employmentType = typeof node.employmentType === 'string' ? node.employmentType : '';

    if (!title || !link || isDeferredInternship(title, employmentType, link)) {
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
    const location = extractJsonLdLocation(node.jobLocation) || options.fallbackLocation;
    const isTelecommute =
      options.defaultRemote ||
      String(node.jobLocationType || '').toUpperCase() === 'TELECOMMUTE' ||
      REMOTE_HINT_RE.test(`${title} ${location}`);

    items.push(
      buildNormalizedScrapedJob({
        title,
        company,
        source: options.source,
        url: link,
        location,
        remote: isTelecommute,
        description: typeof node.description === 'string' ? node.description : undefined,
        skills: options.skills,
        publishedAt: explicitDate ?? options.now,
        now: options.now,
      }),
    );
  }

  return { items, reachedStaleCutoff };
}

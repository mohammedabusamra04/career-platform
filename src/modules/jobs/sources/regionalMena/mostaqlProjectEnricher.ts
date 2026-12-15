import * as cheerio from 'cheerio';
import ms from 'ms';
import type { Job } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { ExperienceLevel, WorkType } from '../../../../shared/types/job.js';
import logger from '../../../../shared/utils/logger.js';

export interface MostaqlCandidateProject {
  title: string;
  url: string;
  briefDescription: string;
  publishedAt?: Date;
}

const MAX_ENRICHED_CANDIDATES = 24;
const ENRICHMENT_CONCURRENCY = 6;
const ENRICHMENT_TIMEOUT_MS = ms('2.5s');

/**
 * Enriches Mostaql candidate projects with detail-page descriptions and real skill tags
 * under bounded concurrency, gracefully falling back to card metadata on timeouts or caps.
 */
export async function enrichMostaqlCandidates(
  candidates: MostaqlCandidateProject[],
  headers: Record<string, string>,
): Promise<Job[]> {
  const toEnrich = candidates.slice(0, MAX_ENRICHED_CANDIDATES);
  const remainder = candidates.slice(MAX_ENRICHED_CANDIDATES);

  const enrichedResults: Array<Job | null> = new Array(toEnrich.length);
  let index = 0;

  const worker = async (): Promise<void> => {
    while (index < toEnrich.length) {
      const i = index++;
      enrichedResults[i] = await enrichSingleProject(toEnrich[i], headers);
    }
  };

  const workerCount = Math.min(ENRICHMENT_CONCURRENCY, toEnrich.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const jobs = enrichedResults.filter((job): job is Job => job !== null);
  for (const candidate of remainder) {
    jobs.push(buildMostaqlJob(candidate, []));
  }

  return jobs;
}

async function enrichSingleProject(
  candidate: MostaqlCandidateProject,
  headers: Record<string, string>,
): Promise<Job | null> {
  try {
    const response = await fetch(candidate.url, {
      headers,
      signal: AbortSignal.timeout(ENRICHMENT_TIMEOUT_MS),
    });

    if (!response.ok) {
      return buildMostaqlJob(candidate, []);
    }

    const html = await response.text();
    const $ = cheerio.load(html);

    const pageStatus = $(
      '.project-meta, .meta-table, .project-status, .badge, .project__status, .status',
    ).text();
    if (/مغلق|مكتمل|قيد التنفيذ|ملغي|منتهي/i.test(pageStatus)) {
      return null;
    }

    const fullDescription = $(
      '#project-details, .project__brief, .project-details, .card--desc, .o-card__description, .project-brief',
    )
      .first()
      .text()
      .trim();

    const skills: string[] = [];
    $('a[href*="/skills/"], .skills a, ul.tags a, .tag, a.skills__item').each((_, sEl) => {
      const tag = $(sEl).text().trim();
      if (tag && tag.length < 50 && !skills.includes(tag)) {
        skills.push(tag);
      }
    });

    return buildMostaqlJob(candidate, skills, fullDescription || candidate.briefDescription);
  } catch (err: unknown) {
    logger.debug(
      `[MostaqlJobSource] Failed fetching project details for ${candidate.url}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    return buildMostaqlJob(candidate, []);
  }
}

export function buildMostaqlJob(
  candidate: MostaqlCandidateProject,
  skills: string[],
  description?: string,
): Job {
  const publishedAt = candidate.publishedAt ?? new Date();
  return {
    title: candidate.title,
    company: 'مستقل (مشروع فريلانس)',
    source: JobSourceType.MOSTAQEL,
    applicationUrl: candidate.url,
    url: candidate.url,
    location: 'عن بعد (Freelance)',
    country: undefined,
    remote: true,
    workType: WorkType.REMOTE,
    experienceLevel: ExperienceLevel.UNKNOWN,
    description: description || candidate.briefDescription,
    skills,
    publicationDate: publishedAt,
    publishedAt,
    scrapedAt: new Date(),
  };
}

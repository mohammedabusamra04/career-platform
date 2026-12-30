import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { FingerprintService } from '../modules/deduplication/fingerprint.service.js';
import type {
  IJobRepository,
  JobEntity,
} from '../modules/jobs/repositories/job.repository.interface.js';
import { jobRepository } from '../modules/jobs/repositories/prismaJob.repository.js';
import { isPlaceholderCompany } from '../modules/jobs/sanitization/companySanitizer.js';
import { prisma } from '../shared/database/prisma.service.js';
import logger from '../shared/utils/logger.js';

export interface MergeDuplicateGroupPlan {
  identityKey: string;
  title: string;
  cleanUrl: string;
  winnerId: string;
  winnerCompany: string;
  loserIds: string[];
  loserCompanies: string[];
}

export interface MergePlaceholderDuplicatesSummary {
  dryRun: boolean;
  scannedActiveJobs: number;
  duplicateGroups: number;
  losersToClose: number;
  movedSentJobs: number;
  closedJobs: number;
  groups: MergeDuplicateGroupPlan[];
}

export interface MergePlaceholderDuplicatesOptions {
  commit?: boolean;
  log?: (line: string) => void;
}

type JobIdentityCandidate = Pick<
  JobEntity,
  'id' | 'title' | 'company' | 'url' | 'applicationUrl' | 'publishedAt' | 'createdAt'
>;

type MergeRepository = Pick<
  IJobRepository,
  'findActiveJobs' | 'findActiveJobIdentities' | 'markJobAsClosed' | 'reassignSentJobs'
>;

/**
 * Picks the canonical surviving job row: prefers any real employer over placeholders,
 * then breaks ties by earliest publishedAt, earliest createdAt, and lexical id.
 */
export function selectWinnerAndLosers<T extends JobIdentityCandidate>(
  candidates: T[],
): {
  winner: T;
  losers: T[];
} {
  const sorted = [...candidates].sort((a, b) => {
    const aPlaceholder = isPlaceholderCompany(a.company) ? 1 : 0;
    const bPlaceholder = isPlaceholderCompany(b.company) ? 1 : 0;
    if (aPlaceholder !== bPlaceholder) {
      return aPlaceholder - bPlaceholder;
    }

    const publishedDiff = a.publishedAt.getTime() - b.publishedAt.getTime();
    if (publishedDiff !== 0) {
      return publishedDiff;
    }

    const createdDiff = a.createdAt.getTime() - b.createdAt.getTime();
    if (createdDiff !== 0) {
      return createdDiff;
    }

    return a.id.localeCompare(b.id);
  });

  return {
    winner: sorted[0]!,
    losers: sorted.slice(1),
  };
}

/**
 * Groups ACTIVE jobs by canonical title + clean URL, keeps the real-employer or oldest row,
 * reassigns SentJob rows via IJobRepository, and closes losers as "duplicate" when commit=true.
 */
export async function runMergePlaceholderDuplicates(
  repo: MergeRepository = jobRepository,
  options: MergePlaceholderDuplicatesOptions = {},
): Promise<MergePlaceholderDuplicatesSummary> {
  const commit = Boolean(options.commit);
  const dryRun = !commit;
  const emit = options.log ?? ((line: string) => console.log(line));
  const fpService = new FingerprintService();

  const activeJobs: JobIdentityCandidate[] = repo.findActiveJobIdentities
    ? await repo.findActiveJobIdentities()
    : await repo.findActiveJobs();
  const grouped = new Map<string, { cleanUrl: string; rows: JobIdentityCandidate[] }>();

  for (const job of activeJobs) {
    const canonicalTitle = fpService.canonicalizeTitle(job.title || '');
    const cleanUrl = fpService.canonicalizeUrl(job.applicationUrl || job.url || '');
    if (!canonicalTitle || !cleanUrl) {
      continue;
    }

    const identityKey = `${canonicalTitle}|${cleanUrl}`;
    const existingGroup = grouped.get(identityKey);
    if (existingGroup) {
      existingGroup.rows.push(job);
    } else {
      grouped.set(identityKey, { cleanUrl, rows: [job] });
    }
  }

  const groups: MergeDuplicateGroupPlan[] = [];
  let losersToClose = 0;

  for (const [identityKey, entry] of grouped.entries()) {
    if (entry.rows.length < 2) {
      continue;
    }

    const { winner, losers } = selectWinnerAndLosers(entry.rows);
    losersToClose += losers.length;
    groups.push({
      identityKey,
      title: winner.title,
      cleanUrl: entry.cleanUrl,
      winnerId: winner.id,
      winnerCompany: winner.company,
      loserIds: losers.map((loser) => loser.id),
      loserCompanies: losers.map((loser) => loser.company),
    });
  }

  const modeLabel = dryRun ? 'DRY-RUN' : 'COMMIT';
  emit(
    `[${modeLabel}] Scanned ${activeJobs.length} ACTIVE job(s); found ${groups.length} duplicate group(s) (${losersToClose} loser row(s)).`,
  );

  let movedSentJobs = 0;
  let closedJobs = 0;

  for (const group of groups) {
    emit(
      `[${modeLabel}] Group "${group.title}" (${group.cleanUrl}): keep=${group.winnerId} (${group.winnerCompany}), close=${group.loserIds.join(',')} [${group.loserCompanies.join(', ')}]`,
    );

    if (!commit) {
      continue;
    }

    if (repo.reassignSentJobs) {
      movedSentJobs += await repo.reassignSentJobs(group.loserIds, group.winnerId);
    }

    for (const loserId of group.loserIds) {
      await repo.markJobAsClosed(loserId, 'duplicate');
      closedJobs++;
    }
  }

  if (commit) {
    logger.info(
      `[MergePlaceholderDuplicates] Closed ${closedJobs} duplicate job(s) across ${groups.length} group(s), moved ${movedSentJobs} SentJob reference(s).`,
    );
  }

  return {
    dryRun,
    scannedActiveJobs: activeJobs.length,
    duplicateGroups: groups.length,
    losersToClose,
    movedSentJobs,
    closedJobs,
    groups,
  };
}

export function parseCommitFlag(argv: string[]): boolean {
  if (argv.includes('--dry-run')) {
    return false;
  }
  return argv.includes('--commit');
}

async function main(): Promise<void> {
  const commit = parseCommitFlag(process.argv.slice(2));
  try {
    await runMergePlaceholderDuplicates(jobRepository, { commit });
    await prisma.disconnect();
    process.exit(0);
  } catch (err: unknown) {
    logger.error(
      `[MergePlaceholderDuplicates] Failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    await prisma.disconnect().catch(() => undefined);
    process.exit(1);
  }
}

const isMainEntry =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainEntry) {
  void main();
}

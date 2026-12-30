import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ms from 'ms';
import {
  jobLinkVerifier,
  type IJobLinkVerifier,
  type JobLinkSweepVerdict,
} from '../modules/jobs/job.linkVerifier.js';
import type { IJobRepository } from '../modules/jobs/repositories/job.repository.interface.js';
import { jobRepository } from '../modules/jobs/repositories/prismaJob.repository.js';
import { prisma } from '../shared/database/prisma.service.js';
import logger from '../shared/utils/logger.js';

export const DEFAULT_LINK_SWEEP_LIMIT = 100;
export const DEFAULT_LINK_SWEEP_WINDOW_DAYS = 30;
export const DEFAULT_LINK_SWEEP_STALE_HOURS = 24;

export interface LinkSweepOptions {
  limit?: number;
  windowDays?: number;
  staleHours?: number;
  dryRun?: boolean;
  now?: Date;
  verifier?: Pick<IJobLinkVerifier, 'verifyBatchLinks'>;
  log?: (line: string) => void;
}

export interface LinkSweepSummary {
  dryRun: boolean;
  scanned: number;
  live: number;
  dead: number;
  unverified: number;
  updated: number;
  expired: number;
  verdicts: JobLinkSweepVerdict[];
}

type LinkSweepRepository = Pick<
  IJobRepository,
  'findActiveJobsForLinkSweep' | 'recordLinkVerificationResults'
>;

export function parseLinkSweepArgs(argv: string[]): {
  limit: number;
  dryRun: boolean;
} {
  let limit = DEFAULT_LINK_SWEEP_LIMIT;
  const dryRun = argv.includes('--dry-run');

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith('--limit=')) {
      const parsed = Number.parseInt(arg.slice('--limit='.length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = parsed;
      }
    } else if (arg === '--limit' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = parsed;
      }
    }
  }

  return { limit, dryRun };
}

export async function runLinkSweep(
  repo: LinkSweepRepository = jobRepository,
  options: LinkSweepOptions = {},
): Promise<LinkSweepSummary> {
  if (!repo.findActiveJobsForLinkSweep || !repo.recordLinkVerificationResults) {
    throw new Error('JobRepository does not implement link sweep methods');
  }

  const limit = Math.max(1, Math.floor(options.limit ?? DEFAULT_LINK_SWEEP_LIMIT));
  const windowDays = options.windowDays ?? DEFAULT_LINK_SWEEP_WINDOW_DAYS;
  const staleHours = options.staleHours ?? DEFAULT_LINK_SWEEP_STALE_HOURS;
  const dryRun = Boolean(options.dryRun);
  const now = options.now ?? new Date();
  const verifier = options.verifier ?? jobLinkVerifier;
  const emit = options.log ?? ((line: string) => console.log(line));

  const since = new Date(now.getTime() - windowDays * ms('1d'));
  const staleBefore = new Date(now.getTime() - staleHours * ms('1h'));

  const candidates = await repo.findActiveJobsForLinkSweep({
    since,
    staleBefore,
    limit,
  });

  const verdicts = verifier.verifyBatchLinks
    ? await verifier.verifyBatchLinks(candidates, { limit })
    : [];

  let live = 0;
  let dead = 0;
  let unverified = 0;
  for (const verdict of verdicts) {
    if (verdict.linkStatus === 'LIVE') live++;
    else if (verdict.linkStatus === 'DEAD') dead++;
    else unverified++;
  }

  let updated = 0;
  let expired = 0;
  if (!dryRun && verdicts.length > 0) {
    const persisted = await repo.recordLinkVerificationResults(verdicts);
    updated = persisted.updated;
    expired = persisted.expired;
  }

  const mode = dryRun ? 'DRY-RUN' : 'COMMIT';
  emit(
    `[LinkSweep][${mode}] Scanned ${candidates.length} job(s): LIVE=${live}, DEAD=${dead}, UNVERIFIED=${unverified}, persisted=${updated}, expired=${expired}.`,
  );

  return {
    dryRun,
    scanned: candidates.length,
    live,
    dead,
    unverified,
    updated,
    expired,
    verdicts,
  };
}

async function main(): Promise<void> {
  const { limit, dryRun } = parseLinkSweepArgs(process.argv.slice(2));
  try {
    await runLinkSweep(jobRepository, { limit, dryRun });
    await prisma.disconnect();
    process.exit(0);
  } catch (err: unknown) {
    logger.error(`[LinkSweep] Failed: ${err instanceof Error ? err.message : String(err)}`);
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

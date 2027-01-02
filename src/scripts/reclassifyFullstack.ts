import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  deterministicJobClassifier,
  type DeterministicJobClassifier,
} from '../modules/jobs/classifier/job.classifier.js';
import { prisma } from '../shared/database/prisma.service.js';
import { Specialization } from '../shared/types/domain.types.js';
import logger from '../shared/utils/logger.js';

export const DEFAULT_RECLASSIFY_BATCH_SIZE = 100;

export interface ReclassifyFullstackRow {
  id: string;
  title: string;
  company: string;
  source: string;
  location: string | null;
  country: string | null;
  description: string;
  skills: string[];
  primarySpecialization: Specialization | null;
  secondarySpecialization: Specialization | null;
}

export interface ReclassifyFullstackRepository {
  findFullstackBatch(options: {
    cursorId?: string;
    take: number;
  }): Promise<ReclassifyFullstackRow[]>;
  updateJobSpecialization(
    id: string,
    update: {
      primarySpecialization: Specialization | null;
      secondarySpecialization: Specialization | null;
    },
  ): Promise<void>;
}

export interface ReclassifyFullstackOptions {
  dryRun?: boolean;
  limit?: number;
  batchSize?: number;
  classifier?: Pick<DeterministicJobClassifier, 'classify'>;
  log?: (line: string) => void;
}

export interface ReclassifyFullstackSummary {
  dryRun: boolean;
  scanned: number;
  kept: number;
  moved: Map<Specialization, number>;
  unclassified: number;
  updated: number;
}

function parsePositiveIntFlag(argv: readonly string[], flagName: string): number | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith(`${flagName}=`)) {
      const parsed = Number.parseInt(arg.slice(flagName.length + 1), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    } else if (arg === flagName && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    }
  }
  return undefined;
}

/**
 * Parses CLI flags for reclassifyFullstack. Defaults to --dry-run unless --commit is given.
 */
export function parseReclassifyArgs(argv: readonly string[]): {
  dryRun: boolean;
  limit?: number;
  batchSize: number;
} {
  const dryRun = argv.includes('--dry-run') || !argv.includes('--commit');
  const limit = parsePositiveIntFlag(argv, '--limit');
  const batchSize = parsePositiveIntFlag(argv, '--batch-size') ?? DEFAULT_RECLASSIFY_BATCH_SIZE;
  return { dryRun, limit, batchSize };
}

function createPrismaReclassifyRepository(): ReclassifyFullstackRepository {
  return {
    async findFullstackBatch({ cursorId, take }) {
      const rows = await prisma.job.findMany({
        where: {
          primarySpecialization: Specialization.FULLSTACK,
          description: { not: '' },
        },
        orderBy: { id: 'asc' },
        take,
        ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
        select: {
          id: true,
          title: true,
          company: true,
          source: true,
          location: true,
          country: true,
          description: true,
          skills: true,
          primarySpecialization: true,
          secondarySpecialization: true,
        },
      });
      return rows.map((row) => ({
        ...row,
        primarySpecialization: row.primarySpecialization as Specialization | null,
        secondarySpecialization: row.secondarySpecialization as Specialization | null,
      }));
    },
    async updateJobSpecialization(id, update) {
      await prisma.job.update({
        where: { id },
        data: {
          primarySpecialization: update.primarySpecialization,
          secondarySpecialization: update.secondarySpecialization,
        },
      });
    },
  };
}

function formatSummaryLine(summary: ReclassifyFullstackSummary): string {
  const mode = summary.dryRun ? 'DRY-RUN' : 'COMMIT';
  const movedParts = Array.from(summary.moved.entries())
    .filter(([, count]) => count > 0)
    .map(([spec, count]) => `moved=${spec}:${count}`);
  const parts = [
    `FULLSTACK kept=${summary.kept}`,
    ...movedParts,
    `unclassified=${summary.unclassified}`,
  ];
  return `[Reclassify][${mode}] Scanned ${summary.scanned}: ${parts.join(', ')}`;
}

function emitBeforeAfterTable(
  summary: ReclassifyFullstackSummary,
  emit: (line: string) => void,
): void {
  emit('| Track | Before | After |');
  emit('| --- | ---: | ---: |');
  emit(`| FULLSTACK | ${summary.scanned} | ${summary.kept} |`);
  for (const [spec, count] of summary.moved.entries()) {
    if (count > 0) {
      emit(`| ${spec} | 0 | ${count} |`);
    }
  }
  emit(`| Unclassified (null) | 0 | ${summary.unclassified} |`);
}

/**
 * Re-runs the classifier over stored FULLSTACK jobs with descriptions in batches.
 * Dry-run prints the before/after breakdown and performs zero database writes.
 */
export async function runReclassifyFullstack(
  repo: ReclassifyFullstackRepository = createPrismaReclassifyRepository(),
  options: ReclassifyFullstackOptions = {},
): Promise<ReclassifyFullstackSummary> {
  const dryRun = options.dryRun ?? true;
  const limit = options.limit !== undefined ? Math.max(1, Math.floor(options.limit)) : undefined;
  const batchSize = Math.max(1, Math.floor(options.batchSize ?? DEFAULT_RECLASSIFY_BATCH_SIZE));
  const classifier = options.classifier ?? deterministicJobClassifier;
  const emit = options.log ?? ((line: string) => console.log(line));

  const moved = new Map<Specialization, number>();
  let scanned = 0;
  let kept = 0;
  let unclassified = 0;
  let updated = 0;
  let cursorId: string | undefined;

  while (limit === undefined || scanned < limit) {
    const take = limit === undefined ? batchSize : Math.min(batchSize, limit - scanned);
    const batch = await repo.findFullstackBatch({ cursorId, take });
    if (batch.length === 0) {
      break;
    }

    cursorId = batch[batch.length - 1]!.id;

    for (const row of batch) {
      if (row.primarySpecialization !== Specialization.FULLSTACK || !row.description.trim()) {
        continue;
      }

      scanned += 1;
      const classification = classifier.classify({
        title: row.title,
        company: row.company,
        source: row.source,
        location: row.location ?? undefined,
        country: row.country ?? undefined,
        description: row.description,
        skills: row.skills,
      });

      const nextPrimary = classification.isExcluded
        ? null
        : (classification.primarySpecialization ?? null);
      const nextSecondary = classification.isExcluded
        ? null
        : (classification.secondarySpecialization ?? null);

      if (nextPrimary === Specialization.FULLSTACK) {
        kept += 1;
      } else if (nextPrimary === null) {
        unclassified += 1;
      } else {
        moved.set(nextPrimary, (moved.get(nextPrimary) ?? 0) + 1);
      }

      const changed =
        nextPrimary !== row.primarySpecialization || nextSecondary !== row.secondarySpecialization;
      if (!dryRun && changed) {
        await repo.updateJobSpecialization(row.id, {
          primarySpecialization: nextPrimary,
          secondarySpecialization: nextSecondary,
        });
        updated += 1;
      }

      if (limit !== undefined && scanned >= limit) {
        break;
      }
    }

    if (batch.length < take) {
      break;
    }
  }

  const summary: ReclassifyFullstackSummary = {
    dryRun,
    scanned,
    kept,
    moved,
    unclassified,
    updated,
  };

  emitBeforeAfterTable(summary, emit);
  emit(formatSummaryLine(summary));
  return summary;
}

async function main(): Promise<void> {
  const { dryRun, limit, batchSize } = parseReclassifyArgs(process.argv.slice(2));
  try {
    await runReclassifyFullstack(createPrismaReclassifyRepository(), { dryRun, limit, batchSize });
    await prisma.disconnect();
    process.exit(0);
  } catch (err: unknown) {
    logger.error(`[Reclassify] Failed: ${err instanceof Error ? err.message : String(err)}`);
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

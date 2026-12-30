import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { jobRepository } from '../modules/jobs/repositories/prismaJob.repository.js';
import {
  DataNormalizationService,
  type DataNormalizationServiceDeps,
} from '../modules/jobs/normalization/dataNormalization.service.js';
import type {
  NormalizationReport,
  RunNormalizationOptions,
} from '../modules/jobs/normalization/dataNormalization.types.js';
import { prisma } from '../shared/database/prisma.service.js';
import logger from '../shared/utils/logger.js';

export interface ParsedNormalizeCliArgs {
  commit: boolean;
  dryRun: boolean;
  commitToken?: string;
  limit?: number;
  batchSize?: number;
  reportPath?: string;
  deleteNonTech: boolean;
}

function readFlagValue(argv: string[], flag: string): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith(`${flag}=`)) {
      return arg.slice(flag.length + 1);
    }
    if (arg === flag && argv[i + 1] && !argv[i + 1]!.startsWith('--')) {
      return argv[i + 1]!;
    }
  }
  return undefined;
}

function parsePositiveIntFlag(argv: string[], flag: string): number | undefined {
  const raw = readFlagValue(argv, flag);
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function parseNormalizeArgs(argv: string[]): ParsedNormalizeCliArgs {
  const dryRun = argv.includes('--dry-run');
  const commit = !dryRun && argv.includes('--commit');

  return {
    commit,
    dryRun: !commit,
    commitToken: readFlagValue(argv, '--token'),
    limit: parsePositiveIntFlag(argv, '--limit'),
    batchSize: parsePositiveIntFlag(argv, '--batch-size'),
    reportPath: readFlagValue(argv, '--report'),
    deleteNonTech: argv.includes('--delete-non-tech'),
  };
}

export async function runNormalizeCli(
  argv: string[],
  deps: Partial<DataNormalizationServiceDeps> = {},
  options: { log?: (line: string) => void } = {},
): Promise<NormalizationReport> {
  const parsed = parseNormalizeArgs(argv);
  const service = new DataNormalizationService({
    jobRepository: deps.jobRepository ?? jobRepository,
    ...deps,
  });

  const emit = options.log ?? ((line: string) => console.log(line));
  const runOptions: RunNormalizationOptions = {
    commit: parsed.commit,
    dryRun: parsed.dryRun,
    commitToken: parsed.commitToken,
    limit: parsed.limit,
    batchSize: parsed.batchSize,
    reportPath: parsed.reportPath,
    deleteNonTech: parsed.deleteNonTech,
    log: emit,
  };

  return service.run(runOptions);
}

async function main(): Promise<void> {
  try {
    await runNormalizeCli(process.argv.slice(2));
    await prisma.disconnect();
    process.exit(0);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`[DataNormalization] Aborted: ${message}`);
    console.error(`[DataNormalization] Aborted: ${message}`);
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

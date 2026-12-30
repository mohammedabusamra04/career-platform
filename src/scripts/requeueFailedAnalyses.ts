import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { IJobRepository } from '../modules/jobs/repositories/job.repository.interface.js';
import { jobRepository } from '../modules/jobs/repositories/prismaJob.repository.js';
import { prisma } from '../shared/database/prisma.service.js';
import logger from '../shared/utils/logger.js';

export async function runRequeueFailedAnalyses(
  repo: Pick<IJobRepository, 'requeueFailedAnalyses'> = jobRepository,
  batchSize: number = 100,
): Promise<number> {
  if (!repo.requeueFailedAnalyses) {
    throw new Error('JobRepository does not implement requeueFailedAnalyses');
  }
  const requeuedCount = await repo.requeueFailedAnalyses(batchSize);
  logger.info(`[RequeueFailedAnalyses] Re-queued ${requeuedCount} retryable FAILED job(s)`);
  return requeuedCount;
}

async function main(): Promise<void> {
  try {
    const requeuedCount = await runRequeueFailedAnalyses();
    console.log(`Re-queued ${requeuedCount} failed analysis job(s) back to PENDING.`);
    await prisma.disconnect();
    process.exit(0);
  } catch (err: unknown) {
    logger.error(
      `[RequeueFailedAnalyses] Failed: ${err instanceof Error ? err.message : String(err)}`,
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


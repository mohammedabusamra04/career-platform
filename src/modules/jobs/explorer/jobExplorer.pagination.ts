import logger from '../../../shared/utils/logger.js';
import type { ExplorerJobItem, JobSortOrder, KeysetCursor } from './jobExplorer.types.js';

/**
 * Encodes a keyset cursor token containing sort key and job ID tie-breaker.
 */
export function encodeKeysetCursor(cursor: KeysetCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

/**
 * Safely decodes a keyset cursor token.
 */
export function decodeKeysetCursor(token?: string | null): KeysetCursor | null {
  if (!token) return null;
  try {
    const raw = Buffer.from(token, 'base64url').toString('utf-8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.jobId === 'string' && parsed.sortKey !== undefined) {
      return parsed as KeysetCursor;
    }
  } catch (err: unknown) {
    logger.warn(`[JobExplorerService] Failed decoding keyset cursor: ${(err as Error).message}`);
  }
  return null;
}

export interface PaginatedExplorerJobs {
  totalMatches: number;
  currentPage: number;
  totalPages: number;
  jobs: ExplorerJobItem[];
  nextCursor: string | null;
  prevCursor: string | null;
}

/**
 * Deterministic comparator matching explorer LATEST and BEST_MATCH ordering.
 */
export function compareExplorerJobs(
  a: ExplorerJobItem,
  b: ExplorerJobItem,
  sort: JobSortOrder,
): number {
  if (sort === 'LATEST') {
    const timeA = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
    const timeB = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
    if (timeB !== timeA) return timeB - timeA;
    return b.id.localeCompare(a.id);
  }

  const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
  if (scoreDiff !== 0) return scoreDiff;
  const fwDiff = (b.frameworkScore ?? 0) - (a.frameworkScore ?? 0);
  if (fwDiff !== 0) return fwDiff;
  const timeA = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
  const timeB = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
  if (timeB !== timeA) return timeB - timeA;
  return a.id.localeCompare(b.id);
}

/**
 * Returns a sorted copy of explorer candidate items for the given sort order.
 */
export function sortExplorerJobs<T extends ExplorerJobItem>(
  candidates: readonly T[],
  sort: JobSortOrder,
): T[] {
  return [...candidates].sort((a, b) => compareExplorerJobs(a, b, sort));
}

/**
 * Sorts candidate explorer items deterministically and extracts a keyset-paginated slice.
 */
export function sortAndPaginateExplorerJobs(
  candidates: readonly ExplorerJobItem[],
  params: {
    page: number;
    pageSize: number;
    sort: JobSortOrder;
    cursor?: string;
  },
): PaginatedExplorerJobs {
  const { page, pageSize, sort, cursor } = params;
  const sorted = sortExplorerJobs(candidates, sort);

  const totalMatches = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalMatches / pageSize));

  let startIndex = 0;
  const decodedCursor = decodeKeysetCursor(cursor);

  if (decodedCursor) {
    const cursorIndex = sorted.findIndex((item) => item.id === decodedCursor.jobId);
    if (cursorIndex !== -1) {
      startIndex = cursorIndex + 1;
    }
  } else {
    const safeCurrentPage = Math.min(page, totalPages);
    startIndex = (safeCurrentPage - 1) * pageSize;
  }

  const pagedJobs = sorted.slice(startIndex, startIndex + pageSize);
  const currentPage = Math.min(Math.floor(startIndex / pageSize) + 1, totalPages);

  let nextCursor: string | null = null;
  let prevCursor: string | null = null;

  if (pagedJobs.length > 0) {
    const lastJob = pagedJobs[pagedJobs.length - 1];
    if (startIndex + pagedJobs.length < totalMatches) {
      const sortKey =
        sort === 'LATEST'
          ? lastJob.publishedAt
            ? new Date(lastJob.publishedAt).toISOString()
            : ''
          : (lastJob.score ?? 0);
      nextCursor = encodeKeysetCursor({ sortKey, jobId: lastJob.id });
    }

    if (startIndex > 0) {
      const firstJob = pagedJobs[0];
      const sortKey =
        sort === 'LATEST'
          ? firstJob.publishedAt
            ? new Date(firstJob.publishedAt).toISOString()
            : ''
          : (firstJob.score ?? 0);
      prevCursor = encodeKeysetCursor({ sortKey, jobId: firstJob.id });
    }
  }

  return {
    totalMatches,
    currentPage,
    totalPages,
    jobs: pagedJobs,
    nextCursor,
    prevCursor,
  };
}

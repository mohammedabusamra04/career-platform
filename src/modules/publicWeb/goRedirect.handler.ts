import type { Request, Response } from 'express';
import type { ICache } from '../../cache/cache.interface.js';
import { cacheKeys } from '../../cache/cache.keys.js';
import { CACHE_TTL } from '../../cache/cache.ttl.js';
import logger from '../../shared/utils/logger.js';
import type { IJobRepository } from '../jobs/repositories/job.repository.interface.js';

export interface GoRedirectDependencies {
  jobRepository: IJobRepository;
  cache?: ICache;
  recordTelegramLike?: (userId: string, jobId: string) => Promise<unknown>;
}

const SAFE_JOB_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function parseSafeExternalHttpUrl(rawUrl: string): URL | null {
  if (!rawUrl || /[\r\n]/.test(rawUrl)) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

type RedirectResolution = { kind: 'redirect'; url: URL } | { kind: 'gone' } | { kind: 'not_found' };

async function resolveSafeJobRedirect(
  deps: GoRedirectDependencies,
  jobId: string,
  userId: string,
): Promise<RedirectResolution> {
  const job = await deps.jobRepository.findById(jobId);
  if (!job) {
    return { kind: 'not_found' };
  }

  if (job.status === 'EXPIRED' || job.status === 'CLOSED') {
    return { kind: 'gone' };
  }

  const target = (job.applicationUrl || job.url || '').trim();
  const safeTargetUrl = parseSafeExternalHttpUrl(target);
  if (!safeTargetUrl) {
    return { kind: 'not_found' };
  }

  if (userId && deps.recordTelegramLike) {
    void deps.recordTelegramLike(userId, jobId).catch(() => {});
  }

  if (deps.cache) {
    const clickKey = cacheKeys.publicApplyClicks(jobId);
    void deps.cache
      .get<number>(clickKey)
      .then((count) => deps.cache?.set(clickKey, (count ?? 0) + 1, CACHE_TTL.SENT_JOB))
      .catch(() => {});
  }

  logger.info(`[RedirectRoute] Apply click for ${jobId} (source=${userId ? 'telegram' : 'web'})`);
  return { kind: 'redirect', url: safeTargetUrl };
}

function sendValidatedExternalRedirect(res: Response, destinationUrl: URL): void {
  res.writeHead(302, { Location: destinationUrl.href });
  res.end();
}

export function createGoRedirectHandler(deps: GoRedirectDependencies) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      const rawJobId = req.params.jobId;
      const jobId = (Array.isArray(rawJobId) ? rawJobId[0] : rawJobId).trim();
      if (!SAFE_JOB_ID_RE.test(jobId)) {
        res.status(404).send('Job link not found');
        return;
      }

      const userId = typeof req.query.u === 'string' ? req.query.u.trim() : '';
      const outcome = await resolveSafeJobRedirect(deps, jobId, userId);

      if (outcome.kind === 'gone') {
        res.status(410).send('This job posting is no longer available.');
        return;
      }

      if (outcome.kind === 'not_found') {
        res.status(404).send('Job link not found');
        return;
      }

      sendValidatedExternalRedirect(res, outcome.url);
    } catch (err: unknown) {
      logger.warn(
        `[RedirectRoute] Failed redirecting job ${String(req.params.jobId)}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      res.status(500).send('Unable to open job link');
    }
  };
}

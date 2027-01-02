import { Router, type NextFunction, type Request, type Response } from 'express';
import env from '../../config/env.js';
import { AppError } from '../../shared/errors/AppError.js';
import { resolveClientIp } from '../../shared/network/clientIp.js';
import { validateQuery } from '../../shared/middleware/validation.middleware.js';
import {
  KeyedTokenBucketRateLimiter,
  type IKeyedRateLimiter,
} from '../delivery/tokenBucket.rateLimiter.js';
import type { PublicJobsService } from './publicJobs.service.js';
import type { PublicStatsService } from './publicStats.service.js';
import type { PublicJobReportService } from './publicJobReport.service.js';
import {
  publicJobsQuerySchema,
  reportBrokenLinkBodySchema,
  type PublicWebRateLimiters,
} from './publicWeb.types.js';

export interface PublicWebRouterDeps {
  publicJobsService: PublicJobsService;
  publicStatsService: PublicStatsService;
  publicJobReportService: PublicJobReportService;
  rateLimiters?: PublicWebRateLimiters;
}

function createIpRateLimitMiddleware(limiter: IKeyedRateLimiter) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const clientIp = resolveClientIp(req);
    const decision = limiter.consume(clientIp);
    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      next(new AppError('Too many requests, please try again later.', 429));
      return;
    }
    next();
  };
}

export function createPublicWebRouter(deps: PublicWebRouterDeps): Router {
  const router = Router();

  const jobsLimiter =
    deps.rateLimiters?.jobs ??
    new KeyedTokenBucketRateLimiter({
      capacity: env.publicJobsRateLimit,
      windowMs: env.publicRateLimitWindowMs,
    });
  const statsLimiter =
    deps.rateLimiters?.stats ??
    new KeyedTokenBucketRateLimiter({
      capacity: env.publicStatsRateLimit,
      windowMs: env.publicRateLimitWindowMs,
    });
  const reportLimiter =
    deps.rateLimiters?.report ??
    new KeyedTokenBucketRateLimiter({
      capacity: env.publicReportRateLimit,
      windowMs: env.publicRateLimitWindowMs,
    });

  const handleGetJobs = async (req: Request, res: Response): Promise<void> => {
    const data = await deps.publicJobsService.searchJobs(req.query);
    res.success({ data });
  };

  const handleGetJobDetail = async (req: Request, res: Response): Promise<void> => {
    const rawSlugId = req.params.slugId;
    const slugId = Array.isArray(rawSlugId) ? rawSlugId[0] : rawSlugId;
    const result = await deps.publicJobsService.getPublicJobDetailBySlugOrId(slugId);
    if (!result) {
      throw AppError.notFound('Job listing not found or expired');
    }
    res.success({ data: result.dto });
  };

  const handleGetStats = async (_req: Request, res: Response): Promise<void> => {
    const data = await deps.publicStatsService.getStats();
    res.success({ data });
  };

  const handlePostReport = async (req: Request, res: Response): Promise<void> => {
    const parsedBody = reportBrokenLinkBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      throw new AppError('Invalid report payload', 400);
    }

    const clientIp = resolveClientIp(req);
    const rawJobId = req.params.jobId;
    const jobId = Array.isArray(rawJobId) ? rawJobId[0] : rawJobId;
    const data = await deps.publicJobReportService.reportBrokenLink(
      jobId,
      clientIp,
      parsedBody.data.reason,
    );
    res.success({ data });
  };

  router.get(
    '/jobs',
    createIpRateLimitMiddleware(jobsLimiter),
    validateQuery(publicJobsQuerySchema),
    (req, res, next) => {
      void handleGetJobs(req, res).catch(next);
    },
  );

  router.get('/jobs/:slugId', createIpRateLimitMiddleware(jobsLimiter), (req, res, next) => {
    void handleGetJobDetail(req, res).catch(next);
  });

  router.get('/stats', createIpRateLimitMiddleware(statsLimiter), (req, res, next) => {
    void handleGetStats(req, res).catch(next);
  });

  router.post(
    '/jobs/:jobId/report',
    createIpRateLimitMiddleware(reportLimiter),
    (req, res, next) => {
      void handlePostReport(req, res).catch(next);
    },
  );

  return router;
}

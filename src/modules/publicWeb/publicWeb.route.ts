import { Router } from 'express';
import { AppError } from '../../shared/errors/AppError.js';
import type { PublicJobsService } from './publicJobs.service.js';
import type { PublicStatsService } from './publicStats.service.js';
import type { PublicJobReportService } from './publicJobReport.service.js';
import { reportBrokenLinkBodySchema } from './publicWeb.types.js';

export interface PublicWebRouterDeps {
  publicJobsService: PublicJobsService;
  publicStatsService: PublicStatsService;
  publicJobReportService: PublicJobReportService;
}

export function createPublicWebRouter(deps: PublicWebRouterDeps): Router {
  const router = Router();

  router.get('/jobs', async (req, res, next) => {
    try {
      const data = await deps.publicJobsService.searchJobs(req.query);
      res.success({ data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/stats', async (_req, res, next) => {
    try {
      const data = await deps.publicStatsService.getStats();
      res.success({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/jobs/:jobId/report', async (req, res, next) => {
    try {
      const parsedBody = reportBrokenLinkBodySchema.safeParse(req.body ?? {});
      if (!parsedBody.success) {
        throw new AppError('Invalid report payload', 400);
      }

      const forwardedFor = req.headers['x-forwarded-for'];
      const clientIp =
        (typeof forwardedFor === 'string' ? forwardedFor.split(',')[0]?.trim() : undefined) ||
        req.ip ||
        req.socket?.remoteAddress ||
        'unknown';

      const data = await deps.publicJobReportService.reportBrokenLink(
        req.params.jobId,
        clientIp,
        parsedBody.data.reason,
      );
      res.success({ data });
    } catch (err) {
      next(err);
    }
  });

  return router;
}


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

  const handleGetJobs = async (
    req: Parameters<Parameters<typeof router.get>[1]>[0],
    res: Parameters<Parameters<typeof router.get>[1]>[1],
  ): Promise<void> => {
    const data = await deps.publicJobsService.searchJobs(req.query);
    res.success({ data });
  };

  const handleGetStats = async (
    _req: Parameters<Parameters<typeof router.get>[1]>[0],
    res: Parameters<Parameters<typeof router.get>[1]>[1],
  ): Promise<void> => {
    const data = await deps.publicStatsService.getStats();
    res.success({ data });
  };

  const handlePostReport = async (
    req: Parameters<Parameters<typeof router.post>[1]>[0],
    res: Parameters<Parameters<typeof router.post>[1]>[1],
  ): Promise<void> => {
    const parsedBody = reportBrokenLinkBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      throw new AppError('Invalid report payload', 400);
    }

    const forwardedFor = req.headers['x-forwarded-for'];
    const clientIp =
      (typeof forwardedFor === 'string' ? forwardedFor.split(',')[0]?.trim() : undefined) ||
      req.ip ||
      req.socket.remoteAddress ||
      'unknown';

    const rawJobId = req.params.jobId;
    const jobId = Array.isArray(rawJobId) ? rawJobId[0] : rawJobId;
    const data = await deps.publicJobReportService.reportBrokenLink(
      jobId,
      clientIp,
      parsedBody.data.reason,
    );
    res.success({ data });
  };

  router.get('/jobs', (req, res, next) => {
    void handleGetJobs(req, res).catch(next);
  });

  router.get('/stats', (req, res, next) => {
    void handleGetStats(req, res).catch(next);
  });

  router.post('/jobs/:jobId/report', (req, res, next) => {
    void handlePostReport(req, res).catch(next);
  });

  return router;
}

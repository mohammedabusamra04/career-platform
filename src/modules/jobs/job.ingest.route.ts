import { Router } from 'express';
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { jobCollectionService } from '../../config/services.js';
import { requirePipelineAuth } from '../../shared/middleware/auth.middleware.js';
import { validateBody } from '../../shared/middleware/validation.middleware.js';
import logger from '../../shared/utils/logger.js';

export const ingestJobItemSchema = z.object({
  title: z.string().min(1, 'Job title is required'),
  company: z.string().min(1, 'Company name is required'),
  location: z.string().optional(),
  url: z.string().min(1, 'Job URL is required'),
  description: z.string().optional(),
  publishedAt: z.union([z.string(), z.number(), z.date()]).optional(),
  source: z.string().optional(),
});

export const jobIngestPayloadSchema = z.object({
  jobs: z.array(ingestJobItemSchema),
});

export type JobIngestPayload = z.infer<typeof jobIngestPayloadSchema>;
export type IngestJobItem = z.infer<typeof ingestJobItemSchema>;

const router = Router();

/**
 * POST /api/internal/jobs/ingest
 * Accepts external jobs (e.g. from LinkedIn/Google Alerts via Google Apps Script),
 * immediately responds 202 Accepted, and processes ingestion asynchronously.
 * Protected by requirePipelineAuth (PIPELINE_API_SECRET / API_BEARER_TOKEN).
 */
router.post(
  '/ingest',
  requirePipelineAuth,
  validateBody(jobIngestPayloadSchema),
  (req, res, next): void => {
    try {
      const payload = req.body as JobIngestPayload;
      const jobCount = payload.jobs.length;

      try {
        void Promise.resolve(jobCollectionService.ingestJobs(payload.jobs)).catch(
          (error: unknown) => {
            logger.error(
              `[JobIngestRoute] ${JSON.stringify({
                event: 'async_ingest_failed',
                count: jobCount,
                error: error instanceof Error ? error.message : String(error),
              })}`,
            );
          },
        );
      } catch (dispatchError: unknown) {
        logger.error(
          `[JobIngestRoute] ${JSON.stringify({
            event: 'async_ingest_dispatch_failed',
            count: jobCount,
            error: dispatchError instanceof Error ? dispatchError.message : String(dispatchError),
          })}`,
        );
      }

      res.success({
        code: StatusCodes.ACCEPTED,
        message: 'Jobs accepted for asynchronous ingestion',
        data: {
          accepted: true,
          count: jobCount,
        },
      });
    } catch (error: unknown) {
      next(error);
    }
  },
);

export default router;

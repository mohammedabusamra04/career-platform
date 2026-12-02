import { Router } from 'express';
import { z } from 'zod';
import { jobCollectionService } from '../../config/services.js';
import { requirePipelineAuth } from '../../shared/middleware/auth.middleware.js';
import { validateQuery, validateBody } from '../../shared/middleware/validation.middleware.js';
import logger from '../../shared/utils/logger.js';

export const collectionTriggerQuerySchema = z.object({
  force: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => val === 'true'),
  async: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => val === 'true'),
});

export const collectionTriggerBodySchema = z
  .object({
    force: z.boolean().optional(),
  })
  .optional();

const router = Router();

/**
 * POST /jobs/collection/run
 * Internal authenticated endpoint to trigger decoupled job collection cycle.
 * Protected by requirePipelineAuth and validated via Zod schemas.
 */
router.post(
  '/run',
  requirePipelineAuth,
  validateQuery(collectionTriggerQuerySchema),
  validateBody(collectionTriggerBodySchema),
  (req, res, next): void => {
    void (async () => {
      try {
        const force = String(req.query.force) === 'true' || req.body?.force === true;
        const isAsync = String(req.query.async) === 'true';

        if (isAsync) {
          void jobCollectionService.executeCollectionCycle({ force }).catch((err: unknown) => {
            logger.error(
              `[JobCollectionRoute] Async collection failed: ${
                err instanceof Error ? err.message : String(err)
              }`,
            );
          });
          res.status(202).json({
            status: true,
            code: 202,
            message: 'Job collection cycle accepted and running in background',
          });
          return;
        }

        const result = await jobCollectionService.executeCollectionCycle({ force });

        if (!result.executed) {
          res.status(409).json({
            success: false,
            message: result.skippedReason || 'Collection cycle locked by another runner',
            runId: result.runId,
          });
          return;
        }

        res.success({
          message: 'Job collection cycle executed successfully',
          data: result.stats,
        });
      } catch (error: unknown) {
        next(error);
      }
    })();
  },
);

export default router;

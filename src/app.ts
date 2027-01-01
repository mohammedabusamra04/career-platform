import { createRequire } from 'node:module';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { errorHandler } from './shared/middleware/error.middleware.js';
import { responseFormatter } from './shared/middleware/response.middleware.js';
import { requirePipelineAuth } from './shared/middleware/auth.middleware.js';
import jobPipelineRouter from './modules/jobs/job.pipeline.route.js';
import jobCollectionRouter from './modules/jobs/job.collection.route.js';
import jobIngestRouter from './modules/jobs/job.ingest.route.js';
import { createPublicWebRouter } from './modules/publicWeb/publicWeb.route.js';
import { createPublicPagesRouter } from './modules/publicWeb/publicPages.route.js';
import { PublicHtmlRenderer } from './modules/publicWeb/publicHtml.renderer.js';
import { createGoRedirectHandler } from './modules/publicWeb/goRedirect.handler.js';
import env from './config/env.js';
import redisClient from './config/redis.js';
import logger from './shared/utils/logger.js';
import * as services from './config/services.js';
import { getLastPruningStats } from './shared/database/pruning.service.js';
import { getAiClassificationStats } from './modules/jobs/classifier/geminiAmbiguity.resolver.js';

type CorsMiddlewareFactory = (options: {
  origin: (
    requestOrigin: string | undefined,
    callback: (err: Error | null, allow?: boolean) => void,
  ) => void;
  methods?: string[];
  allowedHeaders?: string[];
}) => express.RequestHandler;

const require = createRequire(import.meta.url);
const cors = require('cors') as CorsMiddlewareFactory;

const app = express();
let publicWebRouter: ReturnType<typeof createPublicWebRouter> | null = null;

function resolveAllowedCorsOrigins(): Set<string> {
  const raw = process.env.CORS_ALLOWED_ORIGINS;
  const list =
    raw !== undefined
      ? raw
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      : env.corsAllowedOrigins;
  return new Set(list);
}

/**
 * Request timeout guard returning 503 when processing exceeds the configured timeout.
 */
export function createRequestTimeoutMiddleware(timeoutMs?: number): express.RequestHandler {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const resolvedTimeout = timeoutMs ?? env.requestTimeoutMs;
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        res.status(503).json({
          status: false,
          message: 'Service Unavailable: Request timeout exceeded',
        });
      }
    }, resolvedTimeout);
    timer.unref?.();

    const clearTimer = (): void => {
      clearTimeout(timer);
    };

    if (typeof res.on === 'function') {
      res.on('finish', clearTimer);
      res.on('close', clearTimer);
    }

    next();
  };
}

app.disable('x-powered-by');
app.set('trust proxy', env.trustProxyHops);
app.use(
  helmet({
    xPoweredBy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: null,
      },
    },
  }),
);
app.use(
  cors({
    origin(requestOrigin, callback) {
      if (!requestOrigin) {
        callback(null, false);
        return;
      }
      const allowedOrigins = resolveAllowedCorsOrigins();
      callback(null, allowedOrigins.has(requestOrigin));
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
  }),
);
app.use(createRequestTimeoutMiddleware());
app.use(express.json());

app.use(responseFormatter);

app.use(express.static('dist/web', { index: false }));

app.use('/api/public', (req, res, next) => {
  if (!publicWebRouter) {
    publicWebRouter = createPublicWebRouter({
      publicJobsService: services.publicJobsService,
      publicStatsService: services.publicStatsService,
      publicJobReportService: services.publicJobReportService,
    });
  }
  publicWebRouter(req, res, next);
});

app.use('/jobs/pipeline', jobPipelineRouter);
app.use('/internal/pipeline', jobPipelineRouter);
app.use('/jobs/collection', jobCollectionRouter);
app.use('/api/internal/jobs', jobIngestRouter);
app.use('/internal/jobs', jobIngestRouter);
app.use('/jobs', jobIngestRouter);

app.post('/internal/digest/run', requirePipelineAuth, async (_req, res, next) => {
  try {
    const result = await services.scheduledDigestRunner.executeScheduledSlot();
    res.success({
      message: 'Scheduled digest slot executed',
      data: result,
    });
  } catch (err: unknown) {
    next(err);
  }
});

const publicHtmlRenderer = new PublicHtmlRenderer();
let publicPagesRouter: ReturnType<typeof createPublicPagesRouter> | null = null;

app.use((req, res, next) => {
  if (
    req.method === 'GET' &&
    (req.path === '/' ||
      req.path === '/about' ||
      req.path === '/sitemap.xml' ||
      /^\/jobs\/[^/]+$/.test(req.path))
  ) {
    if (!publicPagesRouter) {
      publicPagesRouter = createPublicPagesRouter({
        publicJobsService: services.publicJobsService,
        htmlRenderer: publicHtmlRenderer,
      });
    }
    publicPagesRouter(req, res, next);
    return;
  }
  next();
});

function bytesToMegabytes(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

export function buildHealthTelemetry(overrides?: {
  database?: {
    status: 'connected' | 'disconnected';
    pool: { total: number; active: number; idle: number; maxPoolSize: number };
  };
  lastDigestSlot?: Record<string, unknown> | null;
  subscribers?: Record<string, unknown> | null;
  enrichmentQueue?: {
    pending: number;
    processing: number;
    ready: number;
    failed: number;
  };
}): Record<string, unknown> {
  const dbHealthAdapter = 'databaseHealth' in services ? services.databaseHealth : undefined;
  const dbHealth =
    overrides?.database ??
    (typeof dbHealthAdapter?.getHealthSnapshot === 'function'
      ? dbHealthAdapter.getHealthSnapshot()
      : {
          status: 'connected',
          pool: {
            total: 1,
            active: 1,
            idle: 0,
            maxPoolSize: env.databasePoolSize,
          },
        });

  const runnerStatus =
    typeof services.scheduledDigestRunner?.getStatus === 'function'
      ? services.scheduledDigestRunner.getStatus()
      : null;

  // Last Digest Slot Status
  let lastDigestSlot: Record<string, unknown> | null =
    overrides?.lastDigestSlot !== undefined ? overrides.lastDigestSlot : null;

  if (lastDigestSlot === null) {
    try {
      if (runnerStatus?.lastExecutedSlotKey) {
        lastDigestSlot = {
          slotKey: runnerStatus.lastExecutedSlotKey,
          status: 'COMPLETED',
          lastRunTime: runnerStatus.lastRunTime ? runnerStatus.lastRunTime.toISOString() : null,
        };
      }
    } catch (err: unknown) {
      logger.warn(
        `[HealthCheck] Failed to inspect scheduledDigestRunner: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  const legacySchedulerStatus =
    !runnerStatus && typeof services.jobNotificationScheduler?.getSchedulerStatus === 'function'
      ? services.jobNotificationScheduler.getSchedulerStatus()
      : null;

  const scheduler = runnerStatus
    ? {
        isRunning: runnerStatus.isRunning,
        nextScheduledRun: runnerStatus.nextRunTime ? runnerStatus.nextRunTime.toISOString() : null,
        lastRun: runnerStatus.lastRunTime ? runnerStatus.lastRunTime.toISOString() : null,
        notificationTimes: [runnerStatus.dispatchTime],
        timezone: runnerStatus.timezone,
      }
    : {
        isRunning: legacySchedulerStatus?.isRunning ?? false,
        nextScheduledRun: legacySchedulerStatus?.nextRun
          ? legacySchedulerStatus.nextRun.toISOString()
          : null,
        lastRun: legacySchedulerStatus?.lastRun
          ? legacySchedulerStatus.lastRun.toISOString()
          : null,
        notificationTimes: legacySchedulerStatus?.notificationTimes ?? [],
        timezone: legacySchedulerStatus?.timezone ?? env.timezone,
      };

  const lastPipelineStats =
    typeof services.jobPipelineService?.getLastStats === 'function'
      ? services.jobPipelineService.getLastStats()
      : null;

  const lastCollectionStats =
    typeof services.jobCollectionService?.getLastStats === 'function'
      ? services.jobCollectionService.getLastStats()
      : null;

  const failedSources =
    typeof services.jobSourceManager?.getLastFailedSources === 'function'
      ? services.jobSourceManager.getLastFailedSources()
      : [];

  const sourceHealthMap =
    typeof services.jobSourceManager?.getSourceHealthMap === 'function'
      ? services.jobSourceManager.getSourceHealthMap()
      : {};

  const overallSourceHealth =
    typeof services.jobSourceManager?.getOverallHealth === 'function'
      ? services.jobSourceManager.getOverallHealth()
      : 'HEALTHY';

  let status: string = 'ok';
  if (dbHealth.status === 'disconnected' || overallSourceHealth === 'UNHEALTHY') {
    status = 'UNHEALTHY';
  } else if (overallSourceHealth === 'DEGRADED') {
    status = 'DEGRADED';
  }

  const memoryUsage = process.memoryUsage();

  return {
    status,
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    timezone: env.timezone,
    memory: {
      rssMb: bytesToMegabytes(memoryUsage.rss),
      heapUsedMb: bytesToMegabytes(memoryUsage.heapUsed),
    },
    database: dbHealth,
    redis: redisClient.isOpen ? 'connected' : 'disconnected',
    scheduler,
    pipeline: lastPipelineStats
      ? {
          lastRunAt: lastPipelineStats.lastRunAt.toISOString(),
          subscribers: lastPipelineStats.subscribers,
          notifiedWithJobs: lastPipelineStats.notifiedWithJobs,
          notifiedNoMatch: lastPipelineStats.notifiedNoMatch,
          skippedNoPreferences: lastPipelineStats.skippedNoPreferences,
          errors: lastPipelineStats.errors,
        }
      : null,
    lastCollectionStats: lastCollectionStats ?? null,
    enrichmentQueue: overrides?.enrichmentQueue ?? {
      pending: 0,
      processing: 0,
      ready: 0,
      failed: 0,
    },
    lastDigestSlot,
    subscribers: overrides?.subscribers ?? null,
    sources: sourceHealthMap,
    sourcesSummary: {
      active: services.activeJobSources ? services.activeJobSources.map((s) => s.type) : [],
      failedLastRun: failedSources,
      totalCount: services.activeJobSources ? services.activeJobSources.length : 0,
    },
  };
}

export async function getHealthTelemetry(): Promise<Record<string, unknown>> {
  let dbStatus: 'connected' | 'disconnected' = 'connected';
  let pool = {
    total: 1,
    active: 1,
    idle: 0,
    maxPoolSize: env.databasePoolSize,
  };

  const dbHealthAdapter = 'databaseHealth' in services ? services.databaseHealth : undefined;
  const slotRepo =
    'deliverySlotRepository' in services ? services.deliverySlotRepository : undefined;
  const userRepo = 'userRepository' in services ? services.userRepository : undefined;

  try {
    if (typeof dbHealthAdapter?.ping === 'function') {
      const isDbAlive = await dbHealthAdapter.ping();
      dbStatus = isDbAlive ? 'connected' : 'disconnected';
      pool = {
        total: isDbAlive ? 1 : 0,
        active: isDbAlive ? 1 : 0,
        idle: 0,
        maxPoolSize: env.databasePoolSize,
      };
      if (isDbAlive && typeof dbHealthAdapter.getPoolMetrics === 'function') {
        pool = await dbHealthAdapter.getPoolMetrics();
      }
      if (typeof dbHealthAdapter.setHealthSnapshot === 'function') {
        dbHealthAdapter.setHealthSnapshot({ status: dbStatus, pool });
      }
    }
  } catch (err: unknown) {
    logger.warn(
      `[HealthCheck] Live DB health check probe failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    dbStatus = 'disconnected';
    if (typeof dbHealthAdapter?.setHealthSnapshot === 'function') {
      dbHealthAdapter.setHealthSnapshot({ status: 'disconnected' });
    }
  }

  // Check delivery slot in database via IDeliverySlotRepository
  let lastDigestSlot: Record<string, unknown> | null = null;
  try {
    if (typeof slotRepo?.findLatestSlot === 'function') {
      const latestSlot = await slotRepo.findLatestSlot();
      if (latestSlot) {
        lastDigestSlot = {
          slotKey: latestSlot.slotKey,
          status: latestSlot.status,
          totalRecipients: latestSlot.totalRecipients,
          sentCount: latestSlot.sentCount,
          failedCount: latestSlot.failedCount,
          startedAt: latestSlot.startedAt ? latestSlot.startedAt.toISOString() : null,
          completedAt: latestSlot.completedAt ? latestSlot.completedAt.toISOString() : null,
        };
      }
    }
  } catch (err: unknown) {
    logger.warn(
      `[HealthCheck] Failed retrieving latest delivery slot: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // Retrieve subscribers summary with delivery tracking via IUserRepository
  let subscribersSummary: Record<string, unknown> | null = null;
  try {
    if (typeof userRepo?.getSubscribersHealthSummary === 'function') {
      const summary = await userRepo.getSubscribersHealthSummary();
      subscribersSummary = summary as unknown as Record<string, unknown>;
    }
  } catch (err: unknown) {
    logger.warn(
      `[HealthCheck] Failed retrieving subscribers summary: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // Retrieve enrichment queue metrics via IJobRepository
  let enrichmentQueue = {
    pending: 0,
    processing: 0,
    ready: 0,
    failed: 0,
  };
  const jobRepo = 'prismaJobRepository' in services ? services.prismaJobRepository : undefined;
  try {
    if (typeof jobRepo?.getAnalysisQueueMetrics === 'function') {
      enrichmentQueue = await jobRepo.getAnalysisQueueMetrics();
    }
  } catch (err: unknown) {
    logger.warn(
      `[HealthCheck] Failed retrieving enrichment queue metrics: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  let dbLatency = { totalQueries: 0, slowQueriesOver100ms: 0, avgMs: 0, p95Ms: 0, maxMs: 0 };
  try {
    if (typeof dbHealthAdapter?.getLatencyStats === 'function') {
      dbLatency = dbHealthAdapter.getLatencyStats();
    }
  } catch (err: unknown) {
    logger.warn(
      `[HealthCheck] Failed retrieving DB latency stats: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  let pruning: ReturnType<typeof getLastPruningStats> | null = null;
  try {
    if (typeof getLastPruningStats === 'function') {
      pruning = getLastPruningStats();
    }
  } catch (err: unknown) {
    logger.warn(
      `[HealthCheck] Failed retrieving pruning stats: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  let aiClassification: ReturnType<typeof getAiClassificationStats> | null = null;
  try {
    if (typeof getAiClassificationStats === 'function') {
      aiClassification = getAiClassificationStats();
    }
  } catch (err: unknown) {
    logger.warn(
      `[HealthCheck] Failed retrieving AI classification stats: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return {
    ...buildHealthTelemetry({
      database: {
        status: dbStatus,
        pool,
      },
      lastDigestSlot,
      subscribers: subscribersSummary,
      enrichmentQueue,
    }),
    pruning,
    dbLatency,
    aiClassification,
  };
}
app.get('/go/:jobId', (req, res) =>
  createGoRedirectHandler({
    jobRepository: services.prismaJobRepository,
    cache: services.cache,
    recordTelegramLike: (userId, jobId) =>
      services.sentJobRepository.recordFeedback(userId, jobId, 'LIKE'),
  })(req, res),
);

app.get('/health', async (_req, res) => {
  const dbHealthAdapter = 'databaseHealth' in services ? services.databaseHealth : undefined;
  let isDbAlive = false;
  let failureReason = 'Database health probe unavailable';

  try {
    if (typeof dbHealthAdapter?.ping === 'function') {
      isDbAlive = await dbHealthAdapter.ping();
      if (!isDbAlive) {
        failureReason = 'Database ping failed';
      }
    }
  } catch (err: unknown) {
    failureReason = err instanceof Error ? err.message : String(err);
  }

  const basePayload = {
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  };

  if (!isDbAlive) {
    res.status(503).json({
      status: false,
      message: failureReason,
      data: {
        status: 'error',
        reason: failureReason,
        ...basePayload,
      },
    });
    return;
  }

  res.success({
    data: {
      status: 'ok',
      ...basePayload,
    },
  });
});

app.use('/health/deep', requirePipelineAuth);
app.get('/health/deep', async (_req, res, next) => {
  try {
    const data = await getHealthTelemetry();
    res.success({ data });
  } catch (err: unknown) {
    next(err);
  }
});

app.use(errorHandler);

export default app;

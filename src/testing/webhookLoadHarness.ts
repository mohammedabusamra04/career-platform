import express from 'express';
import autocannon from 'autocannon';
import { Bot, session } from 'grammy';
import ms from 'ms';
import type { BotContext } from '../bot/context.js';
import type { PreferenceSession } from '../bot/session.js';
import {
  deduplicateMiddleware,
  clearDeduplicationCache,
} from '../bot/middleware/deduplicate.middleware.js';
import { callbackValidationMiddleware } from '../bot/middleware/callbackValidation.middleware.js';
import { registerStartHandler } from '../bot/handlers/start.handler.js';
import { registerJobsHandler } from '../bot/handlers/jobs.handler.js';
import { JobExplorerService } from '../modules/jobs/jobExplorer.service.js';
import { CachedUserPreferenceRepository } from '../modules/preferences/repositories/cachedUserPreference.repository.js';
import { MockTelegramServer } from './mockTelegramServer.js';
import { createInstrumentedLoadStores } from './inMemoryLoadStores.js';
import { createSimulatedTelegramUpdate, TEST_BOT_INFO } from './telegramUpdateFactory.js';

export interface WebhookLoadOptions {
  totalRequests?: number;
  connections?: number;
  cacheEnabled?: boolean;
  subscribersCount?: number;
  jobsCount?: number;
  telegramServer?: MockTelegramServer;
}

export interface WebhookLoadReport {
  mode: 'baseline' | 'optimized';
  totalRequests: number;
  durationSec: number;
  throughputReqSec: number;
  errors: number;
  non2xx: number;
  errorRatePercent: number;
  outboundTelegramMessages: number;
  latencyMs: {
    p50: number;
    p95: number;
    p99: number;
    mean: number;
    max: number;
  };
  dbMetrics: {
    totalQueries: number;
    queriesByModel: Record<string, number>;
    avgQueriesPerJobsCommand: number;
    maxActivePoolConnections: number;
  };
  redisMetrics: {
    opsTotal: number;
    opsPerSec: number;
    cacheHits: number;
    cacheMisses: number;
  };
  memory: {
    startHeapMb: number;
    peakHeapMb: number;
    endHeapMb: number;
    deltaHeapMb: number;
    retainedDeltaHeapMb: number;
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round((sorted[idx] ?? 0) * 100) / 100;
}

export async function runWebhookLoadTest(
  options: WebhookLoadOptions = {},
): Promise<WebhookLoadReport> {
  const totalRequests = options.totalRequests ?? 10_000;
  const connections = options.connections ?? 50;
  const cacheEnabled = options.cacheEnabled ?? true;
  const subscribersCount = options.subscribersCount ?? 500;
  const jobsCount = options.jobsCount ?? 100;
  const telegramServer =
    options.telegramServer ?? new MockTelegramServer({ retainMessages: false });

  telegramServer.reset();
  clearDeduplicationCache();

  const stores = createInstrumentedLoadStores({
    subscribersCount,
    jobsCount,
    cacheEnabled,
  });

  const prefRepo = stores.cache
    ? new CachedUserPreferenceRepository(stores.preferenceRepository, stores.cache)
    : stores.preferenceRepository;

  const jobExplorerService = new JobExplorerService({
    jobRepository: stores.jobRepository,
    preferenceRepository: prefRepo,
    sentJobRepository: stores.sentJobRepository,
    cache: stores.cache,
  });

  const bot = new Bot<BotContext>('123456:mock_load_token', {
    botInfo: TEST_BOT_INFO,
  });

  bot.api.config.use(async (_prev, method, payload) => {
    const p = payload as Record<string, unknown>;
    if (method === 'sendMessage' || method === 'editMessageText') {
      const chatId = String(p.chat_id ?? '0');
      const text = String(p.text ?? '');
      const recorded = await telegramServer.sendMessage(chatId, text);
      return {
        ok: true,
        result: {
          message_id: recorded.messageId,
          date: Math.floor(Date.now() / 1000),
          chat: { id: Number(chatId) || 0, type: 'private' as const },
          text,
        },
      } as never;
    }
    return { ok: true, result: true } as never;
  });

  bot.use(deduplicateMiddleware);
  bot.use(callbackValidationMiddleware);
  bot.use(
    session({
      initial: (): PreferenceSession => ({
        step: 'specializations',
        language: 'ar',
        selectedSpecializations: [],
        preferences: {},
      }),
    }),
  );

  registerStartHandler(bot, {
    userRepository: stores.userRepository,
    preferenceRepository: prefRepo,
  });
  registerJobsHandler(bot, {
    userRepository: stores.userRepository,
    jobExplorerService,
  });

  const latenciesMs: number[] = [];
  const app = express();
  app.use(express.json());
  app.use((_req, res, next) => {
    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      latenciesMs.push(elapsedMs);
    });
    next();
  });
  app.post('/telegram/webhook', async (req, res) => {
    try {
      await bot.handleUpdate(req.body);
      res.status(200).json({ ok: true });
    } catch {
      res.status(500).json({ ok: false });
    }
  });

  const server = app.listen(0);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  if (global.gc) global.gc();
  const startHeap = process.memoryUsage().heapUsed;
  let peakHeap = startHeap;

  let seq = 0;
  let jobsCommandsCount = 0;
  const runResult = await new Promise<autocannon.Result>((resolve, reject) => {
    const instance = autocannon(
      {
        url: `http://127.0.0.1:${port}`,
        connections,
        amount: totalRequests,
        timeout: Math.ceil(ms('30s') / 1000),
        requests: [
          {
            method: 'POST',
            path: '/telegram/webhook',
            headers: { 'content-type': 'application/json' },
            setupRequest: (req) => {
              seq++;
              const command = seq % 2 === 1 ? '/jobs' : '/start';
              if (command === '/jobs') jobsCommandsCount++;
              req.body = JSON.stringify(
                createSimulatedTelegramUpdate(seq, command, 100_000_000, subscribersCount),
              );
              const curHeap = process.memoryUsage().heapUsed;
              if (curHeap > peakHeap) peakHeap = curHeap;
              return req;
            },
          },
        ],
      },
      (err: unknown, result: autocannon.Result) => {
        if (err) reject(err);
        else resolve(result);
      },
    );
    instance.on('error', reject);
  }).finally(async () => {
    clearDeduplicationCache();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const endHeap = process.memoryUsage().heapUsed;
  if (endHeap > peakHeap) peakHeap = endHeap;

  const sortedLatencies = [...latenciesMs].sort((a, b) => a - b);
  const meanLatency =
    sortedLatencies.length > 0
      ? Math.round(
          (sortedLatencies.reduce((acc, v) => acc + v, 0) / sortedLatencies.length) * 100,
        ) / 100
      : 0;
  const maxLatency =
    sortedLatencies.length > 0
      ? Math.round(sortedLatencies[sortedLatencies.length - 1]! * 100) / 100
      : 0;

  const metrics = stores.getMetrics();
  const durationSec = Math.max(0.001, runResult.duration);
  const startHeapMb = Math.round((startHeap / (1024 * 1024)) * 100) / 100;
  const peakHeapMb = Math.round((peakHeap / (1024 * 1024)) * 100) / 100;
  const endHeapMb = Math.round((endHeap / (1024 * 1024)) * 100) / 100;
  const deltaHeapMb = Math.round(Math.max(0, peakHeapMb - startHeapMb) * 100) / 100;
  const retainedDeltaHeapMb = Math.round(Math.max(0, endHeapMb - startHeapMb) * 100) / 100;

  return {
    mode: cacheEnabled ? 'optimized' : 'baseline',
    totalRequests: runResult.requests.total,
    durationSec: Math.round(durationSec * 100) / 100,
    throughputReqSec: Math.round(runResult.requests.average * 100) / 100,
    errors: runResult.errors,
    non2xx: runResult.non2xx,
    errorRatePercent:
      runResult.requests.total > 0
        ? Math.round(((runResult.errors + runResult.non2xx) / runResult.requests.total) * 10_000) /
          100
        : 0,
    outboundTelegramMessages: telegramServer.getStats().totalSent,
    latencyMs: {
      p50: percentile(sortedLatencies, 50),
      p95: percentile(sortedLatencies, 95),
      p99: percentile(sortedLatencies, 99),
      mean: meanLatency,
      max: maxLatency,
    },
    dbMetrics: {
      totalQueries: metrics.totalQueries,
      queriesByModel: metrics.queriesByModel,
      avgQueriesPerJobsCommand:
        jobsCommandsCount > 0
          ? Math.round(
              ((metrics.queriesByModel.job + metrics.queriesByModel.sentJob) / jobsCommandsCount) *
                100,
            ) / 100
          : 0,
      maxActivePoolConnections: metrics.maxActivePoolConnections,
    },
    redisMetrics: {
      opsTotal: metrics.redisOpsTotal,
      opsPerSec: Math.round((metrics.redisOpsTotal / durationSec) * 100) / 100,
      cacheHits: metrics.cacheHits,
      cacheMisses: metrics.cacheMisses,
    },
    memory: {
      startHeapMb,
      peakHeapMb,
      endHeapMb,
      deltaHeapMb,
      retainedDeltaHeapMb,
    },
  };
}

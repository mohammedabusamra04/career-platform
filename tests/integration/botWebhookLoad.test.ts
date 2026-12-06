import { describe, it, expect, beforeEach } from 'vitest';
import express from 'express';
import { Bot, session } from 'grammy';
import ms from 'ms';
import type { BotContext } from '../../src/bot/context.js';
import type { PreferenceSession } from '../../src/bot/session.js';
import { createTelegramWebhookRouter } from '../../src/bot/webhookRouter.js';
import { MockTelegramServer } from '../../src/testing/mockTelegramServer.js';
import {
  createSimulatedTelegramUpdate,
  TEST_BOT_INFO,
} from '../../src/testing/telegramUpdateFactory.js';
import { runWebhookLoadTest } from '../../src/testing/webhookLoadHarness.js';
import { clearDeduplicationCache } from '../../src/bot/middleware/deduplicate.middleware.js';

describe('TASK-55: Telegram Bot Webhook Router & Load Harness', () => {
  beforeEach(() => {
    clearDeduplicationCache();
  });

  it('rejects requests with missing/invalid secret token and malformed Update payloads', async () => {
    const bot = new Bot<BotContext>('123456:mock_test_token', {
      botInfo: TEST_BOT_INFO,
    });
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

    const app = express();
    app.use(express.json());
    app.use('/telegram', createTelegramWebhookRouter(bot, { secretToken: 'expected-secret' }));

    const server = app.listen(0);
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    try {
      const unauthRes = await fetch(`http://127.0.0.1:${port}/telegram/webhook`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(createSimulatedTelegramUpdate(1, '/start')),
      });
      expect(unauthRes.status).toBe(401);

      const badPayloadRes = await fetch(`http://127.0.0.1:${port}/telegram/webhook`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-telegram-bot-api-secret-token': 'expected-secret',
        },
        body: JSON.stringify({ invalid: true }),
      });
      expect(badPayloadRes.status).toBe(400);

      const okRes = await fetch(`http://127.0.0.1:${port}/telegram/webhook`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-telegram-bot-api-secret-token': 'expected-secret',
        },
        body: JSON.stringify(createSimulatedTelegramUpdate(2, '/start')),
      });
      expect(okRes.status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it(
    'executes autocannon webhook load test for /jobs and /start with mocked Telegram API and returns latency/pool/redis metrics',
    async () => {
      const telegramServer = new MockTelegramServer();
      const result = await runWebhookLoadTest({
        totalRequests: 200,
        connections: 20,
        cacheEnabled: true,
        subscribersCount: 50,
        jobsCount: 50,
        telegramServer,
      });

      expect(result.totalRequests).toBe(200);
      expect(result.errors).toBe(0);
      expect(result.non2xx).toBe(0);
      expect(result.latencyMs.p50).toBeGreaterThanOrEqual(0);
      expect(result.latencyMs.p95).toBeGreaterThanOrEqual(result.latencyMs.p50);
      expect(result.latencyMs.p99).toBeGreaterThanOrEqual(result.latencyMs.p95);
      expect(result.outboundTelegramMessages).toBe(200);
      expect(result.dbMetrics.totalQueries).toBeGreaterThan(0);
      expect(result.dbMetrics.maxActivePoolConnections).toBeGreaterThanOrEqual(1);
      expect(result.redisMetrics.opsPerSec).toBeGreaterThan(0);
      expect(result.memory.deltaHeapMb).toBeLessThanOrEqual(50);
    },
    ms('30s'),
  );
});

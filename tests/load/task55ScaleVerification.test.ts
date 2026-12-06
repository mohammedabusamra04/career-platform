import { describe, it, expect } from 'vitest';
import ms from 'ms';
import { LoadTestRunner } from '../../src/testing/loadTestRunner.js';
import { MockTelegramServer } from '../../src/testing/mockTelegramServer.js';
import { runWebhookLoadTest } from '../../src/testing/webhookLoadHarness.js';

describe('TASK-55: 10,000-User Scale Verification (Batch Dispatcher + Bot Command Webhook)', () => {
  it(
    'Method 1: executes 10,000-subscriber batch dispatch under chaos fault injection (10s DB drop + 50 Telegram 429s) with 0 duplicates, 0 lost, and delta heap <= 50MB',
    async () => {
      const telegramServer = new MockTelegramServer();
      const runner = new LoadTestRunner(telegramServer, {
        subscribersCount: 10000,
        batchSize: 25,
        rateLimitPerSec: 25,
        enablePacingDelay: false,
        chaos: {
          dbDropDuration: ms('10s'),
          dbDropTriggerBatch: 5,
          telegram429FloodCount: 50,
          telegram429RetryAfterSec: 0.01,
          dbRetryDelayMs: 15,
          sleepFn: async () => {
            await new Promise((resolve) => setTimeout(resolve, 2));
          },
        },
      });

      const { summary, stats, report } = await runner.execute();

      expect(summary.totalProcessed).toBe(10000);
      expect(summary.totalSent).toBe(10000);
      expect(summary.totalBatches).toBe(400);
      expect(summary.isFullyCompleted).toBe(true);
      expect(stats.totalSent).toBe(10000);
      expect(stats.uniqueRecipients).toBe(10000);
      expect(stats.duplicateCount).toBe(0);
      expect(stats.rateLimitHits).toBe(50);
      expect(report.memory.deltaHeapMb).toBeLessThanOrEqual(50);
      expect(report.chaos?.dbReconnectSuccess).toBe(true);
      expect(report.chaos?.telegram429FloodRecovered).toBe(true);
      expect(report.status).toBe('PASSED');
    },
    ms('30s'),
  );

  it(
    'Method 2: executes 10,000 simulated Telegram Update POST requests (/jobs and /start) via autocannon with mocked Telegram API and reduced DB queries on optimized cache',
    async () => {
      const optimized = await runWebhookLoadTest({
        totalRequests: 10000,
        connections: 50,
        cacheEnabled: true,
        subscribersCount: 500,
        jobsCount: 100,
      });

      expect(optimized.totalRequests).toBe(10000);
      expect(optimized.errors).toBe(0);
      expect(optimized.non2xx).toBe(0);
      expect(optimized.outboundTelegramMessages).toBe(10000);
      expect(optimized.dbMetrics.avgQueriesPerJobsCommand).toBeLessThanOrEqual(2);
      expect(optimized.memory.deltaHeapMb).toBeLessThanOrEqual(200);
      expect(optimized.memory.retainedDeltaHeapMb).toBeLessThanOrEqual(200);
      if (typeof global.gc === 'function') {
        expect(optimized.memory.retainedDeltaHeapMb).toBeLessThanOrEqual(50);
      }
    },
    ms('60s'),
  );
});

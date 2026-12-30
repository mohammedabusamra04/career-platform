import { describe, it, expect, beforeEach } from 'vitest';
import ms from 'ms';
import { MockTelegramServer } from '../../src/testing/mockTelegramServer.js';
import { runWebhookLoadTest } from '../../src/testing/webhookLoadHarness.js';
import { clearDeduplicationCache } from '../../src/bot/middleware/deduplicate.middleware.js';

describe('TASK-55: Telegram Bot Update Load Harness', () => {
  beforeEach(() => {
    clearDeduplicationCache();
  });

  it(
    'executes autocannon update load test for /jobs and /start with mocked Telegram API and returns latency/pool/redis metrics',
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

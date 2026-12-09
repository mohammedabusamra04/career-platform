import { runWebhookLoadTest, type WebhookLoadReport } from '../testing/webhookLoadHarness.js';
import logger from '../shared/utils/logger.js';

function formatSummaryLine(report: WebhookLoadReport): string {
  return [
    `[${report.mode.toUpperCase()}]`,
    `requests=${report.totalRequests}`,
    `duration=${report.durationSec}s`,
    `rps=${report.throughputReqSec}`,
    `p50=${report.latencyMs.p50}ms`,
    `p95=${report.latencyMs.p95}ms`,
    `p99=${report.latencyMs.p99}ms`,
    `errRate=${report.errorRatePercent}%`,
    `dbQueries=${report.dbMetrics.totalQueries}`,
    `maxPool=${report.dbMetrics.maxActivePoolConnections}`,
    `redisOpsPerSec=${report.redisMetrics.opsPerSec}`,
    `deltaHeapMb=${report.memory.deltaHeapMb}MB`,
  ].join(' | ');
}

async function run(): Promise<void> {
  const totalRequests = Number(process.env.WEBHOOK_LOAD_REQUESTS ?? 10_000);
  const connections = Number(process.env.WEBHOOK_LOAD_CONNECTIONS ?? 50);
  const subscribersCount = Number(process.env.WEBHOOK_LOAD_SUBSCRIBERS ?? 500);
  const jobsCount = Number(process.env.WEBHOOK_LOAD_JOBS ?? 100);

  logger.info(
    `[WebhookLoad] Starting baseline vs optimized comparison (${totalRequests} updates, ${connections} connections)...`,
  );

  const baseline = await runWebhookLoadTest({
    totalRequests,
    connections,
    cacheEnabled: false,
    subscribersCount,
    jobsCount,
  });

  const optimized = await runWebhookLoadTest({
    totalRequests,
    connections,
    cacheEnabled: true,
    subscribersCount,
    jobsCount,
  });

  console.log('\n=== TASK-55 Bot Command Webhook Load Test (Baseline vs Optimized) ===');
  console.log(formatSummaryLine(baseline));
  console.log(formatSummaryLine(optimized));
  console.log(JSON.stringify({ baseline, optimized }, null, 2));

  if (baseline.errors > 0 || baseline.non2xx > 0 || optimized.errors > 0 || optimized.non2xx > 0) {
    logger.error('[WebhookLoad] Non-zero errors or non-2xx responses detected.');
    process.exit(1);
  }

  process.exit(0);
}

run().catch((err: unknown) => {
  logger.error(`[WebhookLoad] Fatal error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});

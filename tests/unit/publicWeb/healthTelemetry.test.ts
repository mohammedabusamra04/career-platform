import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('../../../src/config/services.js', () => ({
  databaseHealth: {
    ping: vi.fn(),
    getPoolMetrics: vi.fn(),
    getHealthSnapshot: vi.fn().mockReturnValue({
      status: 'connected',
      pool: { total: 4, active: 1, idle: 3, maxPoolSize: 20 },
    }),
    setHealthSnapshot: vi.fn(),
    getLatencyStats: vi.fn().mockReturnValue({
      totalQueries: 12,
      slowQueriesOver100ms: 0,
      avgMs: 4,
      p95Ms: 9,
      maxMs: 12,
    }),
  },
  deliverySlotRepository: {
    findLatestSlot: vi.fn().mockResolvedValue(null),
  },
  userRepository: {
    getSubscribersHealthSummary: vi.fn().mockResolvedValue({ active: 10, paused: 1 }),
  },
  prismaJobRepository: {
    getAnalysisQueueMetrics: vi.fn().mockResolvedValue({
      pending: 2,
      processing: 1,
      ready: 200,
      failed: 0,
    }),
  },
  jobCollectionService: {
    getLastStats: vi.fn().mockReturnValue(null),
  },
  jobPipelineService: {
    getLastStats: vi.fn().mockReturnValue(null),
  },
  jobSourceManager: {
    getLastFailedSources: vi.fn().mockReturnValue([]),
    getSourceHealthMap: vi.fn().mockReturnValue({ greenhouse: { status: 'HEALTHY' } }),
    getOverallHealth: vi.fn().mockReturnValue('HEALTHY'),
  },
  jobNotificationScheduler: {
    getSchedulerStatus: vi.fn().mockReturnValue(null),
  },
  scheduledDigestRunner: {
    getStatus: vi.fn().mockReturnValue({
      isRunning: true,
      lastExecutedSlotKey: 'digest:2026-12-30:2100',
      lastRunTime: new Date('2026-12-30T19:00:00.000Z'),
      nextRunTime: new Date('2026-12-31T19:00:00.000Z'),
      timezone: 'Asia/Gaza',
      dispatchTime: '21:00',
    }),
  },
  activeJobSources: [{ type: 'greenhouse' }],
  deduplicationService: {},
  fingerprintService: {},
}));

import { buildHealthTelemetry, getHealthTelemetry } from '../../../src/app.js';
import { databaseHealth, jobSourceManager } from '../../../src/config/services.js';

describe('TASK-78: Health Telemetry Payload Shape Unit Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns the full monitor payload keys from getHealthTelemetry when DB is healthy', async () => {
    vi.mocked(databaseHealth.ping).mockResolvedValueOnce(true);
    vi.mocked(databaseHealth.getPoolMetrics).mockResolvedValueOnce({
      total: 5,
      active: 1,
      idle: 4,
      maxPoolSize: 20,
    });

    const payload = await getHealthTelemetry();

    expect(payload).toMatchObject({
      status: 'ok',
      uptime: expect.any(Number),
      timestamp: expect.any(String),
      timezone: expect.any(String),
      memory: {
        rssMb: expect.any(Number),
        heapUsedMb: expect.any(Number),
      },
      database: {
        status: 'connected',
        pool: { total: 5, active: 1, idle: 4, maxPoolSize: 20 },
      },
      redis: expect.stringMatching(/^(?:connected|disconnected)$/),
      scheduler: {
        isRunning: true,
        timezone: 'Asia/Gaza',
      },
      enrichmentQueue: {
        pending: 2,
        processing: 1,
        ready: 200,
        failed: 0,
      },
      subscribers: { active: 10, paused: 1 },
      sourcesSummary: {
        active: ['greenhouse'],
        failedLastRun: [],
        totalCount: 1,
      },
      dbLatency: expect.objectContaining({ totalQueries: 12 }),
    });
    expect(payload).toHaveProperty('pruning');
    expect(payload).toHaveProperty('aiClassification');
  });

  it('marks buildHealthTelemetry DEGRADED on source degradation and UNHEALTHY when DB disconnects', () => {
    vi.mocked(jobSourceManager.getOverallHealth).mockReturnValueOnce('DEGRADED');
    const degraded = buildHealthTelemetry({
      database: {
        status: 'connected',
        pool: { total: 1, active: 1, idle: 0, maxPoolSize: 20 },
      },
    });
    expect(degraded.status).toBe('DEGRADED');

    const unhealthy = buildHealthTelemetry({
      database: {
        status: 'disconnected',
        pool: { total: 0, active: 0, idle: 0, maxPoolSize: 20 },
      },
    });
    expect(unhealthy.status).toBe('UNHEALTHY');
  });
});

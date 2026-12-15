import { describe, expect, it, vi, afterEach } from 'vitest';
import { buildHealthTelemetry, getHealthTelemetry } from '../../src/app.js';

const { mockGetAnalysisQueueMetrics } = vi.hoisted(() => ({
  mockGetAnalysisQueueMetrics: vi.fn().mockResolvedValue({
    pending: 4,
    processing: 2,
    ready: 120,
    failed: 1,
  }),
}));

vi.mock('../../src/config/services.js', () => ({
  databaseHealth: {
    getHealthSnapshot: vi.fn().mockReturnValue({
      status: 'connected',
      pool: { total: 1, active: 1, idle: 0, maxPoolSize: 20 },
    }),
  },
  prismaJobRepository: {
    getAnalysisQueueMetrics: mockGetAnalysisQueueMetrics,
  },
  scheduledDigestRunner: {
    getStatus: vi.fn().mockReturnValue(null),
  },
  jobNotificationScheduler: {
    getSchedulerStatus: vi.fn().mockReturnValue(null),
  },
  jobPipelineService: {
    getLastStats: vi.fn().mockReturnValue(null),
  },
  jobCollectionService: {
    getLastStats: vi.fn().mockReturnValue(null),
  },
  jobSourceManager: {
    getLastFailedSources: vi.fn().mockReturnValue([]),
    getSourceHealthMap: vi.fn().mockReturnValue({}),
    getOverallHealth: vi.fn().mockReturnValue('HEALTHY'),
  },
  activeJobSources: [],
}));

describe('TASK-56: buildHealthTelemetry Memory Telemetry', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('includes numeric memory.rssMb and memory.heapUsedMb in telemetry output', () => {
    const telemetry = buildHealthTelemetry();
    const memory = telemetry.memory as { rssMb: unknown; heapUsedMb: unknown } | undefined;

    expect(memory).toBeDefined();
    expect(typeof memory?.rssMb).toBe('number');
    expect(typeof memory?.heapUsedMb).toBe('number');
    expect(Number.isFinite(memory?.rssMb)).toBe(true);
    expect(Number.isFinite(memory?.heapUsedMb)).toBe(true);
    expect(memory?.rssMb as number).toBeGreaterThan(0);
    expect(memory?.heapUsedMb as number).toBeGreaterThan(0);
  });

  it('converts process.memoryUsage bytes into rounded MB values for rssMb and heapUsedMb', () => {
    vi.spyOn(process, 'memoryUsage').mockReturnValue({
      rss: 256 * 1024 * 1024,
      heapTotal: 128 * 1024 * 1024,
      heapUsed: Math.round(92.345 * 1024 * 1024),
      external: 10 * 1024 * 1024,
      arrayBuffers: 2 * 1024 * 1024,
    });

    const telemetry = buildHealthTelemetry();

    expect(telemetry.memory).toEqual({
      rssMb: 256,
      heapUsedMb: 92.35,
    });
  });

  it('exposes enrichmentQueue metrics (pending, processing, ready, failed) in /health telemetry', async () => {
    const syncTelemetry = buildHealthTelemetry({
      enrichmentQueue: { pending: 3, processing: 1, ready: 50, failed: 2 },
    });
    expect(syncTelemetry.enrichmentQueue).toEqual({
      pending: 3,
      processing: 1,
      ready: 50,
      failed: 2,
    });

    const liveTelemetry = await getHealthTelemetry();
    expect(mockGetAnalysisQueueMetrics).toHaveBeenCalledTimes(1);
    expect(liveTelemetry.enrichmentQueue).toEqual({
      pending: 4,
      processing: 2,
      ready: 120,
      failed: 1,
    });
  });
});

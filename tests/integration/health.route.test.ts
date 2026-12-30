import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import type { Request, Response } from 'express';
import app, { getHealthTelemetry, createRequestTimeoutMiddleware } from '../../src/app.js';
import {
  jobCollectionService,
  jobSourceManager,
  jobPipelineService,
  jobNotificationScheduler,
  scheduledDigestRunner,
  databaseHealth,
  deliverySlotRepository,
  userRepository,
} from '../../src/config/services.js';
import redisClient from '../../src/config/redis.js';

vi.mock('../../src/config/services.js', () => ({
  databaseHealth: {
    ping: vi.fn(),
    getPoolMetrics: vi.fn(),
    getHealthSnapshot: vi.fn().mockReturnValue({
      status: 'connected',
      pool: {
        total: 4,
        active: 1,
        idle: 3,
        maxPoolSize: 20,
      },
    }),
    setHealthSnapshot: vi.fn(),
  },
  deliverySlotRepository: {
    findLatestSlot: vi.fn(),
  },
  userRepository: {
    getSubscribersHealthSummary: vi.fn().mockResolvedValue(null),
  },
  jobCollectionService: {
    executeCollectionCycle: vi.fn(),
    getLastStats: vi.fn(),
    getCollectionHistory: vi.fn().mockReturnValue([]),
  },
  jobSourceManager: {
    getLastFailedSources: vi.fn().mockReturnValue([]),
    getSourceHealthMap: vi.fn().mockReturnValue({
      remotive: { status: 'HEALTHY', consecutiveFailures: 0 },
      weworkremotely: { status: 'HEALTHY', consecutiveFailures: 0 },
    }),
    getOverallHealth: vi.fn().mockReturnValue('HEALTHY'),
  },
  jobPipelineService: {
    getLastStats: vi.fn().mockReturnValue({
      lastRunAt: new Date('2026-11-19T12:00:00.000Z'),
      subscribers: 15,
      notifiedWithJobs: 12,
      notifiedNoMatch: 3,
      skippedNoPreferences: 0,
      errors: 0,
    }),
  },
  jobNotificationScheduler: {
    getSchedulerStatus: vi.fn().mockReturnValue({
      isRunning: true,
      nextRun: new Date('2026-11-19T21:00:00.000Z'),
      lastRun: new Date('2026-11-19T09:00:00.000Z'),
      notificationTimes: ['09:00', '21:00'],
      timezone: 'Asia/Gaza',
    }),
  },
  scheduledDigestRunner: {
    getStatus: vi.fn().mockReturnValue({
      isRunning: true,
      lastExecutedSlotKey: 'digest:2026-11-19:2100',
      lastRunTime: new Date('2026-11-19T19:00:00.000Z'),
      nextRunTime: new Date('2026-11-20T19:00:00.000Z'),
      timezone: 'Asia/Gaza',
      dispatchTime: '21:00',
    }),
  },
  activeJobSources: [{ type: 'remotive' }, { type: 'weworkremotely' }],
  prismaJobRepository: {},
  deduplicationService: {},
  fingerprintService: {},
}));

describe('TASK-46.1: Detailed Health Telemetry Endpoint (#130)', () => {
  const originalPipelineSecret = process.env.PIPELINE_API_SECRET;
  const originalCorsOrigins = process.env.CORS_ALLOWED_ORIGINS;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(databaseHealth.ping).mockReset();
    vi.mocked(databaseHealth.getPoolMetrics).mockReset();
  });

  afterEach(() => {
    if (originalPipelineSecret === undefined) {
      delete process.env.PIPELINE_API_SECRET;
    } else {
      process.env.PIPELINE_API_SECRET = originalPipelineSecret;
    }
    if (originalCorsOrigins === undefined) {
      delete process.env.CORS_ALLOWED_ORIGINS;
    } else {
      process.env.CORS_ALLOWED_ORIGINS = originalCorsOrigins;
    }
  });

  it('returns complete JSON telemetry object with database connectivity, connection pool stats, and last digest slot (Acceptance Criteria & Test Spec)', async () => {
    // 1. Mock DB ping and live connection pool stats
    vi.mocked(databaseHealth.ping).mockResolvedValueOnce(true);
    vi.mocked(databaseHealth.getPoolMetrics).mockResolvedValueOnce({
      total: 8,
      active: 3,
      idle: 5,
      maxPoolSize: 20,
    });

    // 2. Mock last collection stats
    const mockCollectionStats = {
      runId: 'col_health_123',
      durationMs: 450,
      sourcesAttempted: 5,
      sourcesFailed: 0,
      totalFetched: 60,
      newJobsInserted: 50,
      existingJobsUpdated: 10,
      duplicatesDropped: 0,
      timestamp: '2026-11-19T10:00:00.000Z',
    };
    vi.mocked(jobCollectionService.getLastStats).mockReturnValue(mockCollectionStats);

    // 3. Mock database last delivery slot via repository
    const mockDeliverySlot = {
      id: 'slot-1',
      slotKey: 'digest:2026-11-19:2100',
      scheduledTime: new Date('2026-11-19T19:00:00.000Z'),
      status: 'SENT' as const,
      totalRecipients: 100,
      sentCount: 98,
      failedCount: 2,
      startedAt: new Date('2026-11-19T19:00:00.000Z'),
      completedAt: new Date('2026-11-19T19:00:05.000Z'),
    };
    vi.mocked(deliverySlotRepository.findLatestSlot!).mockResolvedValueOnce(mockDeliverySlot);

    // Execute health check telemetry gatherer
    const telemetry = await getHealthTelemetry();

    // Verify all Acceptance Criteria fields
    expect(telemetry.status).toBe('ok');
    expect(telemetry.database).toEqual({
      status: 'connected',
      pool: {
        total: 8,
        active: 3,
        idle: 5,
        maxPoolSize: 20,
      },
    });

    expect(telemetry.lastCollectionStats).toEqual(mockCollectionStats);

    expect(telemetry.lastDigestSlot).toEqual({
      slotKey: 'digest:2026-11-19:2100',
      status: 'SENT',
      totalRecipients: 100,
      sentCount: 98,
      failedCount: 2,
      startedAt: '2026-11-19T19:00:00.000Z',
      completedAt: '2026-11-19T19:00:05.000Z',
    });

    expect(telemetry.scheduler).toBeDefined();
    expect(telemetry.pipeline).toBeDefined();
    expect(telemetry.sourcesSummary).toBeDefined();
  });

  it('marks status as UNHEALTHY when PostgreSQL database connection fails', async () => {
    vi.mocked(databaseHealth.ping).mockResolvedValueOnce(false);
    vi.mocked(deliverySlotRepository.findLatestSlot!).mockResolvedValueOnce(null);

    const telemetry = await getHealthTelemetry();

    expect(telemetry.status).toBe('UNHEALTHY');
    expect(telemetry.database).toMatchObject({
      status: 'disconnected',
    });
  });

  it('reports DEGRADED when database is connected but overall source health is DEGRADED (minority source failure)', async () => {
    vi.mocked(databaseHealth.ping).mockResolvedValueOnce(true);
    vi.mocked(databaseHealth.getPoolMetrics).mockResolvedValueOnce({
      total: 8,
      active: 2,
      idle: 6,
      maxPoolSize: 20,
    });
    vi.mocked(deliverySlotRepository.findLatestSlot!).mockResolvedValueOnce(null);
    vi.mocked(jobSourceManager.getOverallHealth).mockReturnValueOnce('DEGRADED');

    const telemetry = await getHealthTelemetry();

    expect(telemetry.status).toBe('DEGRADED');
    expect(telemetry.database).toMatchObject({
      status: 'connected',
    });
  });

  it('falls back gracefully to scheduled runner status when no slot is recorded in database', async () => {
    vi.mocked(databaseHealth.ping).mockResolvedValueOnce(true);
    vi.mocked(databaseHealth.getPoolMetrics).mockResolvedValueOnce({
      total: 1,
      active: 1,
      idle: 0,
      maxPoolSize: 20,
    });
    vi.mocked(deliverySlotRepository.findLatestSlot!).mockResolvedValueOnce(null);

    const telemetry = await getHealthTelemetry();

    expect(telemetry.lastDigestSlot).toEqual({
      slotKey: 'digest:2026-11-19:2100',
      status: 'COMPLETED',
      lastRunTime: '2026-11-19T19:00:00.000Z',
    });
  });

  it('handles database exceptions safely without throwing or leaving empty catch', async () => {
    vi.mocked(databaseHealth.ping).mockRejectedValueOnce(new Error('PostgreSQL socket error'));
    vi.mocked(deliverySlotRepository.findLatestSlot!).mockRejectedValueOnce(
      new Error('Query timeout'),
    );
    vi.mocked(scheduledDigestRunner.getStatus).mockReturnValueOnce({
      isRunning: false,
      lastExecutedSlotKey: null,
      lastRunTime: null,
      nextRunTime: null,
      timezone: 'Asia/Gaza',
      dispatchTime: '21:00',
    });

    const telemetry = await getHealthTelemetry();

    expect(telemetry.status).toBe('UNHEALTHY');
    expect(telemetry.database).toMatchObject({
      status: 'disconnected',
    });
    expect(telemetry.lastDigestSlot).toBeNull();
  });

  it('verifies GET /health/deep endpoint returns HTTP 200 with formatted data response when authenticated', async () => {
    process.env.PIPELINE_API_SECRET = 'test-pipeline-secret';
    vi.mocked(databaseHealth.ping).mockResolvedValueOnce(true);
    vi.mocked(databaseHealth.getPoolMetrics).mockResolvedValueOnce({
      total: 4,
      active: 1,
      idle: 3,
      maxPoolSize: 20,
    });
    vi.mocked(deliverySlotRepository.findLatestSlot!).mockResolvedValueOnce(null);
    vi.mocked(userRepository.getSubscribersHealthSummary!).mockResolvedValueOnce(null as any);

    const mockReq = {
      method: 'GET',
      url: '/health/deep',
      headers: {
        authorization: 'Bearer test-pipeline-secret',
      },
    } as unknown as Request;

    const mockRes = {
      success: vi.fn(),
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
      setHeader: vi.fn(),
      getHeader: vi.fn(),
      removeHeader: vi.fn(),
      on: vi.fn(),
    } as unknown as Response;

    await new Promise<void>((resolve) => {
      app.handle(mockReq, mockRes, () => resolve());
      setTimeout(resolve, 50);
    });

    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        status: true,
        data: expect.objectContaining({
          status: 'ok',
          database: expect.objectContaining({
            status: 'connected',
            pool: expect.objectContaining({
              active: 1,
              idle: 3,
            }),
          }),
          memory: {
            rssMb: expect.any(Number),
            heapUsedMb: expect.any(Number),
          },
        }),
      }),
    );
  });

  describe('TASK-77: Honest Readiness, Auth-Protected Deep Health, Security Headers & Timeout', () => {
    async function startTestServer(): Promise<{ server: http.Server; baseUrl: string }> {
      return new Promise((resolve) => {
        const srv = app.listen(0, () => {
          const addr = srv.address() as AddressInfo;
          resolve({ server: srv, baseUrl: `http://127.0.0.1:${addr.port}` });
        });
      });
    }

    it('GET /health returns 200 when database pings ok and 503 with reason when database is unreachable', async () => {
      const { server, baseUrl } = await startTestServer();
      try {
        vi.mocked(databaseHealth.ping).mockResolvedValueOnce(true);
        const liveRes = await fetch(`${baseUrl}/health`);
        const liveBody = (await liveRes.json()) as any;
        expect(liveRes.status).toBe(200);
        expect(liveBody.data.status).toBe('ok');

        vi.mocked(databaseHealth.ping).mockResolvedValueOnce(false);
        const deadRes = await fetch(`${baseUrl}/health`);
        const deadBody = (await deadRes.json()) as any;
        expect(deadRes.status).toBe(503);
        expect(deadBody.status).toBe(false);
        expect(deadBody.data.status).toBe('error');
        expect(deadBody.data.reason).toBeTruthy();

        vi.mocked(databaseHealth.ping).mockRejectedValueOnce(new Error('ECONNREFUSED'));
        const errRes = await fetch(`${baseUrl}/health`);
        expect(errRes.status).toBe(503);
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((e) => (e ? reject(e) : resolve())),
        );
      }
    });

    it('GET /health/deep rejects unauthenticated requests with 401', async () => {
      process.env.PIPELINE_API_SECRET = 'top-secret-key';
      const { server, baseUrl } = await startTestServer();
      try {
        const res = await fetch(`${baseUrl}/health/deep`);
        expect(res.status).toBe(401);
        expect(databaseHealth.ping).not.toHaveBeenCalled();
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((e) => (e ? reject(e) : resolve())),
        );
      }
    });

    it('sets helmet CSP headers allowing Google Fonts and enforces explicit CORS allowlist', async () => {
      process.env.CORS_ALLOWED_ORIGINS = 'https://deployme.example';
      const { server, baseUrl } = await startTestServer();
      try {
        vi.mocked(databaseHealth.ping).mockResolvedValueOnce(true);
        const allowedRes = await fetch(`${baseUrl}/health`, {
          headers: { Origin: 'https://deployme.example' },
        });
        expect(allowedRes.headers.get('x-content-type-options')).toBe('nosniff');
        const csp = allowedRes.headers.get('content-security-policy') || '';
        expect(csp).toContain('https://fonts.googleapis.com');
        expect(csp).toContain('https://fonts.gstatic.com');
        expect(allowedRes.headers.get('access-control-allow-origin')).toBe(
          'https://deployme.example',
        );

        vi.mocked(databaseHealth.ping).mockResolvedValueOnce(true);
        const blockedRes = await fetch(`${baseUrl}/health`, {
          headers: { Origin: 'https://untrusted.example' },
        });
        expect(blockedRes.headers.get('access-control-allow-origin')).toBeNull();
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((e) => (e ? reject(e) : resolve())),
        );
      }
    });

    it('request timeout middleware returns 503 when request processing exceeds configured timeout', async () => {
      const middleware = createRequestTimeoutMiddleware(25);
      const status = vi.fn().mockReturnThis();
      const json = vi.fn();
      const next = vi.fn();
      const req = { method: 'GET', originalUrl: '/slow' } as unknown as Request;
      const res = {
        headersSent: false,
        status,
        json,
        on: vi.fn(),
      } as unknown as Response;

      middleware(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);

      await new Promise((r) => setTimeout(r, 60));
      expect(status).toHaveBeenCalledWith(503);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: false,
          message: expect.stringMatching(/timeout/i),
        }),
      );
    });
  });
});

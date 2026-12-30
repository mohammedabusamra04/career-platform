import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockConnect = vi.fn();
const mockDisconnect = vi.fn();
const mockConnectRedis = vi.fn();
const mockListen = vi.fn();
const mockLoggerError = vi.fn();
const mockLoggerInfo = vi.fn();
const mockLoggerWarn = vi.fn();

vi.mock('../../src/app.js', () => ({
  default: {
    listen: mockListen,
  },
}));

vi.mock('../../src/shared/database/prisma.service.js', () => ({
  prisma: {
    connect: mockConnect,
    disconnect: mockDisconnect,
  },
}));

vi.mock('../../src/config/redis.js', () => ({
  connectRedis: mockConnectRedis,
  default: {
    isOpen: false,
    quit: vi.fn(),
  },
}));

vi.mock('../../src/config/services.js', () => ({
  scheduledDigestRunner: { start: vi.fn(), stop: vi.fn() },
  missedSlotWatchdogService: { start: vi.fn(), stop: vi.fn() },
  jobEnrichmentWorker: { start: vi.fn(), stop: vi.fn() },
}));

vi.mock('../../src/bot/bot.js', () => ({
  bot: {
    api: { setMyCommands: vi.fn().mockResolvedValue(undefined) },
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../../src/shared/utils/logger.js', () => ({
  default: {
    info: mockLoggerInfo,
    warn: mockLoggerWarn,
    error: mockLoggerError,
    debug: vi.fn(),
  },
}));

describe('TASK-77: Server Bootstrap Order & Fail-Loud DB Guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListen.mockImplementation((_port: number, cb?: () => void) => {
      if (cb) cb();
      return { close: vi.fn((c?: () => void) => c?.()) };
    });
  });

  it('connects to database and Redis strictly BEFORE listening on the HTTP port', async () => {
    const callOrder: string[] = [];
    mockConnect.mockImplementation(async () => {
      callOrder.push('prisma.connect');
    });
    mockConnectRedis.mockImplementation(async () => {
      callOrder.push('connectRedis');
    });
    mockListen.mockImplementation((_port: number, cb?: () => void) => {
      callOrder.push('app.listen');
      if (cb) cb();
      return { close: vi.fn() };
    });

    const { bootstrapServer } = await import('../../src/server.js');
    await bootstrapServer({ registerSignalHandlers: false });

    expect(callOrder).toEqual(['prisma.connect', 'connectRedis', 'app.listen']);
  });

  it('logs a clear error line and exits non-zero without listening when database connection fails', async () => {
    mockConnect.mockRejectedValueOnce(new Error('PostgreSQL connection refused'));
    const exitSpy = vi.fn();

    const { bootstrapServer } = await import('../../src/server.js');
    const server = await bootstrapServer({
      exit: exitSpy as unknown as (code: number) => never,
      registerSignalHandlers: false,
    });

    expect(server).toBeNull();
    expect(mockListen).not.toHaveBeenCalled();
    expect(mockLoggerError).toHaveBeenCalledWith(
      expect.stringMatching(/database connection failed.*PostgreSQL connection refused/i),
    );
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});

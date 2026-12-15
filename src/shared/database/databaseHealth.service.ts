import {
  prisma as defaultPrisma,
  getDbLatencyStats,
  type DbLatencyStats,
  type PrismaService,
  type DatabaseHealthSnapshot,
  type DatabasePoolMetrics,
} from './prisma.service.js';

export type { DatabaseHealthSnapshot, DatabasePoolMetrics, DbLatencyStats };

export interface IDatabaseHealthChecker {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  ping(): Promise<boolean>;
  getPoolMetrics(): Promise<DatabasePoolMetrics>;
  getHealthSnapshot(): DatabaseHealthSnapshot;
  getLatencyStats?(): DbLatencyStats;
  setHealthSnapshot(snapshot: {
    status: 'connected' | 'disconnected';
    pool?: DatabasePoolMetrics;
  }): void;
}

export class DatabaseHealthService implements IDatabaseHealthChecker {
  constructor(private readonly db: PrismaService = defaultPrisma) {}

  public async connect(): Promise<void> {
    if (typeof this.db.connect === 'function') {
      await this.db.connect();
    }
  }

  public async disconnect(): Promise<void> {
    if (typeof this.db.disconnect === 'function') {
      await this.db.disconnect();
    }
  }

  public async ping(): Promise<boolean> {
    if (typeof this.db.ping === 'function') {
      return this.db.ping();
    }
    if (typeof this.db.$queryRawUnsafe === 'function') {
      await this.db.$queryRawUnsafe('SELECT 1');
      return true;
    }
    return true;
  }

  public async getPoolMetrics(): Promise<DatabasePoolMetrics> {
    if (typeof this.db.getPoolMetrics === 'function') {
      return this.db.getPoolMetrics();
    }
    return {
      total: 1,
      active: 1,
      idle: 0,
      maxPoolSize: 20,
    };
  }

  public getHealthSnapshot(): DatabaseHealthSnapshot {
    if (typeof this.db.getHealthSnapshot === 'function') {
      return this.db.getHealthSnapshot();
    }
    return {
      status: 'connected',
      pool: {
        total: 1,
        active: 1,
        idle: 0,
        maxPoolSize: 20,
      },
    };
  }

  public setHealthSnapshot(snapshot: {
    status: 'connected' | 'disconnected';
    pool?: DatabasePoolMetrics;
  }): void {
    if (typeof this.db.setHealthSnapshot === 'function') {
      this.db.setHealthSnapshot(snapshot);
    }
  }

  public getLatencyStats(): DbLatencyStats {
    try {
      if (typeof getDbLatencyStats === 'function') {
        return getDbLatencyStats();
      }
    } catch {
      // Partial test mocks of prisma.service.js may omit getDbLatencyStats
    }
    return { totalQueries: 0, slowQueriesOver100ms: 0, avgMs: 0, p95Ms: 0, maxMs: 0 };
  }
}

export const databaseHealthService = new DatabaseHealthService();

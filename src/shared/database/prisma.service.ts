import { PrismaClient } from '@prisma/client';
import env from '../../config/env.js';
import logger from '../utils/logger.js';

/**
 * Appends or updates connection_limit and pool_timeout parameters in the PostgreSQL connection string.
 */
export function buildDatabaseUrl(
  baseUrl: string,
  poolSize: number = 20,
  poolTimeout: number = 10,
): string {
  try {
    const parsed = new URL(baseUrl);
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', String(poolSize));
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', String(poolTimeout));
    }
    return parsed.toString();
  } catch (err: unknown) {
    logger.warn(`[PrismaService] Failed parsing DATABASE_URL: ${(err as Error).message}`);
    return baseUrl;
  }
}

declare global {
  var __prisma_singleton__: PrismaService | undefined;
}

export interface DatabasePoolMetrics {
  total: number;
  active: number;
  idle: number;
  maxPoolSize: number;
}

export interface DatabaseHealthSnapshot {
  status: 'connected' | 'disconnected';
  pool: DatabasePoolMetrics;
}
export interface DbLatencyStats {
  totalQueries: number;
  slowQueriesOver100ms: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

const MAX_QUERY_SAMPLES = 100;
const recentQueryDurations: number[] = [];
let totalQueries = 0;
let slowQueriesOver100ms = 0;

export function getDbLatencyStats(): DbLatencyStats {
  if (recentQueryDurations.length === 0) {
    return {
      totalQueries,
      slowQueriesOver100ms,
      avgMs: 0,
      p95Ms: 0,
      maxMs: 0,
    };
  }
  const sorted = [...recentQueryDurations].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, d) => acc + d, 0);
  const avgMs = Math.round((sum / sorted.length) * 100) / 100;
  const p95Index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  const p95Ms = Math.round((sorted[p95Index] ?? 0) * 100) / 100;
  const maxMs = Math.round((sorted[sorted.length - 1] ?? 0) * 100) / 100;
  return {
    totalQueries,
    slowQueriesOver100ms,
    avgMs,
    p95Ms,
    maxMs,
  };
}

export class PrismaService extends PrismaClient {
  private static instance: PrismaService | null = null;
  private isConnected = false;
  private healthSnapshot: DatabaseHealthSnapshot = {
    status: 'connected',
    pool: {
      total: 1,
      active: 1,
      idle: 0,
      maxPoolSize: env.databasePoolSize,
    },
  };

  public constructor(customUrl?: string) {
    const url = customUrl ?? buildDatabaseUrl(env.databaseUrl, env.databasePoolSize, 10);
    super({
      datasources: {
        db: {
          url,
        },
      },
      log:
        env.nodeEnv === 'development'
          ? [{ emit: 'event', level: 'query' }, 'warn', 'error']
          : [{ emit: 'event', level: 'query' }, 'error'],
    });
    this.$on('query' as never, (e: { duration: number }) => {
      totalQueries += 1;
      if (e.duration > 100) {
        slowQueriesOver100ms += 1;
      }
      recentQueryDurations.push(e.duration);
      if (recentQueryDurations.length > MAX_QUERY_SAMPLES) {
        recentQueryDurations.shift();
      }
    });
  }

  public static getInstance(): PrismaService {
    if (process.env.NODE_ENV === 'development') {
      // In development, preserve instance across hot-reloads via globalThis
      if (!global.__prisma_singleton__) {
        global.__prisma_singleton__ = new PrismaService();
      }
      return global.__prisma_singleton__;
    }

    if (!PrismaService.instance) {
      PrismaService.instance = new PrismaService();
    }
    return PrismaService.instance;
  }

  public async connect(): Promise<void> {
    if (this.isConnected) {
      return;
    }
    try {
      await this.$connect();
      this.isConnected = true;
      logger.info('Prisma connected to PostgreSQL successfully.');
    } catch (error) {
      logger.error(
        `Failed to connect to PostgreSQL via Prisma: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  public async disconnect(): Promise<void> {
    try {
      await this.$disconnect();
      this.isConnected = false;
      logger.info('Prisma disconnected from PostgreSQL.');
    } catch (error) {
      logger.error(
        `Error disconnecting Prisma from PostgreSQL: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  public async reconnect(): Promise<void> {
    logger.info('[PrismaService] Reconnecting to PostgreSQL database...');
    await this.disconnect();
    await this.connect();
  }

  public async ping(): Promise<boolean> {
    try {
      await this.$queryRawUnsafe('SELECT 1');
      return true;
    } catch (err: unknown) {
      logger.warn(`[PrismaService] Ping probe failed: ${(err as Error).message}`);
      return false;
    }
  }

  public async getPoolMetrics(): Promise<DatabasePoolMetrics> {
    try {
      if (typeof this.$queryRaw === 'function') {
        const rows = await this.$queryRaw<Array<{ total: number; active: number; idle: number }>>`
          SELECT 
            count(*)::int AS total,
            count(*) FILTER (WHERE state = 'active')::int AS active,
            count(*) FILTER (WHERE state = 'idle')::int AS idle
          FROM pg_stat_activity
          WHERE datname = current_database();
        `;
        if (rows && rows.length > 0 && rows[0]) {
          return {
            total: Number(rows[0].total) || 0,
            active: Number(rows[0].active) || 0,
            idle: Number(rows[0].idle) || 0,
            maxPoolSize: env.databasePoolSize,
          };
        }
      }
    } catch (err: unknown) {
      logger.warn(
        `[PrismaService] Live connection pool query failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    const metrics = {
      total: this.isConnected ? 1 : 0,
      active: this.isConnected ? 1 : 0,
      idle: 0,
      maxPoolSize: env.databasePoolSize,
    };
    this.healthSnapshot.pool = metrics;
    return metrics;
  }

  public getHealthSnapshot(): DatabaseHealthSnapshot {
    return {
      status: this.healthSnapshot.status,
      pool: { ...this.healthSnapshot.pool, maxPoolSize: env.databasePoolSize },
    };
  }

  public setHealthSnapshot(snapshot: Partial<DatabaseHealthSnapshot>): void {
    if (snapshot.status) this.healthSnapshot.status = snapshot.status;
    if (snapshot.pool) this.healthSnapshot.pool = { ...this.healthSnapshot.pool, ...snapshot.pool };
  }

  public static async resetInstanceForTesting(): Promise<void> {
    if (global.__prisma_singleton__) {
      await global.__prisma_singleton__.disconnect();
      global.__prisma_singleton__ = undefined;
    }
    if (PrismaService.instance) {
      await PrismaService.instance.disconnect();
      PrismaService.instance = null;
    }
  }
}

export const prisma = PrismaService.getInstance();

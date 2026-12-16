import ms from 'ms';
import type { Job, JobSearchQuery } from '../../job.types.js';
import type { JobSource } from './jobSource.interface.js';
import { JobSourceError } from './jobSource.error.js';
import { CircuitBreaker, CircuitState, type CircuitBreakerOptions } from './circuitBreaker.js';
import { JobSourceRegistry } from '../jobSource.registry.js';
import {
  SourceHealthMonitor,
  type SourceHealthStatus,
  type HealthStatusLevel,
} from './sourceHealthMonitor.js';
import logger from '../../../../shared/utils/logger.js';

export const DEFAULT_SOURCE_TIMEOUT_MS = ms('45s');
export const DEFAULT_SOURCE_CONCURRENCY = 6;

export interface SourceTelemetry {
  source: string;
  status: 'fulfilled' | 'rejected' | 'timeout' | 'circuit_open';
  jobCount: number;
  durationMs: number;
  error?: string;
}

export interface CollectionExecutionSummary {
  attempted: number;
  succeeded: number;
  failed: number;
  jobs: Job[];
  telemetry: SourceTelemetry[];
  durationMs: number;
  sourceHealth?: Record<string, SourceHealthStatus>;
}

export class JobSourceCoordinator {
  private lastFailedSources: string[] = [];
  private lastTelemetry: SourceTelemetry[] = [];
  private readonly circuitBreakers = new Map<string, CircuitBreaker>();
  private readonly healthMonitor: SourceHealthMonitor;

  constructor(
    private readonly sources: JobSource[],
    private readonly defaultTimeoutMs: number = DEFAULT_SOURCE_TIMEOUT_MS,
    circuitBreakerOptions?: CircuitBreakerOptions,
    healthMonitor?: SourceHealthMonitor,
  ) {
    this.healthMonitor = healthMonitor ?? new SourceHealthMonitor(this.sources.map((s) => s.type));

    for (const source of this.sources) {
      JobSourceRegistry.registerSource(source);
      this.circuitBreakers.set(source.type, new CircuitBreaker(source.type, circuitBreakerOptions));
    }
  }

  getSources(): JobSource[] {
    return [...this.sources];
  }

  getLastFailedSources(): string[] {
    return [...this.lastFailedSources];
  }

  getLastTelemetry(): SourceTelemetry[] {
    return [...this.lastTelemetry];
  }

  getCircuitBreaker(sourceType: string): CircuitBreaker | undefined {
    return this.circuitBreakers.get(sourceType);
  }

  getCircuitBreakers(): Map<string, CircuitBreaker> {
    return new Map(this.circuitBreakers);
  }

  getHealthMonitor(): SourceHealthMonitor {
    return this.healthMonitor;
  }

  getSourceHealthMap(): Record<string, SourceHealthStatus> {
    // Sync current breaker states before returning health map
    for (const [source, breaker] of this.circuitBreakers.entries()) {
      this.healthMonitor.syncCircuitBreaker(source, breaker);
    }
    return this.healthMonitor.getAllSourceHealth();
  }

  getOverallHealth(): HealthStatusLevel {
    return this.healthMonitor.getOverallHealth();
  }

  async fetchJobs(
    query?: JobSearchQuery,
    timeoutMs: number = this.defaultTimeoutMs,
  ): Promise<Job[]> {
    this.lastFailedSources = [];
    this.lastTelemetry = [];

    const results: Job[][] = Array.from({ length: this.sources.length }, () => []);
    let nextIndex = 0;

    const runSource = async (source: JobSource, index: number): Promise<void> => {
      const breaker = this.circuitBreakers.get(source.type);

      // 1. Circuit breaker guard: Immediately skip source if breaker is OPEN
      if (breaker && !breaker.canExecute()) {
        const nextAttempt = breaker.getNextAttemptAt();
        const nextTimeStr = nextAttempt ? ` (until ${nextAttempt.toISOString()})` : '';
        logger.warn(
          `[JobSourceCoordinator] Skipping source ${source.type}: Circuit breaker is OPEN${nextTimeStr}`,
        );

        this.lastTelemetry.push({
          source: source.type,
          status: 'circuit_open',
          jobCount: 0,
          durationMs: 0,
          error: `Circuit breaker is OPEN${nextTimeStr}`,
        });

        if (!this.lastFailedSources.includes(source.type)) {
          this.lastFailedSources.push(source.type);
        }

        // Record health status for skipped source
        this.healthMonitor.recordRun(source.type, {
          success: false,
          jobCount: 0,
          error: `Circuit breaker is OPEN${nextTimeStr}`,
          circuitBreakerState: CircuitState.OPEN,
          nextAttemptAt: breaker.getNextAttemptAt(),
        });

        results[index] = [];
        return;
      }

      const startTime = Date.now();
      let timer: NodeJS.Timeout | undefined;

      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new JobSourceError(
              `[Source: ${source.type}] Request timed out after ${timeoutMs}ms`,
              source.type,
            ),
          );
        }, timeoutMs);
      });

      try {
        const jobs = await Promise.race([source.fetchJobs(query), timeoutPromise]);
        const durationMs = Date.now() - startTime;

        breaker?.recordSuccess();

        // Record health telemetry for successful run
        this.healthMonitor.recordRun(source.type, {
          success: true,
          jobCount: jobs.length,
          circuitBreakerState: CircuitState.CLOSED,
        });

        this.lastTelemetry.push({
          source: source.type,
          status: 'fulfilled',
          jobCount: jobs.length,
          durationMs,
        });

        results[index] = jobs;
      } catch (err: unknown) {
        const durationMs = Date.now() - startTime;
        const isTimeout = err instanceof JobSourceError && err.message.includes('timed out');
        const errorMessage = err instanceof Error ? err.message : String(err);

        breaker?.recordFailure(err);

        // Record health telemetry for failed run
        this.healthMonitor.recordRun(source.type, {
          success: false,
          jobCount: 0,
          error: errorMessage,
          circuitBreakerState: breaker?.getState(),
          nextAttemptAt: breaker?.getNextAttemptAt(),
        });

        this.lastTelemetry.push({
          source: source.type,
          status: isTimeout ? 'timeout' : 'rejected',
          jobCount: 0,
          durationMs,
          error: errorMessage,
        });

        if (!this.lastFailedSources.includes(source.type)) {
          this.lastFailedSources.push(source.type);
        }

        const error =
          err instanceof JobSourceError
            ? err
            : new JobSourceError(
                `[Source: ${source.type}] Request failed: ${errorMessage}`,
                source.type,
                err,
              );

        logger.error(error.message);

        results[index] = [];
      } finally {
        if (timer) {
          clearTimeout(timer);
        }
      }
    };

    const worker = async (): Promise<void> => {
      while (nextIndex < this.sources.length) {
        const index = nextIndex++;
        const source = this.sources[index];
        try {
          await runSource(source, index);
        } catch (err: unknown) {
          const errorMessage = err instanceof Error ? err.message : String(err);
          if (!this.lastFailedSources.includes(source.type)) {
            this.lastFailedSources.push(source.type);
          }
          logger.error(`[Source: ${source.type}] Unexpected worker error: ${errorMessage}`);
          results[index] = [];
        }
      }
    };

    const concurrency = Math.min(DEFAULT_SOURCE_CONCURRENCY, this.sources.length);
    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    return results.flat();
  }

  async fetchJobsDetailed(
    query?: JobSearchQuery,
    timeoutMs: number = this.defaultTimeoutMs,
  ): Promise<CollectionExecutionSummary> {
    const startTime = Date.now();
    const jobs = await this.fetchJobs(query, timeoutMs);
    const durationMs = Date.now() - startTime;

    return {
      attempted: this.sources.length,
      succeeded: this.sources.length - this.lastFailedSources.length,
      failed: this.lastFailedSources.length,
      jobs,
      telemetry: this.getLastTelemetry(),
      durationMs,
      sourceHealth: this.getSourceHealthMap(),
    };
  }
}

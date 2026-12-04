import ms from 'ms';
import logger from '../../../shared/utils/logger.js';
import { AIProviderError } from './aiProvider.error.js';

/**
 * Simple token-bucket rate limiter spacing out requests per API key.
 */
export class RateLimiter {
  private readonly intervalMs: number;
  private nextAvailableAt = 0;

  constructor(maxPerMinute: number) {
    this.intervalMs = ms('60s') / maxPerMinute;
  }

  public async acquire(): Promise<void> {
    const now = Date.now();
    const waitUntil = Math.max(now, this.nextAvailableAt);
    const waitMs = waitUntil - now;

    this.nextAvailableAt = waitUntil + this.intervalMs;
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

export interface CircuitState {
  unavailableUntil: number;
  reason: string | null;
}

export type GeminiErrorCategory = 'daily-quota' | 'invalid-key' | 'retryable' | 'fatal';

/**
 * Tracks per-(key, model) circuit-breaker state and classifies Gemini transport errors.
 */
export class GeminiSlotCircuit {
  public static readonly TRANSIENT_COOLDOWN_MS = ms('90s');
  public static readonly DAILY_QUOTA_COOLDOWN_MS = ms('12h');

  private readonly circuits = new Map<string, CircuitState>();

  constructor(private readonly slotKeys: readonly string[]) {}

  public isAvailable(circuitKey: string): boolean {
    const circuit = this.circuits.get(circuitKey);
    return !circuit || Date.now() >= circuit.unavailableUntil;
  }

  public hasAvailableSlot(): boolean {
    return this.slotKeys.some((key) => this.isAvailable(key));
  }

  public msUntilAvailable(): number {
    const now = Date.now();
    return Math.min(
      ...this.slotKeys.map((key) => {
        const circuit = this.circuits.get(key);
        return circuit ? Math.max(0, circuit.unavailableUntil - now) : 0;
      }),
    );
  }

  public reason(circuitKey: string): string {
    return this.circuits.get(circuitKey)?.reason ?? 'unavailable';
  }

  public open(circuitKey: string, durationMs: number, reason: string): void {
    this.circuits.set(circuitKey, {
      unavailableUntil: Date.now() + durationMs,
      reason,
    });
  }

  public close(circuitKey: string, recoveryLabel?: string): void {
    if (this.circuits.has(circuitKey)) {
      logger.info(`${recoveryLabel ?? circuitKey} recovered; circuit closed.`);
      this.circuits.delete(circuitKey);
    }
  }

  public classifyError(err: unknown): GeminiErrorCategory {
    const status = (err as { status?: number })?.status;
    const errorMessage = err instanceof Error ? err.message : String(err);

    const isDailyQuotaExceeded =
      errorMessage.includes('GenerateRequestsPerDayPerProject-FreeTier') ||
      errorMessage.includes('GenerateRequestsPerDayPerModel-FreeTier') ||
      errorMessage.includes('generate_content_free_tier_requests');
    if (isDailyQuotaExceeded) return 'daily-quota';

    const isInvalidKey =
      errorMessage.includes('API_KEY_INVALID') ||
      errorMessage.includes('API key not valid') ||
      (status === 400 && errorMessage.toLowerCase().includes('api key')) ||
      status === 401;
    if (isInvalidKey) return 'invalid-key';

    if (status === 503 || status === 429 || status === 500) return 'retryable';
    return 'fatal';
  }

  /**
   * Extracts Gemini's retryDelay from the error message (e.g. `retryDelay: "27s"`).
   */
  public extractRetryDelay(errorMessage: string): number | null {
    const match = errorMessage.match(/retryDelay["']?\s*:\s*["']?(\d+(?:\.\d+)?)s/i);
    if (!match) return null;

    const seconds = Number(match[1]);
    if (!Number.isFinite(seconds) || seconds <= 0) return null;

    return Math.ceil(seconds * 1000);
  }

  public computeBackoffMs(errorMessage: string, attempt: number): number {
    const retryDelayMs = this.extractRetryDelay(errorMessage);
    if (retryDelayMs !== null) {
      return retryDelayMs;
    }

    const baseWaitMs = attempt === 0 ? ms('2s') : ms(`${2 ** attempt * 2}s`);
    const jitterMs = Math.floor(Math.random() * ms('1s'));
    return baseWaitMs + jitterMs;
  }

  /**
   * Opens the slot circuit for quota, invalid key, or sustained 503 errors and throws a skipped AIProviderError.
   */
  public openAndThrowSkipped(
    circuitKey: string,
    keyIndex: number,
    model: string,
    kind: 'daily-quota' | 'invalid-key' | 'sustained-503',
  ): never {
    const config = {
      'daily-quota': {
        log: `Gemini daily quota exhausted for key #${keyIndex} / model ${model}. Opening circuit.`,
        durationMs: GeminiSlotCircuit.DAILY_QUOTA_COOLDOWN_MS,
        reason: 'daily-quota-exhausted',
        message: 'Gemini daily quota exhausted',
      },
      'invalid-key': {
        log: `Gemini API key #${keyIndex} is invalid. Opening circuit.`,
        durationMs: GeminiSlotCircuit.DAILY_QUOTA_COOLDOWN_MS,
        reason: 'invalid-api-key',
        message: 'Gemini API key invalid',
      },
      'sustained-503': {
        log: `Gemini returned sustained 503 for key #${keyIndex} / model ${model}. Opening circuit.`,
        durationMs: GeminiSlotCircuit.TRANSIENT_COOLDOWN_MS,
        reason: 'service-unavailable',
        message: 'Gemini service unavailable (sustained 503)',
      },
    }[kind];

    logger.warn(config.log);
    this.open(circuitKey, config.durationMs, config.reason);
    throw new AIProviderError(config.message, { skipped: true, reason: config.reason });
  }
}

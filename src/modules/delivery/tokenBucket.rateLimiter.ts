import ms from 'ms';

export interface TokenBucketOptions {
  capacity?: number;
  refillRatePerSecond?: number;
  windowMs?: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface IKeyedRateLimiter {
  consume(key: string, tokensNeeded?: number): RateLimitDecision;
  reset(key?: string): void;
}

export interface KeyedTokenBucketOptions {
  capacity: number;
  windowMs: number;
  maxKeys?: number;
}

const ONE_SECOND_MS = ms('1s');
const JITTER_BUFFER_MS = ms('5ms');
const DEFAULT_MAX_KEYS = 10_000;

/**
 * TokenBucketRateLimiter (Sliding Window Log Rate Limiter)
 * Strictly enforces that no more than maxTokensPerWindow dispatches
 * can occur in any rolling window (default: 1000ms), guaranteeing full compliance
 * with Telegram broadcast and HTTP rate limit policies without burst overruns.
 */
export class TokenBucketRateLimiter {
  private readonly maxTokensPerWindow: number;
  private readonly windowMs: number;
  private readonly timestamps: number[] = [];

  constructor(options?: TokenBucketOptions) {
    this.windowMs = options?.windowMs && options.windowMs > 0 ? options.windowMs : ONE_SECOND_MS;
    this.maxTokensPerWindow =
      options?.windowMs && options.windowMs > 0
        ? (options.capacity ?? options.refillRatePerSecond ?? 25)
        : (options?.refillRatePerSecond ?? 25);
  }

  private pruneExpired(now: number): void {
    while (this.timestamps.length > 0 && this.timestamps[0] <= now - this.windowMs) {
      this.timestamps.shift();
    }
  }

  /**
   * Acquires the specified number of tokens (default: 1).
   * Asynchronously pauses if acquiring would exceed maxTokensPerWindow in any rolling window.
   */
  public async acquire(tokensNeeded: number = 1): Promise<void> {
    if (tokensNeeded <= 0) return;

    let isWaiting = true;
    while (isWaiting) {
      const now = Date.now();
      this.pruneExpired(now);

      if (this.timestamps.length + tokensNeeded <= this.maxTokensPerWindow) {
        for (let i = 0; i < tokensNeeded; i++) {
          this.timestamps.push(Date.now());
        }
        isWaiting = false;
      } else {
        const oldest = this.timestamps[0];
        const waitMs = oldest + this.windowMs - now + JITTER_BUFFER_MS;
        await this.sleep(Math.max(waitMs, JITTER_BUFFER_MS));
      }
    }
  }

  /**
   * Non-blocking attempt to acquire tokens. Returns true if capacity is available in window, false otherwise.
   */
  public tryAcquire(tokensNeeded: number = 1): boolean {
    if (tokensNeeded <= 0) return true;

    const now = Date.now();
    this.pruneExpired(now);

    if (this.timestamps.length + tokensNeeded <= this.maxTokensPerWindow) {
      for (let i = 0; i < tokensNeeded; i++) {
        this.timestamps.push(now);
      }
      return true;
    }
    return false;
  }

  /**
   * Returns available tokens in the current rolling window.
   */
  public getAvailableTokens(): number {
    this.pruneExpired(Date.now());
    return Math.max(0, this.maxTokensPerWindow - this.timestamps.length);
  }

  /**
   * Returns whole seconds until the oldest token in the active window expires.
   */
  public getRetryAfterSeconds(): number {
    const now = Date.now();
    this.pruneExpired(now);
    if (this.timestamps.length < this.maxTokensPerWindow) {
      return 0;
    }
    const oldest = this.timestamps[0] ?? now;
    return Math.max(1, Math.ceil((oldest + this.windowMs - now) / ONE_SECOND_MS));
  }

  /**
   * Resets rate limiter window.
   */
  public reset(): void {
    this.timestamps.length = 0;
  }

  private sleep(sleepMs: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, sleepMs));
  }
}

/**
 * Per-key sliding-window rate limiter built on top of TokenBucketRateLimiter.
 * Bounds tracked keys to prevent unbounded memory growth under randomized keys.
 */
export class KeyedTokenBucketRateLimiter implements IKeyedRateLimiter {
  private readonly capacity: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly buckets = new Map<
    string,
    { limiter: TokenBucketRateLimiter; lastSeenAt: number }
  >();

  constructor(options: KeyedTokenBucketOptions) {
    this.capacity = Math.max(1, options.capacity);
    this.windowMs = Math.max(1, options.windowMs);
    this.maxKeys = options.maxKeys ?? DEFAULT_MAX_KEYS;
  }

  public consume(key: string, tokensNeeded: number = 1): RateLimitDecision {
    const now = Date.now();
    const normalizedKey = key || 'unknown';
    let entry = this.buckets.get(normalizedKey);

    if (!entry) {
      this.evictIfNeeded(now);
      entry = {
        limiter: new TokenBucketRateLimiter({
          capacity: this.capacity,
          windowMs: this.windowMs,
        }),
        lastSeenAt: now,
      };
      this.buckets.set(normalizedKey, entry);
    } else {
      entry.lastSeenAt = now;
    }

    const allowed = entry.limiter.tryAcquire(tokensNeeded);
    return {
      allowed,
      remaining: entry.limiter.getAvailableTokens(),
      retryAfterSeconds: allowed ? 0 : entry.limiter.getRetryAfterSeconds(),
    };
  }

  public reset(key?: string): void {
    if (key !== undefined) {
      this.buckets.delete(key);
      return;
    }
    this.buckets.clear();
  }

  private evictIfNeeded(now: number): void {
    if (this.buckets.size < this.maxKeys) {
      return;
    }

    for (const [k, entry] of this.buckets.entries()) {
      if (
        now - entry.lastSeenAt >= this.windowMs &&
        entry.limiter.getAvailableTokens() === this.capacity
      ) {
        this.buckets.delete(k);
      }
    }

    while (this.buckets.size >= this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }
}

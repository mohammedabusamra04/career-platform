import ms from 'ms';

export interface DomainRateLimiterOptions {
  minDelayMs?: number;
}

/**
 * Enforces per-domain request pacing so concurrent background workers
 * do not trigger 429 or Cloudflare rate limits on the same job board.
 */
export class DomainRateLimiter {
  private readonly minDelayMs: number;
  private readonly nextAvailableAtByDomain = new Map<string, number>();

  constructor(options: DomainRateLimiterOptions = {}) {
    this.minDelayMs = options.minDelayMs ?? ms('1.2s');
  }

  public extractDomain(rawUrl: string): string {
    try {
      const hostname = new URL(rawUrl).hostname.trim().toLowerCase();
      return hostname.replace(/^www\./, '');
    } catch {
      return 'unknown';
    }
  }

  public async waitForDomainSlot(rawUrl: string): Promise<void> {
    if (this.minDelayMs <= 0) {
      return;
    }

    const domain = this.extractDomain(rawUrl);
    const now = Date.now();
    const nextAllowed = this.nextAvailableAtByDomain.get(domain) ?? now;
    const scheduledAt = Math.max(now, nextAllowed);

    // Reserve next slot before awaiting so concurrent callers serialize per domain.
    this.nextAvailableAtByDomain.set(domain, scheduledAt + this.minDelayMs);

    const waitMs = scheduledAt - now;
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  public clear(): void {
    this.nextAvailableAtByDomain.clear();
  }
}

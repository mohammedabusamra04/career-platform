import ms from 'ms';
import type { Cache, CacheSetEntry } from './cache.interface.js';

interface InMemoryEntry {
  serialized: string;
  expiresAt: number | null;
}

const DEFAULT_MAX_ENTRIES = 10_000;

/**
 * Bounded, TTL-aware in-memory Cache implementation used as a graceful fallback
 * when Redis is unavailable or degraded.
 */
export class InMemoryCache implements Cache {
  private readonly store = new Map<string, InMemoryEntry>();

  constructor(private readonly maxEntries: number = DEFAULT_MAX_ENTRIES) {}

  async set<T>(key: string, value: T, ttl?: number): Promise<void> {
    this.writeEntry(key, value, ttl);
  }

  async setIfNotExists<T>(key: string, value: T, ttl?: number): Promise<boolean> {
    if (this.readValidEntry(key) !== undefined) {
      return false;
    }

    this.writeEntry(key, value, ttl);
    return true;
  }

  async get<T>(key: string): Promise<T | null> {
    const entry = this.readValidEntry(key);
    if (!entry) {
      return null;
    }

    try {
      return JSON.parse(entry.serialized) as T;
    } catch {
      this.store.delete(key);
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async mget<T>(keys: string[]): Promise<(T | null)[]> {
    if (keys.length === 0) {
      return [];
    }

    return Promise.all(keys.map((key) => this.get<T>(key)));
  }

  async mset<T>(entries: ReadonlyArray<CacheSetEntry<T>>): Promise<void> {
    for (const entry of entries) {
      this.writeEntry(entry.key, entry.value, entry.ttl);
    }
  }

  private readValidEntry(key: string): InMemoryEntry | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      return undefined;
    }

    if (entry.expiresAt !== null && Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }

    return entry;
  }

  private writeEntry<T>(key: string, value: T, ttlSeconds?: number): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    const expiresAt =
      ttlSeconds !== undefined && ttlSeconds > 0 ? Date.now() + ttlSeconds * ms('1s') : null;

    this.store.set(key, {
      serialized: JSON.stringify(value),
      expiresAt,
    });
  }
}

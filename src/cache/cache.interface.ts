export interface CacheSetEntry<T = unknown> {
  key: string;
  value: T;
  ttl?: number;
}

export interface Cache {
  set<T>(key: string, value: T, ttl?: number): Promise<void>;

  setIfNotExists<T>(key: string, value: T, ttl?: number): Promise<boolean>;

  get<T>(key: string): Promise<T | null>;

  delete(key: string): Promise<void>;

  mget<T>(keys: string[]): Promise<(T | null)[]>;

  mset<T>(entries: ReadonlyArray<CacheSetEntry<T>>): Promise<void>;
}

export type ICache = Cache;

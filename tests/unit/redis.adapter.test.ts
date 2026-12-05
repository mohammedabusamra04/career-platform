import { describe, expect, it, vi } from 'vitest';
import { RedisAdapter } from '../../src/cache/redis.adapter.js';

describe('RedisAdapter', () => {
  it('should set a value in Redis', async () => {
    const client = {
      set: vi.fn().mockResolvedValue('OK'),
    };

    const cache = new RedisAdapter(client as never);

    await cache.set('test:key', { name: 'Mohammed' });

    expect(client.set).toHaveBeenCalledWith('test:key', JSON.stringify({ name: 'Mohammed' }));
  });

  it('should set a value with TTL', async () => {
    const client = {
      set: vi.fn().mockResolvedValue('OK'),
    };

    const cache = new RedisAdapter(client as never);

    await cache.set('jobs:test', { title: 'Backend Developer' }, 86400);

    expect(client.set).toHaveBeenCalledWith(
      'jobs:test',
      JSON.stringify({ title: 'Backend Developer' }),
      {
        EX: 86400,
      },
    );
  });

  it('should set a value only if key does not exist', async () => {
    const client = {
      set: vi.fn().mockResolvedValue('OK'),
    };

    const cache = new RedisAdapter(client as never);

    const result = await cache.setIfNotExists('test:key', true);

    expect(result).toBe(true);

    expect(client.set).toHaveBeenCalledWith('test:key', JSON.stringify(true), {
      NX: true,
    });
  });

  it('should return false when key already exists', async () => {
    const client = {
      set: vi.fn().mockResolvedValue(null),
    };

    const cache = new RedisAdapter(client as never);

    const result = await cache.setIfNotExists('test:key', true);

    expect(result).toBe(false);
  });

  it('should set a value with NX and TTL', async () => {
    const client = {
      set: vi.fn().mockResolvedValue('OK'),
    };

    const cache = new RedisAdapter(client as never);

    const result = await cache.setIfNotExists('fingerprint:test', true, 86400);

    expect(result).toBe(true);

    expect(client.set).toHaveBeenCalledWith('fingerprint:test', JSON.stringify(true), {
      NX: true,
      EX: 86400,
    });
  });

  it('should get a value from Redis', async () => {
    const client = {
      get: vi.fn().mockResolvedValue(JSON.stringify({ title: 'Backend Developer' })),
    };

    const cache = new RedisAdapter(client as never);

    const result = await cache.get<{ title: string }>('jobs:test');

    expect(result).toEqual({
      title: 'Backend Developer',
    });

    expect(client.get).toHaveBeenCalledWith('jobs:test');
  });

  it('should return null when key does not exist', async () => {
    const client = {
      get: vi.fn().mockResolvedValue(null),
    };

    const cache = new RedisAdapter(client as never);

    const result = await cache.get('missing:key');

    expect(result).toBeNull();
  });

  it('should delete a value from Redis', async () => {
    const client = {
      del: vi.fn().mockResolvedValue(1),
    };

    const cache = new RedisAdapter(client as never);

    await cache.delete('test:key');

    expect(client.del).toHaveBeenCalledWith('test:key');
  });

  it('should degrade gracefully when Redis SET fails', async () => {
    const error = new Error('Redis unavailable');

    const client = {
      set: vi.fn().mockRejectedValue(error),
    };

    const cache = new RedisAdapter(client as never);

    await expect(cache.set('test:key', 'value')).resolves.toBeUndefined();
  });

  it('should return null gracefully when Redis GET fails', async () => {
    const error = new Error('Redis unavailable');

    const client = {
      get: vi.fn().mockRejectedValue(error),
    };

    const cache = new RedisAdapter(client as never);

    await expect(cache.get('test:key')).resolves.toBeNull();
  });

  it('should degrade gracefully when Redis DELETE fails', async () => {
    const error = new Error('Redis unavailable');

    const client = {
      del: vi.fn().mockRejectedValue(error),
    };

    const cache = new RedisAdapter(client as never);

    await expect(cache.delete('test:key')).resolves.toBeUndefined();
  });

  describe('mget and mset batching with graceful in-memory fallback (TASK-53)', () => {
    it('should fetch multiple keys in one Redis mGet call preserving order and nulls', async () => {
      const client = {
        isReady: true,
        mGet: vi
          .fn()
          .mockResolvedValue([JSON.stringify({ id: 1 }), null, JSON.stringify({ id: 3 })]),
      };

      const cache = new RedisAdapter(client as never);
      const results = await cache.mget<{ id: number }>(['k1', 'k2', 'k3']);

      expect(client.mGet).toHaveBeenCalledTimes(1);
      expect(client.mGet).toHaveBeenCalledWith(['k1', 'k2', 'k3']);
      expect(results).toEqual([{ id: 1 }, null, { id: 3 }]);
    });

    it('should return empty array for empty mget without calling Redis', async () => {
      const client = {
        isReady: true,
        mGet: vi.fn(),
      };

      const cache = new RedisAdapter(client as never);
      const results = await cache.mget([]);

      expect(results).toEqual([]);
      expect(client.mGet).not.toHaveBeenCalled();
    });

    it('should pipeline multiple sets with TTLs in one multi().execAsPipeline() round-trip', async () => {
      const pipeline = {
        set: vi.fn().mockReturnThis(),
        execAsPipeline: vi.fn().mockResolvedValue(['OK', 'OK']),
      };
      const client = {
        isReady: true,
        multi: vi.fn().mockReturnValue(pipeline),
      };

      const cache = new RedisAdapter(client as never);
      await cache.mset([
        { key: 'job:1', value: { title: 'A' }, ttl: 3600 },
        { key: 'job:2', value: { title: 'B' } },
      ]);

      expect(client.multi).toHaveBeenCalledTimes(1);
      expect(pipeline.set).toHaveBeenCalledWith('job:1', JSON.stringify({ title: 'A' }), {
        EX: 3600,
      });
      expect(pipeline.set).toHaveBeenCalledWith('job:2', JSON.stringify({ title: 'B' }));
      expect(pipeline.execAsPipeline).toHaveBeenCalledTimes(1);
    });

    it('should fall back gracefully to in-memory cache when Redis is unavailable', async () => {
      const client = {
        isReady: false,
        mGet: vi.fn(),
        multi: vi.fn(),
        get: vi.fn(),
        set: vi.fn(),
      };

      const cache = new RedisAdapter(client as never);
      await cache.mset([
        { key: 'user:1:sent:fp1', value: { sent: true }, ttl: 60 },
        { key: 'user:1:sent:fp2', value: { sent: true }, ttl: 60 },
      ]);

      const values = await cache.mget<{ sent: boolean }>([
        'user:1:sent:fp1',
        'user:1:sent:missing',
        'user:1:sent:fp2',
      ]);

      expect(client.multi).not.toHaveBeenCalled();
      expect(client.mGet).not.toHaveBeenCalled();
      expect(values).toEqual([{ sent: true }, null, { sent: true }]);
    });

    it('should fall back to in-memory cache when Redis mGet or pipeline throws', async () => {
      const pipeline = {
        set: vi.fn().mockReturnThis(),
        execAsPipeline: vi.fn().mockRejectedValue(new Error('ETIMEDOUT')),
      };
      const client = {
        isReady: true,
        multi: vi.fn().mockReturnValue(pipeline),
        mGet: vi.fn().mockRejectedValue(new Error('ETIMEDOUT')),
      };

      const cache = new RedisAdapter(client as never);
      await expect(
        cache.mset([{ key: 'k:err', value: { ok: true }, ttl: 60 }]),
      ).resolves.toBeUndefined();

      const res = await cache.mget<{ ok: boolean }>(['k:err', 'k:none']);
      expect(res).toEqual([{ ok: true }, null]);
    });
  });
});

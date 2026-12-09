import type { Middleware } from 'grammy';
import ms from 'ms';
import logger from '../../shared/utils/logger.js';

const DEDUP_WINDOW_MS = ms('10s');
const MAX_TRACKED_KEYS = 20_000;
const processedKeys = new Map<string, number>();

export const clearDeduplicationCache = (): void => {
  processedKeys.clear();
};

function pruneExpiredKeys(now: number): void {
  if (processedKeys.size < MAX_TRACKED_KEYS) {
    return;
  }
  for (const [entryKey, expiresAt] of processedKeys.entries()) {
    if (expiresAt <= now) {
      processedKeys.delete(entryKey);
    }
  }
  while (processedKeys.size >= MAX_TRACKED_KEYS) {
    const oldest = processedKeys.keys().next();
    if (oldest.done) break;
    processedKeys.delete(oldest.value);
  }
}

export const deduplicateMiddleware: Middleware = async (ctx, next) => {
  let key: string | null = null;

  if (ctx.message) {
    key = `msg:${ctx.chat?.id}:${ctx.message.message_id}`;
  } else if (ctx.callbackQuery) {
    const cbId = ctx.callbackQuery.id || ctx.update?.update_id;
    key = cbId ? `cb:${cbId}` : null;
  }

  if (key) {
    const now = Date.now();
    const existingExpiry = processedKeys.get(key);
    if (existingExpiry !== undefined && existingExpiry > now) {
      logger.warn(`[DEDUPLICATE] Dropping duplicate update for key: ${key}`);
      return;
    }

    pruneExpiredKeys(now);
    processedKeys.set(key, now + DEDUP_WINDOW_MS);
  }

  await next();
};

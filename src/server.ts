import type http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import app from './app.js';
import { bot } from './bot/bot.js';
import { connectRedis } from './config/redis.js';
import redisClient from './config/redis.js';
import env from './config/env.js';
import { prisma } from './shared/database/prisma.service.js';
import {
  scheduledDigestRunner,
  missedSlotWatchdogService,
  jobEnrichmentWorker,
} from './config/services.js';

import logger from './shared/utils/logger.js';

export interface ServerBootstrapOptions {
  registerSignalHandlers?: boolean;
  exit?: (code: number) => void;
}

/**
 * Connects PostgreSQL and Redis before opening the HTTP port.
 * Exits non-zero with a clear log line if database connectivity fails at startup.
 */
export async function bootstrapServer(
  options: ServerBootstrapOptions = {},
): Promise<http.Server | null> {
  const exit = options.exit ?? ((code: number) => process.exit(code));
  const registerSignalHandlers = options.registerSignalHandlers ?? true;

  try {
    await prisma.connect();
  } catch (err: unknown) {
    logger.error(
      `Startup aborted — database connection failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    exit(1);
    return null;
  }

  try {
    await connectRedis();
  } catch (err: unknown) {
    logger.warn(
      `⚠️ Redis connection failed at startup, continuing without cache: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }

  const server = app.listen(env.port, () => {
    logger.info(`App is running on port ${env.port}`);
  });

  scheduledDigestRunner.start();
  missedSlotWatchdogService.start();
  jobEnrichmentWorker.start();

  if (env.telegramBotToken && env.telegramBotToken !== 'your_bot_token') {
    const defaultCommands = [
      { command: 'start', description: '⚡ Start & configure your Stack and market scope' },
      { command: 'jobs', description: 'Browse active roles matching your Stack' },
      { command: 'settings', description: 'Edit your Stack, target region, or bot language' },
      { command: 'pause', description: 'Temporarily pause job pings' },
      { command: 'resume', description: 'Resume your job pipeline immediately' },
      { command: 'stop', description: 'Unsubscribe and delete your data permanently' },
      { command: 'help', description: 'Display the DeployMe command guide' },
    ];

    const arabicCommands = [
      { command: 'start', description: '⚡ بدء الإعداد وضبط الـ Stack ونطاق السوق' },
      { command: 'jobs', description: 'استعراض أحدث الفرص المطابقة للـ Stack فوراً' },
      { command: 'settings', description: 'تعديل التخصص، نطاق السوق، أو لغة البوت' },
      { command: 'pause', description: 'إيقاف التنبيهات مؤقتاً' },
      { command: 'resume', description: 'إعادة تشغيل الـ Pipeline واستقبال الفرص فوراً' },
      { command: 'stop', description: 'إلغاء الاشتراك وحذف بياناتك نهائياً' },
      { command: 'help', description: 'عرض دليل أوامر DeployMe' },
    ];

    void Promise.all([
      bot.api.setMyCommands(defaultCommands),
      bot.api.setMyCommands(arabicCommands, { language_code: 'ar' }),
    ]).catch((err) => {
      logger.warn(
        `Failed to set Telegram bot commands: ${err instanceof Error ? err.message : String(err)}`,
      );
    });

    bot
      .start({
        drop_pending_updates: true,
      })
      .catch((error) => {
        logger.error(`Failed to start Telegram bot: ${error.message}`);
      });
  } else {
    logger.warn('TELEGRAM_BOT_TOKEN is not configured. Telegram bot polling skipped.');
  }

  async function gracefulShutdown(signal: string): Promise<void> {
    logger.info(`Received ${signal}. Starting graceful shutdown...`);

    scheduledDigestRunner.stop();
    missedSlotWatchdogService.stop();
    jobEnrichmentWorker.stop();

    try {
      await bot.stop();
    } catch (err: unknown) {
      logger.debug(`[Server] Bot stop skipped or already stopped: ${(err as Error).message}`);
    }

    server.close(() => {
      logger.info('HTTP server closed.');
    });

    if (redisClient.isOpen) {
      await redisClient.quit();
      logger.info('Redis connection closed.');
    }

    await prisma.disconnect();

    exit(0);
  }

  if (registerSignalHandlers) {
    process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
    process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
  }

  return server;
}

const isMainEntry =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (process.env.NODE_ENV !== 'test' && isMainEntry) {
  void bootstrapServer();
}

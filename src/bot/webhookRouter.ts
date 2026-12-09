import { Router, type Request, type Response } from 'express';
import type { Bot } from 'grammy';
import type { Update } from 'grammy/types';
import { z } from 'zod';
import type { BotContext } from './context.js';
import logger from '../shared/utils/logger.js';

export interface TelegramWebhookRouterOptions {
  secretToken?: string;
}

const telegramUpdateEnvelopeSchema = z
  .object({
    update_id: z.number().int().nonnegative(),
  })
  .passthrough();

/**
 * Creates an Express Router that validates incoming Telegram Update webhooks
 * and dispatches them through the provided GrammY Bot instance.
 */
export function createTelegramWebhookRouter(
  bot: Bot<BotContext>,
  options: TelegramWebhookRouterOptions = {},
): Router {
  const router = Router();

  router.post('/webhook', (req: Request, res: Response): void => {
    void (async () => {
      if (options.secretToken) {
        const provided = req.header('x-telegram-bot-api-secret-token');
        if (provided !== options.secretToken) {
          res.status(401).json({ ok: false, error: 'Unauthorized webhook token' });
          return;
        }
      }

      const parsed = telegramUpdateEnvelopeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'Invalid Telegram Update payload' });
        return;
      }

      try {
        await bot.handleUpdate(parsed.data as unknown as Update);
        res.status(200).json({ ok: true });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error(
          `[TelegramWebhook] Failed handling update ${parsed.data.update_id}: ${message}`,
        );
        res.status(500).json({ ok: false, error: 'Failed to process Telegram update' });
      }
    })();
  });

  return router;
}

import { Bot, session } from 'grammy';
import env from '../config/env.js';
import logger from '../shared/utils/logger.js';
import type { BotContext } from './context.js';
import type { PreferenceSession } from './session.js';
import { deduplicateMiddleware } from './middleware/deduplicate.middleware.js';
import { callbackValidationMiddleware } from './middleware/callbackValidation.middleware.js';

const botToken =
  env.telegramBotToken ||
  (process.env.NODE_ENV === 'test' || process.env.VITEST ? '123456:mock_test_token' : '');

if (!botToken) {
  throw new Error('TELEGRAM_BOT_TOKEN is not configured');
}

export const bot = new Bot<BotContext>(botToken);

bot.use(deduplicateMiddleware);
bot.use(callbackValidationMiddleware);

bot.use(
  session({
    initial(): PreferenceSession {
      return {
        step: 'specializations',
        language: 'ar',
        selectedSpecializations: [],
        preferences: {},
      };
    },
  }),
);

bot.catch((error) => {
  logger.error(`Telegram bot error: ${error.message}`);
});

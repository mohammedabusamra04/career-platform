import type { Bot } from 'grammy';
import type { BotContext } from '../context.js';
import type { IUserRepository } from '../../modules/users/repositories/user.repository.interface.js';
import type { IUserPreferenceRepository } from '../../modules/preferences/repositories/userPreference.repository.interface.js';
import { PrismaUserRepository } from '../../modules/users/repositories/prismaUser.repository.js';
import { cachedUserPreferenceRepository } from '../../modules/preferences/repositories/cachedUserPreference.repository.js';
import { UserStatus } from '../../modules/users/user.types.js';
import { buildSpecializationKeyboard } from '../keyboards/specialization.keyboard.js';
import {
  FrameworkFilterMode,
  Specialization,
} from '../../modules/preferences/preference.taxonomy.js';
import type { SupportedLanguage } from '../session.js';
import redisClient from '../../config/redis.js';
import { cacheKeys } from '../../cache/cache.keys.js';
import logger from '../../shared/utils/logger.js';

export interface StartHandlerDependencies {
  userRepository?: IUserRepository;
  preferenceRepository?: IUserPreferenceRepository;
}

const defaultUserRepository = new PrismaUserRepository();
const defaultPreferenceRepository: IUserPreferenceRepository = cachedUserPreferenceRepository;

function escapeMarkdown(text: string): string {
  return text.replace(/([*_[\]`])/g, '\\$1');
}

export function getWelcomeMessage(lang: SupportedLanguage, firstName?: string | null): string {
  const safeName = firstName ? ` ${escapeMarkdown(firstName)}` : '';

  if (lang === 'en') {
    return (
      `👋 Hey${safeName}, welcome to *DeployMe*!\n\n` +
      `⚡ Ready to ship your career to production? Pick your tech stack, and I'll filter out the noise and ping you with roles tailored to your skills.\n\n` +
      `*Step 1:* Select between *1 and 3 specializations* that match your stack:\n` +
      `*(Tap an option to mark it with a green checkmark ✅, then tap Confirm Stack)*`
    );
  }

  return (
    `👋 أهلاً بك يا${safeName} في *DeployMe (ديبلوي مي)*!\n\n` +
    `⚡ جاهز تطلع Production؟ حدد تخصصك والـ Stack تبعك، وأنا بفلتر السوق وبعملك Ping بالفرص اللي بتفصّل على مهاراتك بدون أي رغي أو إزعاج.\n\n` +
    `*الخطوة 1:* اختار من *1 إلى 3 تخصصات* بتطابق الـ Stack تبعك:\n` +
    `*(اضغط على التخصص لتحديده بعلامة الصح الأخضر ✅ ثم اضغط تأكيد الـ Stack)*`
  );
}

export function registerStartHandler(
  bot: Bot<BotContext>,
  deps: StartHandlerDependencies = {},
): void {
  const userRepo = deps.userRepository ?? defaultUserRepository;
  const prefRepo = deps.preferenceRepository ?? defaultPreferenceRepository;

  const handleStart = async (ctx: BotContext) => {
    const telegramId = ctx.from?.id;
    const firstName = ctx.from?.first_name || null;
    const username = ctx.from?.username || null;
    const startPayload =
      typeof (ctx as { match?: unknown }).match === 'string'
        ? String((ctx as { match?: string }).match)
            .trim()
            .toLowerCase()
        : '';

    if (startPayload === 'web') {
      logger.info(
        `[StartHandler] Web-referred onboarding triggered (telegramId=${telegramId ?? 'unknown'})`,
      );
      if (redisClient.isOpen) {
        void redisClient.incr(cacheKeys.webBotReferrals()).catch(() => {});
      }
    }

    const language: SupportedLanguage = ctx.session?.language || 'ar';
    let selectedSpecializations: Specialization[] = [];
    let selectedFrameworks: string[] = [];
    let selectedFrameworkMode: FrameworkFilterMode = FrameworkFilterMode.BOOST;

    if (telegramId) {
      try {
        // Query database: load existing user or create active new user
        const existingUser = await userRepo.findByTelegramId(telegramId);
        if (!existingUser) {
          await userRepo.create({
            telegramId,
            firstName,
            username,
            status: UserStatus.ACTIVE,
          });
          logger.info(`[StartHandler] Created new user with telegramId: ${telegramId}`);
        } else {
          // User exists: load existing preferences if available
          const existingPrefs = await prefRepo.findByUserId(existingUser.id);
          if (existingPrefs?.specializations?.length) {
            selectedSpecializations = [...existingPrefs.specializations];
          }
          if (existingPrefs?.frameworks?.length) {
            selectedFrameworks = [...existingPrefs.frameworks];
          }
          if (existingPrefs?.frameworkFilterMode) {
            selectedFrameworkMode = existingPrefs.frameworkFilterMode;
          }
        }
      } catch (err: unknown) {
        logger.error(`[StartHandler] Database error handling /start: ${(err as Error).message}`);
      }
    }

    // Reset preference session state (idempotency guarantee)
    ctx.session = {
      step: 'specializations',
      language,
      selectedSpecializations,
      ...(selectedFrameworks.length > 0 ? { selectedFrameworks, selectedFrameworkMode } : {}),
      preferences: {},
    };

    const message = getWelcomeMessage(language, firstName);
    const keyboard = buildSpecializationKeyboard(selectedSpecializations, language);

    await ctx.reply(message, {
      parse_mode: 'Markdown',
      reply_markup: keyboard,
    });
  };

  bot.command('start', handleStart);

  if (typeof bot.hears === 'function') {
    bot.hears(
      [
        '⚡ ابدأ البحث',
        '⚡ ابدأ البحث عن فرص (Deploy)',
        '⚡ Start Job Search',
        'Start Job Search',
        'Start',
        '/start',
      ],
      handleStart,
    );
  }

  if (typeof bot.callbackQuery === 'function') {
    bot.callbackQuery('start_search', async (ctx) => {
      await ctx.answerCallbackQuery();
      await handleStart(ctx);
    });
  }
}

import { UserStatus } from '../../modules/users/user.types.js';
import type { Bot } from 'grammy';
import type { BotContext } from '../context.js';
import type { IUserRepository } from '../../modules/users/repositories/user.repository.interface.js';
import type { IUserPreferenceRepository } from '../../modules/preferences/repositories/userPreference.repository.interface.js';
import { PrismaUserRepository } from '../../modules/users/repositories/prismaUser.repository.js';
import { cachedUserPreferenceRepository } from '../../modules/preferences/repositories/cachedUserPreference.repository.js';
import {
  FrameworkFilterMode,
  RegionPreference,
  Specialization,
  formatFrameworksSummary,
  formatMarketScopeSummary,
  type MarketScope,
} from '../../modules/preferences/preference.taxonomy.js';
import {
  buildSpecializationKeyboard,
  SPECIALIZATION_OPTIONS,
} from '../keyboards/specialization.keyboard.js';
import { buildDigestPaginationKeyboard } from '../keyboards/digestPagination.keyboard.js';
import { escapeTelegramMarkdown } from '../../modules/notifications/telegram/digestCard.formatter.js';
import { formatExperienceDisplay } from './settingsDashboard.formatter.js';
import { getWelcomeMessage } from './start.handler.js';
import type { SupportedLanguage } from '../session.js';
import {
  firstDigestService,
  type FirstDigestService,
} from '../../modules/delivery/firstDigest.service.js';
import logger from '../../shared/utils/logger.js';

export interface ConfirmationHandlerDependencies {
  userRepository?: IUserRepository;
  preferenceRepository?: IUserPreferenceRepository;
  firstDigestService?: FirstDigestService;
}

const defaultUserRepository = new PrismaUserRepository();
const defaultPreferenceRepository: IUserPreferenceRepository = cachedUserPreferenceRepository;
const defaultFirstDigestService = firstDigestService;

const REGION_LABELS = {
  [RegionPreference.BOTH]: {
    ar: '🌍 السوق العربي والدولي معاً',
    en: '🌍 Arab & International Markets',
  },
  [RegionPreference.ARAB]: {
    ar: '🏢 السوق العربي وفرص الشرق الأوسط',
    en: '🏢 Arab & Middle East Market Only',
  },
  [RegionPreference.INTERNATIONAL]: {
    ar: '🌐 السوق الدولي وفرص الـ Remote عالمياً',
    en: '🌐 International & Global Remote Only',
  },
};

export function formatSpecializationDisplay(spec: Specialization | string): string {
  const option = SPECIALIZATION_OPTIONS.find((opt) => opt.key === spec);
  if (option) {
    return escapeTelegramMarkdown(option.label);
  }
  return escapeTelegramMarkdown(String(spec));
}

export function formatSummaryCard(
  specializations: Specialization[],
  region: RegionPreference,
  lang: SupportedLanguage = 'ar',
  experienceLevel?: string | null,
  marketOptions?: {
    targetMarkets?: MarketScope[];
    targetCountry?: string | null;
    frameworks?: string[];
    frameworkFilterMode?: FrameworkFilterMode | string | null;
  },
): string {
  const specsList =
    specializations.length > 0
      ? specializations.map(formatSpecializationDisplay).join(', ')
      : 'None';
  const rawMarketText =
    marketOptions?.targetMarkets && marketOptions.targetMarkets.length > 0
      ? formatMarketScopeSummary(marketOptions.targetMarkets, marketOptions.targetCountry, lang)
      : REGION_LABELS[region]
        ? REGION_LABELS[region][lang]
        : REGION_LABELS[RegionPreference.BOTH][lang];
  const regionLabel = escapeTelegramMarkdown(rawMarketText);
  const expLabel = escapeTelegramMarkdown(formatExperienceDisplay(experienceLevel, lang));
  const hasFrameworks =
    Array.isArray(marketOptions?.frameworks) && marketOptions.frameworks.length > 0;
  const fwLineEn = hasFrameworks
    ? `🧩 *Frameworks & Stack:*\n• ${escapeTelegramMarkdown(
        formatFrameworksSummary(
          marketOptions?.frameworks ?? [],
          marketOptions?.frameworkFilterMode,
          'en',
        ),
      )}\n\n`
    : '';
  const fwLineAr = hasFrameworks
    ? `🧩 *الفريمورك والتقنيات:*\n• ${escapeTelegramMarkdown(
        formatFrameworksSummary(
          marketOptions?.frameworks ?? [],
          marketOptions?.frameworkFilterMode,
          'ar',
        ),
      )}\n\n`
    : '';

  if (lang === 'en') {
    return (
      `📋 *Review Your DeployMe Pipeline Config*\n\n` +
      `🎯 *Tech Stack / Specializations:*\n• ${specsList}\n\n` +
      fwLineEn +
      `📍 *Target Market:*\n• ${regionLabel}\n\n` +
      `📊 *Experience Level:*\n• ${expLabel}\n\n` +
      `⏰ *Delivery Schedule:*\n• You will receive a curated daily digest of matching tech roles every evening ⚡\n\n` +
      `Hit *Save & Deploy Pipeline* to launch your alerts!`
    );
  }

  return (
    `📋 *ملخص إعدادات الـ Pipeline تبعك*\n\n` +
    `🎯 *التخصصات والـ Stack المختار:*\n• ${specsList}\n\n` +
    fwLineAr +
    `📍 *نطاق السوق المستهدف:*\n• ${regionLabel}\n\n` +
    `📊 *مستوى الخبرة:*\n• ${expLabel}\n\n` +
    `⏰ *نظام الإرسال:*\n• رح توصلك تجميعة يومية بأفضل الفرص التقنية المطابقة لمجالك كل مساء ⚡\n\n` +
    `اضغط على *تأكيد وتشغيل الـ Pipeline* عشان نبدأ!`
  );
}

export function registerConfirmationHandler(
  bot: Bot<BotContext>,
  deps: ConfirmationHandlerDependencies = {},
): void {
  const userRepo = deps.userRepository ?? defaultUserRepository;
  const prefRepo = deps.preferenceRepository ?? defaultPreferenceRepository;
  const digestService = deps.firstDigestService ?? defaultFirstDigestService;

  // 1. Confirm and Save: pref_confirm
  bot.callbackQuery('pref_confirm', async (ctx) => {
    const telegramId = ctx.from?.id;
    const lang: SupportedLanguage = ctx.session?.language || 'ar';
    const specializations = ctx.session?.selectedSpecializations || [];
    const regionPreference = ctx.session?.selectedRegion || RegionPreference.BOTH;

    if (!telegramId || specializations.length === 0) {
      const errorMsg =
        lang === 'en'
          ? '⚠️ Unable to save config. Please run /start to configure your stack.'
          : '⚠️ تعذر حفظ الإعدادات. يرجى البدء مجدداً عبر الأمر /start لإكمال الضبط.';
      await ctx.answerCallbackQuery({ text: errorMsg, show_alert: true });
      return;
    }

    try {
      // 1. Look up user record
      let user = await userRepo.findByTelegramId(telegramId);
      if (!user) {
        user = await userRepo.create({
          telegramId,
          firstName: ctx.from?.first_name || null,
          username: ctx.from?.username || null,
        });
      }
      if (
        user.status &&
        user.status !== UserStatus.ACTIVE &&
        typeof userRepo.updateStatusById === 'function'
      ) {
        await userRepo.updateStatusById(user.id, UserStatus.ACTIVE);
      }

      // 2. Transactionally save preferences (preserving any configured experience level)
      const existingPrefs = await prefRepo.findByUserId(user.id);
      const rawExp =
        ctx.session?.selectedExperience ||
        existingPrefs?.experienceLevel ||
        ctx.session?.preferences?.experienceLevel ||
        undefined;
      const experienceLevel = rawExp && rawExp !== 'ALL' ? rawExp : undefined;

      const selectedMarkets = ctx.session?.selectedMarkets;
      const selectedCountry = ctx.session?.selectedCountry;
      const marketPayload =
        selectedMarkets && selectedMarkets.length > 0
          ? {
              targetMarkets: selectedMarkets,
              targetCountry: selectedCountry ?? null,
            }
          : {};

      const sessionFrameworks = ctx.session?.selectedFrameworks;
      const resolvedFrameworks =
        sessionFrameworks && sessionFrameworks.length > 0
          ? sessionFrameworks
          : existingPrefs?.frameworks;
      const resolvedFrameworkMode =
        ctx.session?.selectedFrameworkMode ?? existingPrefs?.frameworkFilterMode;
      const frameworkPayload =
        resolvedFrameworks && resolvedFrameworks.length > 0
          ? {
              frameworks: resolvedFrameworks,
              ...(resolvedFrameworkMode ? { frameworkFilterMode: resolvedFrameworkMode } : {}),
            }
          : {};

      await prefRepo.savePreferences(user.id, {
        specializations,
        regionPreference,
        ...marketPayload,
        ...frameworkPayload,
        experienceLevel: experienceLevel as any,
      });

      // 3. Update session step
      if (ctx.session) {
        ctx.session.step = 'confirmation';
      }

      await ctx.answerCallbackQuery({
        text: lang === 'en' ? 'Pipeline deployed! ✅' : 'تم تشغيل الـ Pipeline بنجاح! ✅',
      });

      // 4. Send rich confirmation & next steps message
      const successMessage =
        lang === 'en'
          ? `⚡ *All set! Your DeployMe pipeline is live!*\n\n` +
            `✅ Your stack & market preferences are saved.\n` +
            `📬 We'll ping you automatically every evening with top matching roles.\n\n` +
            `💡 *Quick Commands:*\n` +
            `• /jobs - Browse matching roles right now\n` +
            `• /settings - Adjust your stack or market scope\n` +
            `• /help - View all available commands`
          : `⚡ *جاهز للـ Production! تم تشغيل الـ Pipeline بنجاح!*\n\n` +
            `✅ تم حفظ إعدادات الـ Stack ونطاق السوق في النظام.\n` +
            `📬 رح نعملك Ping يومياً كل مساء بأقوى الفرص التقنية المطابقة لمجالك.\n\n` +
            `💡 *أوامر سريعة بتفيدك:*\n` +
            `• /jobs - تصفح الفرص المطابقة لـ Stack تبعك حالياً\n` +
            `• /settings - تعديل تخصصاتك أو نطاق السوق في أي وقت\n` +
            `• /help - عرض دليل الأوامر والمساعدة`;

      await ctx.reply(successMessage, {
        parse_mode: 'Markdown',
      });

      // 5. Send searching placeholder message (TASK-40.1 Acceptance Criteria)
      const searchingText =
        lang === 'en'
          ? 'Scanning active roles matching your stack right now... 🔍'
          : 'بنفحص السوق وبنفلتر أنسب الفرص لـ Stack تبعك هلق... 🔍';

      const searchingMsg = await ctx.reply(searchingText, {
        parse_mode: 'Markdown',
      });

      // 6. Query active jobs, score & deliver Page 1 immediately (<1.5s)
      try {
        const digest = await digestService.generateAndDeliverFirstDigest(user.id, {
          specializations,
          regionPreference,
          ...marketPayload,
          ...frameworkPayload,
          experienceLevel,
        });

        const digestCard = digestService.formatDigestMessage(digest, {
          language: lang,
        });

        const replyMarkup =
          !digest.hasMatches || digest.jobs.length === 0
            ? digestService.buildEmptyStateKeyboard(lang)
            : buildDigestPaginationKeyboard(1, 1, lang, digest.jobs);

        // Edit searching message with formatted digest cards and empty state buttons if 0 matches
        if (searchingMsg && searchingMsg.message_id && ctx.chat) {
          await ctx.api.editMessageText(ctx.chat.id, searchingMsg.message_id, digestCard, {
            parse_mode: 'Markdown',
            link_preview_options: { is_disabled: true },
            reply_markup: replyMarkup,
          });

          // Record delivered jobs to SentJob ONLY after message dispatch succeeds
          if (digest.deliveredJobIds.length > 0) {
            await digestService.recordDeliveredJobs(user.id, digest.deliveredJobIds);
          }
        }
      } catch (digestErr: unknown) {
        logger.error(
          `[ConfirmationHandler] First digest delivery error: ${(digestErr as Error).message}`,
        );

        // Fallback: update placeholder so user is not stuck on "Searching..."
        if (searchingMsg && searchingMsg.message_id && ctx.chat) {
          const fallbackText =
            lang === 'en'
              ? 'Could not load your instant digest right now, but your pipeline is active! You will receive your digest in the upcoming evening cycle (21:00).'
              : 'تعذر تحميل التجميعة الفورية حالياً، بس الـ Pipeline شغال تمام! رح توصلك تجميعتك في الجولة المسائية القادمة (21:00).';

          try {
            await ctx.api.editMessageText(ctx.chat.id, searchingMsg.message_id, fallbackText);
          } catch (fallbackErr: unknown) {
            logger.warn(
              `[ConfirmationHandler] Secondary fallback edit error: ${(fallbackErr as Error).message}`,
            );
          }
        }
      }
    } catch (err: unknown) {
      logger.error(`[ConfirmationHandler] Error saving preferences: ${(err as Error).message}`);
      await ctx.answerCallbackQuery({
        text:
          lang === 'en'
            ? '⚠️ An error occurred while saving your preferences. Please try again.'
            : '⚠️ حدث خطأ أثناء حفظ إعداداتك. يرجى المحاولة مرة أخرى.',
        show_alert: true,
      });
    }
  });

  // 2. Edit Preferences: pref_edit (Return to Step 1: Specializations)
  bot.callbackQuery('pref_edit', async (ctx) => {
    if (!ctx.session) {
      ctx.session = {
        step: 'specializations',
        language: 'ar',
        selectedSpecializations: [],
        preferences: {},
      };
    }

    ctx.session.step = 'specializations';
    const lang = ctx.session.language || 'ar';
    const selectedSpecs = ctx.session.selectedSpecializations || [];
    const firstName = ctx.from?.first_name || null;

    await ctx.answerCallbackQuery();

    const welcomeMsg = getWelcomeMessage(lang, firstName);
    const keyboard = buildSpecializationKeyboard(selectedSpecs, lang);

    try {
      await ctx.editMessageText(welcomeMsg, {
        parse_mode: 'Markdown',
        reply_markup: keyboard,
      });
    } catch (err: unknown) {
      logger.info(`[ConfirmationHandler] pref_edit: ${(err as Error).message}`);
    }
  });
}

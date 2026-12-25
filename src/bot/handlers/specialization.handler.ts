import type { Bot } from 'grammy';
import type { BotContext } from '../context.js';
import type { IUserRepository } from '../../modules/users/repositories/user.repository.interface.js';
import type { IUserPreferenceRepository } from '../../modules/preferences/repositories/userPreference.repository.interface.js';
import { PrismaUserRepository } from '../../modules/users/repositories/prismaUser.repository.js';
import { cachedUserPreferenceRepository } from '../../modules/preferences/repositories/cachedUserPreference.repository.js';
import {
  FrameworkFilterMode,
  Specialization,
  isApprovedSpecialization,
  getFrameworksForSpecializations,
  RegionPreference,
} from '../../modules/preferences/preference.taxonomy.js';
import { buildSpecializationKeyboard } from '../keyboards/specialization.keyboard.js';
import { buildFrameworkKeyboard, formatFrameworkPrompt } from '../keyboards/framework.keyboard.js';
import { getWelcomeMessage } from './start.handler.js';
import { renderSavedSettingsDashboard } from './settingsDashboard.formatter.js';
import type { SupportedLanguage } from '../session.js';
import logger from '../../shared/utils/logger.js';

export interface SpecializationHandlerDependencies {
  userRepository?: IUserRepository;
  preferenceRepository?: IUserPreferenceRepository;
}

const defaultUserRepository = new PrismaUserRepository();
const defaultPreferenceRepository: IUserPreferenceRepository = cachedUserPreferenceRepository;

export const SPECIALIZATION_MESSAGES = {
  maxReached: {
    ar: 'الحد الأقصى 3 تخصصات للـ Stack تبعك ⚠️',
    en: 'Max 3 specializations allowed ⚠️',
  },
  minRequired: {
    ar: 'اختار تخصص واحد ع الأقل عشان نكمل 📌',
    en: 'Pick at least 1 specialization to continue 📌',
  },
  stepConfirmed: {
    ar: 'تم تثبيت الـ Stack بنجاح ✅',
    en: 'Stack locked in ✅',
  },
} as const;

/**
 * Registers callback query handlers for interactive multi-selection of specializations.
 * Handles toggle state, 3-specialization maximum constraint, language toggle, and navigation to the next step.
 */
export function registerSpecializationHandler(
  bot: Bot<BotContext>,
  deps: SpecializationHandlerDependencies = {},
): void {
  const userRepo = deps.userRepository ?? defaultUserRepository;
  const prefRepo = deps.preferenceRepository ?? defaultPreferenceRepository;

  // 1. Specialization Toggle: spec_toggle:<SPECIALIZATION>
  bot.callbackQuery(/^spec_toggle:(.+)$/, async (ctx) => {
    const rawSpec = ctx.match[1];
    const lang: SupportedLanguage = ctx.session?.language || 'ar';

    if (!isApprovedSpecialization(rawSpec)) {
      await ctx.answerCallbackQuery({
        text: lang === 'ar' ? 'تخصص غير معروف' : 'Unknown specialization',
      });
      return;
    }

    const spec = rawSpec as Specialization;

    if (!ctx.session) {
      ctx.session = {
        step: 'specializations',
        language: 'ar',
        selectedSpecializations: [],
        preferences: {},
      };
    }

    const currentList: Specialization[] = ctx.session.selectedSpecializations || [];
    const isAlreadySelected = currentList.includes(spec);

    if (isAlreadySelected) {
      // Deselect
      ctx.session.selectedSpecializations = currentList.filter((s) => s !== spec);
      await ctx.answerCallbackQuery();
    } else {
      // Check maximum 3 selections constraint
      if (currentList.length >= 3) {
        await ctx.answerCallbackQuery({
          text: SPECIALIZATION_MESSAGES.maxReached[lang],
          show_alert: false,
        });
        return;
      }

      ctx.session.selectedSpecializations = [...currentList, spec];
      await ctx.answerCallbackQuery();
    }

    // Re-render keyboard with updated checkmarks
    const updatedKeyboard = buildSpecializationKeyboard(ctx.session.selectedSpecializations, lang, {
      showBackButton: ctx.session.specEditContext === 'settings',
    });
    try {
      await ctx.editMessageReplyMarkup({
        reply_markup: updatedKeyboard,
      });
    } catch (err: unknown) {
      // Catch potential telegram message not modified errors safely
      logger.info(`[SpecializationHandler] editMessageReplyMarkup: ${(err as Error).message}`);
    }
  });

  // 2. Language Toggle: toggle_language
  bot.callbackQuery('toggle_language', async (ctx) => {
    if (!ctx.session) {
      ctx.session = {
        step: 'specializations',
        language: 'ar',
        selectedSpecializations: [],
        preferences: {},
      };
    }

    const currentLang: SupportedLanguage = ctx.session.language || 'ar';
    const newLang: SupportedLanguage = currentLang === 'ar' ? 'en' : 'ar';
    ctx.session.language = newLang;

    await ctx.answerCallbackQuery();

    const selected = ctx.session.selectedSpecializations || [];
    const firstName = ctx.from?.first_name || null;
    const newText = getWelcomeMessage(newLang, firstName);
    const newKeyboard = buildSpecializationKeyboard(selected, newLang, {
      showBackButton: ctx.session.specEditContext === 'settings',
    });

    try {
      await ctx.editMessageText(newText, {
        parse_mode: 'Markdown',
        reply_markup: newKeyboard,
      });
    } catch (err: unknown) {
      logger.info(`[SpecializationHandler] toggle_language edit: ${(err as Error).message}`);
    }
  });

  // 3. Navigation / Submission: spec_submit
  bot.callbackQuery('spec_submit', async (ctx) => {
    if (!ctx.session) {
      ctx.session = {
        step: 'specializations',
        language: 'ar',
        selectedSpecializations: [],
        preferences: {},
      };
    }

    const lang: SupportedLanguage = ctx.session.language || 'ar';
    const selected = ctx.session.selectedSpecializations || [];

    // Enforce minimum 1 selection
    if (selected.length === 0) {
      await ctx.answerCallbackQuery({
        text: SPECIALIZATION_MESSAGES.minRequired[lang],
        show_alert: false,
      });
      return;
    }

    // If opened from /settings, save specializations directly & return to dashboard
    if (ctx.session.specEditContext === 'settings' && ctx.from?.id) {
      try {
        const user = await userRepo.findByTelegramId(ctx.from.id);
        if (user) {
          const existing = await prefRepo.findByUserId(user.id);
          const allowedFrameworkIds = new Set(
            getFrameworksForSpecializations(selected).map((f) => f.id),
          );
          const prunedFrameworks = (existing?.frameworks ?? []).filter((f) =>
            allowedFrameworkIds.has(f),
          );
          await prefRepo.savePreferences(user.id, {
            specializations: selected,
            regionPreference: existing?.regionPreference || RegionPreference.BOTH,
            ...(existing?.targetMarkets && existing.targetMarkets.length > 0
              ? { targetMarkets: existing.targetMarkets }
              : {}),
            ...(existing?.targetCountry !== undefined
              ? { targetCountry: existing.targetCountry }
              : {}),
            ...(existing?.frameworks !== undefined ? { frameworks: prunedFrameworks } : {}),
            ...(existing?.frameworkFilterMode
              ? { frameworkFilterMode: existing.frameworkFilterMode }
              : {}),
            experienceLevel: (existing?.experienceLevel ?? undefined) as never,
            workType: (existing?.workType ?? undefined) as never,
          });
        }
      } catch (err: unknown) {
        logger.error(
          `[SpecializationHandler] Failed saving settings specializations: ${(err as Error).message}`,
        );
      }

      await ctx.answerCallbackQuery({
        text: SPECIALIZATION_MESSAGES.stepConfirmed[lang],
      });
      await renderSavedSettingsDashboard(ctx, userRepo, prefRepo, 'SpecializationHandler');
      return;
    }

    // Progress to Step 2: Frameworks & Stack (Optional, TASK-68)
    const allowedFrameworkIds = new Set(getFrameworksForSpecializations(selected).map((f) => f.id));
    const prunedFrameworks = (ctx.session.selectedFrameworks ?? []).filter((f) =>
      allowedFrameworkIds.has(f),
    );
    const mode = ctx.session.selectedFrameworkMode ?? FrameworkFilterMode.BOOST;

    ctx.session.step = 'frameworks';
    ctx.session.fwEditContext = 'onboarding';
    ctx.session.fwPage = 1;
    ctx.session.selectedFrameworks = prunedFrameworks;
    ctx.session.selectedFrameworkMode = mode;

    await ctx.answerCallbackQuery({
      text: SPECIALIZATION_MESSAGES.stepConfirmed[lang],
    });

    const fwPrompt = formatFrameworkPrompt(selected, prunedFrameworks, mode, lang, 'onboarding');
    const fwKeyboard = buildFrameworkKeyboard({
      specializations: selected,
      selectedFrameworks: prunedFrameworks,
      mode,
      lang,
      page: 1,
      context: 'onboarding',
    });

    await ctx.reply(fwPrompt, {
      parse_mode: 'Markdown',
      reply_markup: fwKeyboard,
    });
  });
}

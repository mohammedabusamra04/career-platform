import { Bot } from 'grammy';
import type { BotContext } from '../context.js';
import type { IUserRepository } from '../../modules/users/repositories/user.repository.interface.js';
import type { IUserPreferenceRepository } from '../../modules/preferences/repositories/userPreference.repository.interface.js';
import { PrismaUserRepository } from '../../modules/users/repositories/prismaUser.repository.js';
import { cachedUserPreferenceRepository } from '../../modules/preferences/repositories/cachedUserPreference.repository.js';
import {
  FrameworkFilterMode,
  RegionPreference,
  Specialization,
  deriveMarketsFromRegionPreference,
} from '../../modules/preferences/preference.taxonomy.js';
import type { ExperienceLevel } from '../../shared/types/job.js';
import { buildSettingsKeyboard } from '../keyboards/settings.keyboard.js';
import { buildSpecializationKeyboard } from '../keyboards/specialization.keyboard.js';
import { buildRegionKeyboard } from '../keyboards/region.keyboard.js';
import { getRegionPromptMessage } from './region.handler.js';
import { getWelcomeMessage } from './start.handler.js';
import { registerFrameworkSettingsHandler } from './frameworkSettings.handler.js';
import {
  formatExperienceDisplay,
  buildExperienceSettingsKeyboard,
  formatSettingsDashboard,
  renderSavedSettingsDashboard,
} from './settingsDashboard.formatter.js';
import type { SupportedLanguage } from '../session.js';
import logger from '../../shared/utils/logger.js';

export { formatExperienceDisplay, buildExperienceSettingsKeyboard, formatSettingsDashboard };

export interface SettingsHandlerDependencies {
  userRepository?: IUserRepository;
  preferenceRepository?: IUserPreferenceRepository;
}

const defaultUserRepository = new PrismaUserRepository();
const defaultPreferenceRepository: IUserPreferenceRepository = cachedUserPreferenceRepository;

export function registerSettingsHandler(
  bot: Bot<BotContext>,
  deps: SettingsHandlerDependencies = {},
): void {
  const userRepo = deps.userRepository ?? defaultUserRepository;
  const prefRepo = deps.preferenceRepository ?? defaultPreferenceRepository;

  const handleSettings = async (ctx: BotContext) => {
    const telegramId = ctx.from?.id;
    const lang: SupportedLanguage = ctx.session?.language || 'ar';

    if (!telegramId) {
      return;
    }

    try {
      const user = await userRepo.findByTelegramId(telegramId);
      if (!user) {
        const notFoundMsg =
          lang === 'en'
            ? '⚠️ Stack config not found. Send /start to set up your DeployMe pipeline.'
            : '⚠️ لسا ما عملت إعداد لحسابك على DeployMe! ابعت /start عشان تضبط الـ Stack تبعك.';
        await ctx.reply(notFoundMsg);
        return;
      }

      const prefs = await prefRepo.findByUserId(user.id);
      const specs = prefs?.specializations || ctx.session?.selectedSpecializations || [];
      const region =
        prefs?.regionPreference || ctx.session?.selectedRegion || RegionPreference.BOTH;
      const targetMarkets =
        prefs?.targetMarkets && prefs.targetMarkets.length > 0
          ? prefs.targetMarkets
          : ctx.session?.selectedMarkets;
      const targetCountry = prefs?.targetCountry ?? ctx.session?.selectedCountry ?? null;
      const frameworks = prefs?.frameworks ?? ctx.session?.selectedFrameworks ?? [];
      const frameworkFilterMode =
        prefs?.frameworkFilterMode ??
        ctx.session?.selectedFrameworkMode ??
        FrameworkFilterMode.BOOST;
      const expLevel = prefs?.experienceLevel || null;

      // Update session state
      if (!ctx.session) {
        ctx.session = {
          step: 'confirmation',
          language: lang,
          selectedSpecializations: specs,
          selectedRegion: region,
          selectedMarkets: targetMarkets,
          selectedCountry: targetCountry,
          selectedFrameworks: frameworks,
          selectedFrameworkMode: frameworkFilterMode,
          preferences: {},
        };
      } else {
        ctx.session.selectedSpecializations = specs;
        ctx.session.selectedRegion = region;
        if (targetMarkets) ctx.session.selectedMarkets = targetMarkets;
        if (targetCountry !== undefined) ctx.session.selectedCountry = targetCountry;
        ctx.session.selectedFrameworks = frameworks;
        ctx.session.selectedFrameworkMode = frameworkFilterMode;
      }

      const message = formatSettingsDashboard(specs, region, user.status, lang, expLevel, {
        targetMarkets,
        targetCountry,
        frameworks,
        frameworkFilterMode,
      });
      const keyboard = buildSettingsKeyboard(lang);

      await ctx.reply(message, {
        parse_mode: 'Markdown',
        reply_markup: keyboard,
      });
    } catch (err: unknown) {
      logger.error(`[SettingsHandler] Error displaying settings: ${(err as Error).message}`);
    }
  };

  // Register command
  bot.command('settings', handleSettings);

  // Register Framework / Stack sub-flow
  registerFrameworkSettingsHandler(bot, {
    userRepository: userRepo,
    preferenceRepository: prefRepo,
  });

  // 1. Edit Specializations callback
  bot.callbackQuery('settings_edit_specs', async (ctx) => {
    if (!ctx.session) {
      ctx.session = {
        step: 'specializations',
        language: 'ar',
        selectedSpecializations: [],
        specEditContext: 'settings',
        preferences: {},
      };
    }

    ctx.session.step = 'specializations';
    ctx.session.specEditContext = 'settings';
    const lang = ctx.session.language || 'ar';
    const selected = ctx.session.selectedSpecializations || [];
    const firstName = ctx.from?.first_name || null;

    await ctx.answerCallbackQuery();

    const welcomeMsg = getWelcomeMessage(lang, firstName);
    const keyboard = buildSpecializationKeyboard(selected, lang, { showBackButton: true });

    try {
      await ctx.editMessageText(welcomeMsg, {
        parse_mode: 'Markdown',
        reply_markup: keyboard,
      });
    } catch (err: unknown) {
      logger.info(`[SettingsHandler] settings_edit_specs edit: ${(err as Error).message}`);
    }
  });

  // 2. Edit Region callback
  bot.callbackQuery('settings_edit_region', async (ctx) => {
    if (!ctx.session) {
      ctx.session = {
        step: 'region',
        language: 'ar',
        selectedSpecializations: [],
        selectedRegion: RegionPreference.BOTH,
        preferences: {},
      };
    }

    ctx.session.step = 'region';
    ctx.session.regionEditContext = 'settings';
    const lang = ctx.session.language || 'ar';
    const selectedRegion = ctx.session.selectedRegion || RegionPreference.BOTH;
    const selectedMarkets =
      ctx.session.selectedMarkets && ctx.session.selectedMarkets.length > 0
        ? ctx.session.selectedMarkets
        : deriveMarketsFromRegionPreference(selectedRegion);
    ctx.session.selectedMarkets = selectedMarkets;

    await ctx.answerCallbackQuery();

    const regionPrompt = getRegionPromptMessage(lang);
    const keyboard = buildRegionKeyboard(selectedMarkets, lang);

    try {
      await ctx.editMessageText(regionPrompt, {
        parse_mode: 'Markdown',
        reply_markup: keyboard,
      });
    } catch (err: unknown) {
      logger.info(`[SettingsHandler] settings_edit_region edit: ${(err as Error).message}`);
    }
  });

  // 3. Switch Language callback in Settings
  bot.callbackQuery('settings_toggle_lang', async (ctx) => {
    if (!ctx.session) {
      ctx.session = {
        step: 'confirmation',
        language: 'ar',
        selectedSpecializations: [],
        selectedRegion: RegionPreference.BOTH,
        preferences: {},
      };
    }

    const currentLang: SupportedLanguage = ctx.session.language || 'ar';
    const newLang: SupportedLanguage = currentLang === 'ar' ? 'en' : 'ar';
    ctx.session.language = newLang;

    await ctx.answerCallbackQuery();

    const telegramId = ctx.from?.id;
    let status = 'ACTIVE';

    if (telegramId) {
      try {
        const user = await userRepo.findByTelegramId(telegramId);
        if (user) {
          status = user.status;
        }
      } catch (err: unknown) {
        logger.info(`[SettingsHandler] user lookup: ${(err as Error).message}`);
      }
    }

    const specs = ctx.session.selectedSpecializations || [];
    const region = ctx.session.selectedRegion || RegionPreference.BOTH;
    const expLevel = ctx.session.preferences?.experienceLevel || null;

    const message = formatSettingsDashboard(specs, region, status, newLang, expLevel, {
      targetMarkets: ctx.session.selectedMarkets,
      targetCountry: ctx.session.selectedCountry,
      frameworks: ctx.session.selectedFrameworks,
      frameworkFilterMode: ctx.session.selectedFrameworkMode,
    });
    const keyboard = buildSettingsKeyboard(newLang);

    try {
      await ctx.editMessageText(message, {
        parse_mode: 'Markdown',
        reply_markup: keyboard,
      });
    } catch (err: unknown) {
      logger.info(`[SettingsHandler] settings_toggle_lang edit: ${(err as Error).message}`);
    }
  });

  // 4. Edit Experience Level callback
  bot.callbackQuery('settings_edit_experience', async (ctx) => {
    const lang: SupportedLanguage = ctx.session?.language || 'ar';
    const isAr = lang === 'ar';
    await ctx.answerCallbackQuery();

    const telegramId = ctx.from?.id;
    let currentExp: string | null = null;
    if (telegramId) {
      try {
        const user = await userRepo.findByTelegramId(telegramId);
        if (user) {
          const prefs = await prefRepo.findByUserId(user.id);
          currentExp = prefs?.experienceLevel ?? null;
        }
      } catch (err: unknown) {
        logger.info(`[SettingsHandler] user lookup for exp: ${(err as Error).message}`);
      }
    }

    const prompt = isAr
      ? '📊 *تحديد مستوى الخبرة*\n\nاختار مستواك المهني لتصفية واستلام الوظائف الأنسب لخبرتك:\n*(اضغط على مستواك ليتم اختياره بالصح الأخضر ✅)*'
      : '📊 *Set Experience Level*\n\nPick your seniority level to match relevant opportunities:\n*(Tap your level to select it with a green checkmark ✅)*';

    const keyboard = buildExperienceSettingsKeyboard(currentExp, lang);

    try {
      await ctx.editMessageText(prompt, {
        parse_mode: 'Markdown',
        reply_markup: keyboard,
      });
    } catch (err: unknown) {
      logger.info(`[SettingsHandler] settings_edit_experience edit: ${(err as Error).message}`);
    }
  });

  // 5. Save Experience Level callback
  bot.callbackQuery(/^settings_exp:(INTERN|JUNIOR|MID|SENIOR|ALL)$/, async (ctx) => {
    const rawLevel = ctx.match?.[1];
    const newLevel = rawLevel === 'ALL' ? null : rawLevel;
    const lang: SupportedLanguage = ctx.session?.language || 'ar';
    const isAr = lang === 'ar';

    const telegramId = ctx.from?.id;
    let userRecord = null;
    let prefs = null;

    if (telegramId) {
      try {
        userRecord = await userRepo.findByTelegramId(telegramId);
        if (userRecord) {
          prefs = await prefRepo.findByUserId(userRecord.id);
          await prefRepo.savePreferences(userRecord.id, {
            specializations: prefs?.specializations || [Specialization.BACKEND],
            regionPreference: prefs?.regionPreference || RegionPreference.BOTH,
            ...(prefs?.targetMarkets && prefs.targetMarkets.length > 0
              ? { targetMarkets: prefs.targetMarkets }
              : {}),
            ...(prefs?.targetCountry !== undefined ? { targetCountry: prefs.targetCountry } : {}),
            ...(prefs?.frameworks && prefs.frameworks.length > 0
              ? { frameworks: prefs.frameworks }
              : {}),
            ...(prefs?.frameworkFilterMode
              ? { frameworkFilterMode: prefs.frameworkFilterMode }
              : {}),
            experienceLevel: newLevel as never,
            workType: prefs?.workType as never,
          });
        }
      } catch (err: unknown) {
        logger.error(`[SettingsHandler] Failed saving experience level: ${(err as Error).message}`);
      }
    }

    if (ctx.session?.preferences) {
      ctx.session.preferences.experienceLevel = (newLevel as ExperienceLevel) ?? undefined;
    }

    await ctx.answerCallbackQuery({
      text: isAr ? '✅ تم تحديث مستوى الخبرة بنجاح!' : '✅ Experience level updated!',
    });

    const specs = prefs?.specializations || ctx.session?.selectedSpecializations || [];
    const region = prefs?.regionPreference || ctx.session?.selectedRegion || RegionPreference.BOTH;
    const status = userRecord?.status || 'ACTIVE';

    const message = formatSettingsDashboard(specs, region, status, lang, newLevel, {
      targetMarkets: prefs?.targetMarkets ?? ctx.session?.selectedMarkets,
      targetCountry: prefs?.targetCountry ?? ctx.session?.selectedCountry,
      frameworks: prefs?.frameworks ?? ctx.session?.selectedFrameworks,
      frameworkFilterMode: prefs?.frameworkFilterMode ?? ctx.session?.selectedFrameworkMode,
    });
    const keyboard = buildSettingsKeyboard(lang);

    try {
      await ctx.editMessageText(message, {
        parse_mode: 'Markdown',
        reply_markup: keyboard,
      });
    } catch (err: unknown) {
      logger.info(`[SettingsHandler] return to dashboard: ${(err as Error).message}`);
    }
  });

  // 6. Back to Settings Dashboard callback
  bot.callbackQuery('settings_back', async (ctx) => {
    await ctx.answerCallbackQuery();
    await renderSavedSettingsDashboard(ctx, userRepo, prefRepo, 'SettingsHandler');
  });
}

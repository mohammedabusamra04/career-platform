import type { Bot } from 'grammy';
import type { BotContext } from '../context.js';
import type { IUserRepository } from '../../modules/users/repositories/user.repository.interface.js';
import { PrismaUserRepository } from '../../modules/users/repositories/prismaUser.repository.js';
import type { IUserPreferenceRepository } from '../../modules/preferences/repositories/userPreference.repository.interface.js';
import { cachedUserPreferenceRepository } from '../../modules/preferences/repositories/cachedUserPreference.repository.js';
import {
  FrameworkFilterMode,
  MarketScope,
  RegionPreference,
  Specialization,
  deriveMarketsFromRegionPreference,
  deriveRegionPreferenceFromMarkets,
} from '../../modules/preferences/preference.taxonomy.js';
import { buildRegionKeyboard } from '../keyboards/region.keyboard.js';
import { buildCountryKeyboard } from '../keyboards/country.keyboard.js';
import { buildFrameworkKeyboard, formatFrameworkPrompt } from '../keyboards/framework.keyboard.js';
import { getRegionPromptMessage, getCountryPromptMessage } from './onboardingPrompts.js';
import { finalizeMarketSelectionStep, registerCountryHandler } from './country.handler.js';
import { renderSavedSettingsDashboard } from './settingsDashboard.formatter.js';
import logger from '../../shared/utils/logger.js';

export { getRegionPromptMessage };

export interface RegionHandlerDependencies {
  userRepository?: IUserRepository;
  preferenceRepository?: IUserPreferenceRepository;
}

const defaultUserRepository = new PrismaUserRepository();
const defaultPreferenceRepository: IUserPreferenceRepository = cachedUserPreferenceRepository;

export function registerRegionHandler(
  bot: Bot<BotContext>,
  deps?: RegionHandlerDependencies,
): void {
  const userRepo = deps?.userRepository ?? defaultUserRepository;
  const preferenceRepo = deps?.preferenceRepository ?? defaultPreferenceRepository;

  registerCountryHandler(bot, { userRepository: userRepo, preferenceRepository: preferenceRepo });

  // 1a. Multi-Select Market Toggle: market_toggle:<ARAB_REMOTE|GLOBAL_REMOTE|LOCAL>
  bot.callbackQuery(/^market_toggle:(ARAB_REMOTE|GLOBAL_REMOTE|LOCAL)$/, async (ctx) => {
    const market = ctx.match[1] as MarketScope;
    const lang = ctx.session?.language || 'ar';

    if (!ctx.session) {
      ctx.session = {
        step: 'region',
        language: 'ar',
        selectedSpecializations: [],
        selectedMarkets: [MarketScope.ARAB_REMOTE, MarketScope.GLOBAL_REMOTE],
        selectedRegion: RegionPreference.BOTH,
        preferences: {},
      };
    }

    const current = ctx.session.selectedMarkets ?? [
      MarketScope.ARAB_REMOTE,
      MarketScope.GLOBAL_REMOTE,
    ];
    const next = current.includes(market)
      ? current.filter((m) => m !== market)
      : [...current, market];

    ctx.session.selectedMarkets = next;
    ctx.session.selectedRegion = deriveRegionPreferenceFromMarkets(
      next,
      ctx.session.selectedCountry,
    );
    await ctx.answerCallbackQuery();

    const keyboard = buildRegionKeyboard(next, lang);
    try {
      await ctx.editMessageReplyMarkup({ reply_markup: keyboard });
    } catch (err: unknown) {
      logger.info(`[RegionHandler] market_toggle edit: ${(err as Error).message}`);
    }
  });

  // 1b. Backward-compatible single-choice region selector: region_select:<REGION>
  bot.callbackQuery(/^region_select:(ARAB|INTERNATIONAL|BOTH)$/, async (ctx) => {
    const rawRegion = ctx.match[1] as RegionPreference;

    if (!ctx.session) {
      ctx.session = {
        step: 'region',
        language: 'ar',
        selectedSpecializations: [],
        selectedRegion: RegionPreference.BOTH,
        preferences: {},
      };
    }

    const mappedMarkets = deriveMarketsFromRegionPreference(rawRegion);
    ctx.session.selectedRegion = rawRegion;
    ctx.session.selectedMarkets = mappedMarkets;
    const lang = ctx.session.language || 'ar';

    await ctx.answerCallbackQuery();

    const keyboard = buildRegionKeyboard(mappedMarkets, lang);
    try {
      await ctx.editMessageReplyMarkup({
        reply_markup: keyboard,
      });
    } catch (err: unknown) {
      logger.info(`[RegionHandler] editMessageReplyMarkup: ${(err as Error).message}`);
    }
  });

  // 2. Back Navigation: region_back (Return to /settings dashboard or Step 2: Frameworks)
  bot.callbackQuery('region_back', async (ctx) => {
    if (ctx.session?.regionEditContext === 'settings') {
      await ctx.answerCallbackQuery();
      await renderSavedSettingsDashboard(ctx, userRepo, preferenceRepo, 'RegionHandler');
      return;
    }

    if (!ctx.session) {
      ctx.session = {
        step: 'frameworks',
        language: 'ar',
        selectedSpecializations: [],
        selectedFrameworks: [],
        selectedFrameworkMode: FrameworkFilterMode.BOOST,
        fwEditContext: 'onboarding',
        preferences: {},
      };
    }

    ctx.session.step = 'frameworks';
    ctx.session.fwEditContext = 'onboarding';
    const lang = ctx.session.language || 'ar';
    const selectedSpecs = ctx.session.selectedSpecializations || [];
    const selectedFrameworks = ctx.session.selectedFrameworks || [];
    const mode = ctx.session.selectedFrameworkMode ?? FrameworkFilterMode.BOOST;

    await ctx.answerCallbackQuery();

    const fwPrompt = formatFrameworkPrompt(
      selectedSpecs,
      selectedFrameworks,
      mode,
      lang,
      'onboarding',
    );
    const keyboard = buildFrameworkKeyboard({
      specializations: selectedSpecs,
      selectedFrameworks,
      mode,
      lang,
      page: ctx.session.fwPage ?? 1,
      context: 'onboarding',
    });

    try {
      await ctx.editMessageText(fwPrompt, {
        parse_mode: 'Markdown',
        reply_markup: keyboard,
      });
    } catch (err: unknown) {
      logger.info(`[RegionHandler] region_back edit: ${(err as Error).message}`);
    }
  });

  // 3. Confirm Markets: region_submit
  bot.callbackQuery('region_submit', async (ctx) => {
    if (!ctx.session) {
      ctx.session = {
        step: 'region',
        language: 'ar',
        selectedSpecializations: [],
        selectedMarkets: [MarketScope.ARAB_REMOTE, MarketScope.GLOBAL_REMOTE],
        selectedRegion: RegionPreference.BOTH,
        preferences: {},
      };
    }

    if (ctx.session.selectedMarkets === undefined) {
      ctx.session.selectedMarkets = deriveMarketsFromRegionPreference(
        ctx.session.selectedRegion || RegionPreference.BOTH,
      );
    }

    const lang = ctx.session.language || 'ar';
    if (ctx.session.selectedMarkets.length === 0) {
      await ctx.answerCallbackQuery({
        text:
          lang === 'en'
            ? 'Pick at least 1 market scope to continue 📌'
            : 'اختار نطاق سوق واحد على الأقل عشان نكمل 📌',
        show_alert: false,
      });
      return;
    }

    // If session lost specializations (e.g. after deployment restart), restore from DB or fallback safely
    if (
      (!ctx.session.selectedSpecializations || ctx.session.selectedSpecializations.length === 0) &&
      ctx.from?.id
    ) {
      try {
        const user = await userRepo.findByTelegramId(ctx.from.id);
        const pref = user ? await preferenceRepo.findByUserId(user.id) : null;
        if (pref?.specializations && pref.specializations.length > 0) {
          ctx.session.selectedSpecializations = pref.specializations as Specialization[];
        }
      } catch (err: unknown) {
        logger.info(`[RegionHandler] preference fallback lookup: ${(err as Error).message}`);
      }
    }

    await ctx.answerCallbackQuery();

    if (ctx.session.selectedMarkets.includes(MarketScope.LOCAL)) {
      ctx.session.step = 'country';
      const countryPrompt = getCountryPromptMessage(lang);
      const countryKeyboard = buildCountryKeyboard(ctx.session.selectedCountry, lang, 1);

      if (typeof ctx.editMessageText === 'function') {
        try {
          await ctx.editMessageText(countryPrompt, {
            parse_mode: 'Markdown',
            reply_markup: countryKeyboard,
          });
          return;
        } catch (err: unknown) {
          logger.info(`[RegionHandler] country prompt edit fallback: ${(err as Error).message}`);
        }
      }

      await ctx.reply(countryPrompt, {
        parse_mode: 'Markdown',
        reply_markup: countryKeyboard,
      });
      return;
    }

    await finalizeMarketSelectionStep(ctx, {
      userRepository: userRepo,
      preferenceRepository: preferenceRepo,
    });
  });
}

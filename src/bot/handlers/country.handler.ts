import type { Bot } from 'grammy';
import type { BotContext } from '../context.js';
import type { IUserRepository } from '../../modules/users/repositories/user.repository.interface.js';
import type { IUserPreferenceRepository } from '../../modules/preferences/repositories/userPreference.repository.interface.js';
import {
  MarketScope,
  RegionPreference,
  Specialization,
  deriveRegionPreferenceFromMarkets,
  formatTargetCountryLabel,
  normalizeTargetCountry,
} from '../../modules/preferences/preference.taxonomy.js';
import { buildRegionKeyboard } from '../keyboards/region.keyboard.js';
import { buildCountryKeyboard } from '../keyboards/country.keyboard.js';
import { buildExperienceKeyboard } from '../keyboards/experience.keyboard.js';
import { buildSettingsKeyboard } from '../keyboards/settings.keyboard.js';
import { formatSettingsDashboard } from './settingsDashboard.formatter.js';
import { getRegionPromptMessage, getExperienceStepPromptMessage } from './onboardingPrompts.js';
import type { SupportedLanguage } from '../session.js';
import logger from '../../shared/utils/logger.js';

export interface CountryHandlerDependencies {
  userRepository: IUserRepository;
  preferenceRepository: IUserPreferenceRepository;
}

export async function finalizeMarketSelectionStep(
  ctx: BotContext,
  deps: CountryHandlerDependencies,
): Promise<void> {
  const lang: SupportedLanguage = ctx.session?.language || 'ar';
  const markets = ctx.session?.selectedMarkets || [
    MarketScope.ARAB_REMOTE,
    MarketScope.GLOBAL_REMOTE,
  ];
  const country = markets.includes(MarketScope.LOCAL)
    ? (ctx.session?.selectedCountry ?? null)
    : null;
  const derivedRegion = deriveRegionPreferenceFromMarkets(markets, country);

  if (ctx.session) {
    ctx.session.selectedRegion = derivedRegion;
    ctx.session.selectedCountry = country;
  }

  if (ctx.session?.regionEditContext === 'settings' && ctx.from?.id) {
    try {
      const user = await deps.userRepository.findByTelegramId(ctx.from.id);
      if (user) {
        const existing = await deps.preferenceRepository.findByUserId(user.id);
        const specs = existing?.specializations ||
          ctx.session.selectedSpecializations || [Specialization.BACKEND];
        await deps.preferenceRepository.savePreferences(user.id, {
          specializations: specs,
          regionPreference: derivedRegion,
          targetMarkets: markets,
          targetCountry: country,
          ...(existing?.frameworks && existing.frameworks.length > 0
            ? { frameworks: existing.frameworks }
            : {}),
          ...(existing?.frameworkFilterMode
            ? { frameworkFilterMode: existing.frameworkFilterMode }
            : {}),
          experienceLevel: (existing?.experienceLevel ?? undefined) as never,
          workType: (existing?.workType ?? undefined) as never,
        });

        ctx.session.regionEditContext = undefined;
        ctx.session.step = 'confirmation';
        const dashboard = formatSettingsDashboard(
          specs,
          derivedRegion,
          user.status,
          lang,
          existing?.experienceLevel ?? null,
          {
            targetMarkets: markets,
            targetCountry: country,
            frameworks: existing?.frameworks,
            frameworkFilterMode: existing?.frameworkFilterMode,
          },
        );
        const keyboard = buildSettingsKeyboard(lang);

        if (typeof ctx.editMessageText === 'function') {
          try {
            await ctx.editMessageText(dashboard, {
              parse_mode: 'Markdown',
              reply_markup: keyboard,
            });
            return;
          } catch (err: unknown) {
            logger.info(`[CountryHandler] settings edit fallback: ${(err as Error).message}`);
          }
        }
        await ctx.reply(dashboard, { parse_mode: 'Markdown', reply_markup: keyboard });
        return;
      }
    } catch (err: unknown) {
      logger.error(`[CountryHandler] Failed saving settings markets: ${(err as Error).message}`);
    }
  }

  if (ctx.session) {
    ctx.session.step = 'experience-level';
    if (!ctx.session.selectedExperience) {
      ctx.session.selectedExperience = 'ALL';
    }
  }

  const experiencePrompt = getExperienceStepPromptMessage(lang);
  const experienceKeyboard = buildExperienceKeyboard(
    ctx.session?.selectedExperience || 'ALL',
    lang,
  );

  if (typeof ctx.editMessageText === 'function') {
    try {
      await ctx.editMessageText(experiencePrompt, {
        parse_mode: 'Markdown',
        reply_markup: experienceKeyboard,
      });
      return;
    } catch (err: unknown) {
      logger.info(`[CountryHandler] experience edit fallback: ${(err as Error).message}`);
    }
  }

  await ctx.reply(experiencePrompt, {
    parse_mode: 'Markdown',
    reply_markup: experienceKeyboard,
  });
}

export function registerCountryHandler(
  bot: Bot<BotContext>,
  deps: CountryHandlerDependencies,
): void {
  bot.callbackQuery(/^country_page:([1-9][0-9]*)$/, async (ctx) => {
    const page = Number.parseInt(ctx.match[1], 10);
    const lang: SupportedLanguage = ctx.session?.language || 'ar';
    await ctx.answerCallbackQuery();

    const keyboard = buildCountryKeyboard(ctx.session?.selectedCountry, lang, page);
    try {
      await ctx.editMessageReplyMarkup({ reply_markup: keyboard });
    } catch (err: unknown) {
      logger.info(`[CountryHandler] country_page edit: ${(err as Error).message}`);
    }
  });

  bot.callbackQuery('country_back', async (ctx) => {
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

    ctx.session.step = 'region';
    const lang: SupportedLanguage = ctx.session.language || 'ar';
    await ctx.answerCallbackQuery();

    const markets = ctx.session.selectedMarkets || [
      MarketScope.ARAB_REMOTE,
      MarketScope.GLOBAL_REMOTE,
    ];
    const prompt = getRegionPromptMessage(lang);
    const keyboard = buildRegionKeyboard(markets, lang);

    try {
      await ctx.editMessageText(prompt, { parse_mode: 'Markdown', reply_markup: keyboard });
    } catch (err: unknown) {
      logger.info(`[CountryHandler] country_back edit: ${(err as Error).message}`);
    }
  });

  bot.callbackQuery(/^country_select:([A-Z]{2})$/, async (ctx) => {
    const code = ctx.match[1].toUpperCase();
    const lang: SupportedLanguage = ctx.session?.language || 'ar';

    if (!ctx.session) {
      ctx.session = {
        step: 'country',
        language: lang,
        selectedMarkets: [MarketScope.LOCAL],
        preferences: {},
      };
    }

    ctx.session.selectedCountry = code;
    await ctx.answerCallbackQuery({
      text: `${formatTargetCountryLabel(code, lang)} ✅`,
    });

    await finalizeMarketSelectionStep(ctx, deps);
  });

  if (typeof bot.on === 'function') {
    bot.on('message:text', async (ctx, next) => {
      if (ctx.session?.step !== 'country') {
        if (typeof next === 'function') {
          await next();
        }
        return;
      }

      const lang: SupportedLanguage = ctx.session.language || 'ar';
      const rawText = ctx.message?.text?.trim() || '';
      if (rawText.startsWith('/')) {
        if (typeof next === 'function') {
          await next();
        }
        return;
      }

      const code = normalizeTargetCountry(rawText);
      if (!code) {
        await ctx.reply(
          lang === 'en'
            ? '⚠️ Country not recognized. Pick from the buttons or type a valid country name / 2-letter code (e.g. EG, SA, DE, US).'
            : '⚠️ لم أتعرف على اسم الدولة. اختر من الأزرار أو اكتب اسم دولة واضح أو رمزها مثل EG أو SA أو DE.',
        );
        return;
      }

      ctx.session.selectedCountry = code;
      await finalizeMarketSelectionStep(ctx, deps);
    });
  }
}

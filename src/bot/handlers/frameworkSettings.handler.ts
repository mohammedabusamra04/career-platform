import type { Bot } from 'grammy';
import type { BotContext } from '../context.js';
import type { IUserRepository } from '../../modules/users/repositories/user.repository.interface.js';
import type { IUserPreferenceRepository } from '../../modules/preferences/repositories/userPreference.repository.interface.js';
import {
  FrameworkFilterMode,
  RegionPreference,
  Specialization,
  deriveMarketsFromRegionPreference,
  getFrameworksForSpecializations,
  isApprovedFramework,
  normalizeFrameworkList,
} from '../../modules/preferences/preference.taxonomy.js';
import { buildFrameworkKeyboard, formatFrameworkPrompt } from '../keyboards/framework.keyboard.js';
import { buildRegionKeyboard } from '../keyboards/region.keyboard.js';
import { buildSpecializationKeyboard } from '../keyboards/specialization.keyboard.js';
import { getRegionPromptMessage } from './onboardingPrompts.js';
import { getWelcomeMessage } from './start.handler.js';
import { renderSavedSettingsDashboard } from './settingsDashboard.formatter.js';
import type { PreferenceSession, SupportedLanguage } from '../session.js';
import logger from '../../shared/utils/logger.js';

export interface FrameworkSettingsDependencies {
  userRepository: IUserRepository;
  preferenceRepository: IUserPreferenceRepository;
}

export { formatFrameworkPrompt };

function ensureFrameworkSession(ctx: BotContext): PreferenceSession {
  if (!ctx.session) {
    ctx.session = {
      step: 'frameworks',
      language: 'ar',
      selectedSpecializations: [Specialization.BACKEND],
      selectedFrameworks: [],
      selectedFrameworkMode: FrameworkFilterMode.BOOST,
      fwPage: 1,
      preferences: {},
    };
  }
  return ctx.session;
}

async function editFrameworkScreen(
  ctx: BotContext,
  session: PreferenceSession,
  tag: string,
): Promise<void> {
  const specs = session.selectedSpecializations || [];
  const frameworks = session.selectedFrameworks || [];
  const mode = session.selectedFrameworkMode ?? FrameworkFilterMode.BOOST;
  const lang = session.language || 'ar';
  const context = session.fwEditContext ?? 'settings';
  const prompt = formatFrameworkPrompt(specs, frameworks, mode, lang, context);
  const keyboard = buildFrameworkKeyboard({
    specializations: specs,
    selectedFrameworks: frameworks,
    mode,
    lang,
    page: session.fwPage ?? 1,
    context,
  });

  try {
    await ctx.editMessageText(prompt, { parse_mode: 'Markdown', reply_markup: keyboard });
  } catch (err: unknown) {
    logger.info(`[FrameworkSettings] ${tag}: ${(err as Error).message}`);
  }
}

async function editFrameworkMarkup(
  ctx: BotContext,
  session: PreferenceSession,
  tag: string,
): Promise<void> {
  const keyboard = buildFrameworkKeyboard({
    specializations: session.selectedSpecializations || [],
    selectedFrameworks: session.selectedFrameworks || [],
    mode: session.selectedFrameworkMode ?? FrameworkFilterMode.BOOST,
    lang: session.language || 'ar',
    page: session.fwPage ?? 1,
    context: session.fwEditContext ?? 'settings',
  });

  try {
    await ctx.editMessageReplyMarkup({ reply_markup: keyboard });
  } catch (err: unknown) {
    logger.info(`[FrameworkSettings] ${tag}: ${(err as Error).message}`);
  }
}

export function registerFrameworkSettingsHandler(
  bot: Bot<BotContext>,
  deps: FrameworkSettingsDependencies,
): void {
  const { userRepository: userRepo, preferenceRepository: prefRepo } = deps;

  bot.callbackQuery('settings_edit_fw', async (ctx) => {
    await ctx.answerCallbackQuery();
    const session = ensureFrameworkSession(ctx);

    let specs = session.selectedSpecializations || [];
    let frameworks = session.selectedFrameworks || [];
    let mode: FrameworkFilterMode = session.selectedFrameworkMode ?? FrameworkFilterMode.BOOST;

    if (ctx.from?.id) {
      try {
        const user = await userRepo.findByTelegramId(ctx.from.id);
        const prefs = user ? await prefRepo.findByUserId(user.id) : null;
        if (prefs) {
          specs = prefs.specializations;
          frameworks = normalizeFrameworkList(prefs.frameworks ?? []);
          mode = prefs.frameworkFilterMode ?? FrameworkFilterMode.BOOST;
        }
      } catch (err: unknown) {
        logger.info(`[FrameworkSettings] lookup failed: ${(err as Error).message}`);
      }
    }

    session.step = 'frameworks';
    session.fwEditContext = 'settings';
    session.selectedSpecializations = specs;
    session.selectedFrameworks = [...frameworks];
    session.selectedFrameworkMode = mode;
    session.fwPage = 1;

    await editFrameworkScreen(ctx, session, 'settings_edit_fw edit');
  });

  bot.callbackQuery(/^fw:t:([A-Z0-9_]+)$/, async (ctx) => {
    const fwId = ctx.match[1];
    if (!isApprovedFramework(fwId)) {
      await ctx.answerCallbackQuery();
      return;
    }

    const session = ensureFrameworkSession(ctx);
    const current = session.selectedFrameworks ?? [];
    session.selectedFrameworks = current.includes(fwId)
      ? current.filter((f) => f !== fwId)
      : [...current, fwId];

    await ctx.answerCallbackQuery();
    await editFrameworkMarkup(ctx, session, 'fw:t edit');
  });

  bot.callbackQuery(/^fw:m:(BOOST|STRICT)$/, async (ctx) => {
    const session = ensureFrameworkSession(ctx);
    session.selectedFrameworkMode = ctx.match[1] as FrameworkFilterMode;
    await ctx.answerCallbackQuery();
    await editFrameworkScreen(ctx, session, 'fw:m edit');
  });

  bot.callbackQuery(/^fw:p:([1-9][0-9]*)$/, async (ctx) => {
    const session = ensureFrameworkSession(ctx);
    session.fwPage = Number.parseInt(ctx.match[1], 10);
    await ctx.answerCallbackQuery();
    await editFrameworkMarkup(ctx, session, 'fw:p edit');
  });

  bot.callbackQuery('fw:back', async (ctx) => {
    const session = ensureFrameworkSession(ctx);
    session.step = 'specializations';
    session.specEditContext = 'onboarding';
    const lang: SupportedLanguage = session.language || 'ar';
    const selectedSpecs = session.selectedSpecializations || [];
    const firstName = ctx.from?.first_name || null;

    await ctx.answerCallbackQuery();

    const welcomeMsg = getWelcomeMessage(lang, firstName);
    const keyboard = buildSpecializationKeyboard(selectedSpecs, lang);

    try {
      await ctx.editMessageText(welcomeMsg, { parse_mode: 'Markdown', reply_markup: keyboard });
    } catch (err: unknown) {
      logger.info(`[FrameworkSettings] fw:back edit: ${(err as Error).message}`);
    }
  });

  bot.callbackQuery('fw:next', async (ctx) => {
    const session = ensureFrameworkSession(ctx);
    session.step = 'region';
    session.regionEditContext = 'onboarding';
    if (!session.selectedRegion) {
      session.selectedRegion = RegionPreference.BOTH;
    }
    if (!session.selectedMarkets || session.selectedMarkets.length === 0) {
      session.selectedMarkets = deriveMarketsFromRegionPreference(session.selectedRegion);
    }

    const lang: SupportedLanguage = session.language || 'ar';
    await ctx.answerCallbackQuery();

    const regionPrompt = getRegionPromptMessage(lang);
    const regionKeyboard = buildRegionKeyboard(session.selectedMarkets, lang);

    if (typeof ctx.editMessageText === 'function') {
      try {
        await ctx.editMessageText(regionPrompt, {
          parse_mode: 'Markdown',
          reply_markup: regionKeyboard,
        });
        return;
      } catch (err: unknown) {
        logger.info(`[FrameworkSettings] fw:next edit fallback: ${(err as Error).message}`);
      }
    }

    if (typeof ctx.reply === 'function') {
      await ctx.reply(regionPrompt, { parse_mode: 'Markdown', reply_markup: regionKeyboard });
    }
  });

  bot.callbackQuery('fw:clear', async (ctx) => {
    const session = ensureFrameworkSession(ctx);
    session.selectedFrameworks = [];
    const lang: SupportedLanguage = session.language || 'ar';
    await ctx.answerCallbackQuery({
      text: lang === 'en' ? 'Cleared framework filters' : 'تم مسح الفريموركس المختارة',
    });
    await editFrameworkScreen(ctx, session, 'fw:clear edit');
  });

  bot.callbackQuery('fw:save', async (ctx) => {
    const session = ensureFrameworkSession(ctx);
    const lang: SupportedLanguage = session.language || 'ar';
    const telegramId = ctx.from?.id;

    if (telegramId) {
      try {
        const user = await userRepo.findByTelegramId(telegramId);
        if (user) {
          const prefs = await prefRepo.findByUserId(user.id);
          const specs = prefs?.specializations ||
            session.selectedSpecializations || [Specialization.BACKEND];
          const allowedIds = new Set(getFrameworksForSpecializations(specs).map((f) => f.id));
          const frameworksToSave = normalizeFrameworkList(session.selectedFrameworks ?? []).filter(
            (f) => allowedIds.has(f),
          );
          const modeToSave = session.selectedFrameworkMode ?? FrameworkFilterMode.BOOST;

          await prefRepo.savePreferences(user.id, {
            specializations: specs,
            regionPreference: prefs?.regionPreference || RegionPreference.BOTH,
            ...(prefs?.targetMarkets && prefs.targetMarkets.length > 0
              ? { targetMarkets: prefs.targetMarkets }
              : {}),
            ...(prefs?.targetCountry !== undefined ? { targetCountry: prefs.targetCountry } : {}),
            frameworks: frameworksToSave,
            frameworkFilterMode: modeToSave,
            experienceLevel: (prefs?.experienceLevel ?? undefined) as never,
            workType: (prefs?.workType ?? undefined) as never,
          });
        }
      } catch (err: unknown) {
        logger.error(`[FrameworkSettings] Failed saving frameworks: ${(err as Error).message}`);
      }
    }

    await ctx.answerCallbackQuery({
      text: lang === 'en' ? '✅ Frameworks saved!' : '✅ تم حفظ الفريموركس بنجاح!',
    });

    await renderSavedSettingsDashboard(ctx, userRepo, prefRepo, 'FrameworkSettings');
  });
}

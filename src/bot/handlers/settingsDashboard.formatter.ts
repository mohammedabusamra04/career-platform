import { InlineKeyboard } from 'grammy';
import {
  FrameworkFilterMode,
  RegionPreference,
  Specialization,
  formatFrameworksSummary,
  formatMarketScopeSummary,
  type MarketScope,
} from '../../modules/preferences/preference.taxonomy.js';
import { SPECIALIZATION_OPTIONS } from '../keyboards/specialization.keyboard.js';
import { EXPERIENCE_OPTIONS } from '../keyboards/experience.keyboard.js';
import { buildSettingsKeyboard } from '../keyboards/settings.keyboard.js';
import { escapeTelegramMarkdown } from '../../modules/notifications/telegram/digestCard.formatter.js';
import type { IUserRepository } from '../../modules/users/repositories/user.repository.interface.js';
import type { User } from '../../modules/users/user.types.js';
import type {
  IUserPreferenceRepository,
  UserPreferenceEntity,
} from '../../modules/preferences/repositories/userPreference.repository.interface.js';
import type { BotContext } from '../context.js';
import type { SupportedLanguage } from '../session.js';
import logger from '../../shared/utils/logger.js';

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

export function formatExperienceDisplay(
  level?: string | null,
  lang: SupportedLanguage = 'ar',
): string {
  const norm = level?.toUpperCase() || 'ALL';
  if (lang === 'en') {
    switch (norm) {
      case 'INTERN':
        return '🎓 Intern / Student';
      case 'JUNIOR':
        return 'Junior / Entry-Level';
      case 'MID':
        return 'Mid-Level';
      case 'SENIOR':
        return 'Senior / Lead';
      default:
        return 'Open to All Levels';
    }
  }
  switch (norm) {
    case 'INTERN':
      return '🎓 متدرب / تدريب (Intern)';
    case 'JUNIOR':
      return 'مستوى مبتدئ (Junior)';
    case 'MID':
      return 'مستوى متوسط (Mid-Level)';
    case 'SENIOR':
      return 'مستوى متقدم (Senior)';
    default:
      return 'مفتوح لكل المستويات';
  }
}

export function buildExperienceSettingsKeyboard(
  currentLevel?: string | null,
  lang: SupportedLanguage = 'ar',
): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  const isAr = lang === 'ar';
  const norm = currentLevel?.toUpperCase() || 'ALL';

  for (const opt of EXPERIENCE_OPTIONS) {
    const isSelected = norm === opt.id;
    const text = `${isSelected ? '✅ ' : ''}${isAr ? opt.labelAr : opt.labelEn}`;
    keyboard.text(text, `settings_exp:${opt.id}`).row();
  }

  const backLabel = isAr ? '⬅️ رجوع للإعدادات' : '⬅️ Back to Settings';
  keyboard.text(backLabel, 'settings_back');

  return keyboard;
}

export function formatSettingsDashboard(
  specializations: Specialization[],
  region: RegionPreference,
  status: string,
  lang: SupportedLanguage = 'ar',
  experienceLevel?: string | null,
  options?: {
    targetMarkets?: MarketScope[];
    targetCountry?: string | null;
    frameworks?: string[];
    frameworkFilterMode?: FrameworkFilterMode | string | null;
  },
): string {
  const specsList =
    specializations.length > 0
      ? specializations
          .map((s) => {
            const opt = SPECIALIZATION_OPTIONS.find((o) => o.key === s);
            return opt ? escapeTelegramMarkdown(opt.label) : escapeTelegramMarkdown(String(s));
          })
          .join(', ')
      : 'None';
  const rawMarketText =
    options?.targetMarkets && options.targetMarkets.length > 0
      ? formatMarketScopeSummary(options.targetMarkets, options.targetCountry, lang)
      : REGION_LABELS[region]
        ? REGION_LABELS[region][lang]
        : REGION_LABELS[RegionPreference.BOTH][lang];
  const regionLabel = escapeTelegramMarkdown(rawMarketText);
  const expLabel = escapeTelegramMarkdown(formatExperienceDisplay(experienceLevel, lang));
  const fwLabel = escapeTelegramMarkdown(
    formatFrameworksSummary(
      options?.frameworks ?? [],
      options?.frameworkFilterMode ?? FrameworkFilterMode.BOOST,
      lang,
    ),
  );

  const statusLabel =
    status === 'PAUSED'
      ? lang === 'en'
        ? '⏸️ Paused'
        : '⏸️ متوقف مؤقتاً'
      : lang === 'en'
        ? '✅ Live'
        : '✅ شغال (Live)';

  if (lang === 'en') {
    return (
      `⚙️ *DeployMe Pipeline Settings*\n\n` +
      `📡 *Pipeline Status:* ${statusLabel}\n` +
      `🎯 *Active Stack:*\n• ${specsList}\n\n` +
      `🧩 *Frameworks & Stack:*\n• ${fwLabel}\n\n` +
      `📊 *Experience Level:*\n• ${expLabel}\n\n` +
      `📍 *Market Scope:*\n• ${regionLabel}\n\n` +
      `💡 Pick what you'd like to update below:`
    );
  }

  return (
    `⚙️ *إعدادات الـ Pipeline في DeployMe*\n\n` +
    `📡 *حالة الرادار:* ${statusLabel}\n` +
    `🎯 *الـ Stack المفعّل:*\n• ${specsList}\n\n` +
    `🧩 *الفريمورك والتقنيات:*\n• ${fwLabel}\n\n` +
    `📊 *مستوى الخبرة:*\n• ${expLabel}\n\n` +
    `📍 *نطاق السوق:*\n• ${regionLabel}\n\n` +
    `💡 اختار شو حابب تعدّل من الأزرار تحت:`
  );
}

/**
 * Reloads saved preferences from repositories (discarding unsaved session edits)
 * and edits or replies with the main /settings dashboard safely.
 */
export async function renderSavedSettingsDashboard(
  ctx: BotContext,
  userRepo: IUserRepository,
  prefRepo: IUserPreferenceRepository,
  logTag: string = 'SettingsDashboard',
): Promise<void> {
  const lang: SupportedLanguage = ctx.session?.language || 'ar';
  const telegramId = ctx.from?.id;
  let userRecord: User | null = null;
  let prefs: UserPreferenceEntity | null = null;

  if (telegramId) {
    try {
      userRecord = await userRepo.findByTelegramId(telegramId);
      if (userRecord) {
        prefs = await prefRepo.findByUserId(userRecord.id);
      }
    } catch (err: unknown) {
      logger.info(`[${logTag}] user lookup for dashboard: ${(err as Error).message}`);
    }
  }

  if (ctx.session) {
    ctx.session.step = 'confirmation';
    ctx.session.specEditContext = undefined;
    ctx.session.regionEditContext = undefined;
    if (prefs) {
      ctx.session.selectedSpecializations = prefs.specializations;
      ctx.session.selectedRegion = prefs.regionPreference;
      ctx.session.selectedMarkets = prefs.targetMarkets;
      ctx.session.selectedCountry = prefs.targetCountry ?? null;
      ctx.session.selectedFrameworks = prefs.frameworks ?? [];
      ctx.session.selectedFrameworkMode = prefs.frameworkFilterMode ?? FrameworkFilterMode.BOOST;
    }
  }

  const specs = prefs?.specializations || ctx.session?.selectedSpecializations || [];
  const region = prefs?.regionPreference || ctx.session?.selectedRegion || RegionPreference.BOTH;
  const status = userRecord?.status || 'ACTIVE';
  const expLevel = prefs?.experienceLevel ?? ctx.session?.preferences?.experienceLevel ?? null;
  const targetMarkets =
    prefs?.targetMarkets && prefs.targetMarkets.length > 0
      ? prefs.targetMarkets
      : ctx.session?.selectedMarkets;
  const targetCountry = prefs?.targetCountry ?? ctx.session?.selectedCountry ?? null;
  const frameworks = prefs?.frameworks ?? ctx.session?.selectedFrameworks ?? [];
  const frameworkFilterMode =
    prefs?.frameworkFilterMode ?? ctx.session?.selectedFrameworkMode ?? FrameworkFilterMode.BOOST;

  const message = formatSettingsDashboard(specs, region, status, lang, expLevel, {
    targetMarkets,
    targetCountry,
    frameworks,
    frameworkFilterMode,
  });
  const keyboard = buildSettingsKeyboard(lang);

  if (typeof ctx.editMessageText === 'function') {
    try {
      await ctx.editMessageText(message, {
        parse_mode: 'Markdown',
        reply_markup: keyboard,
      });
      return;
    } catch (err: unknown) {
      logger.info(`[${logTag}] dashboard edit: ${(err as Error).message}`);
      return;
    }
  }

  if (typeof ctx.reply === 'function') {
    await ctx.reply(message, {
      parse_mode: 'Markdown',
      reply_markup: keyboard,
    });
  }
}

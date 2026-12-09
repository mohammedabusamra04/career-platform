import { InlineKeyboard } from 'grammy';
import {
  RegionPreference,
  Specialization,
  formatMarketScopeSummary,
  type MarketScope,
} from '../../modules/preferences/preference.taxonomy.js';
import { SPECIALIZATION_OPTIONS } from '../keyboards/specialization.keyboard.js';
import { escapeTelegramMarkdown } from '../../modules/notifications/telegram/digestCard.formatter.js';
import type { SupportedLanguage } from '../session.js';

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

  const options = [
    { id: 'JUNIOR', labelAr: 'Junior (مبتدئ)', labelEn: 'Junior / Entry-Level' },
    { id: 'MID', labelAr: 'Mid-Level (متوسط)', labelEn: 'Mid-Level' },
    { id: 'SENIOR', labelAr: 'Senior (متقدم / خبير)', labelEn: 'Senior / Lead' },
    { id: 'ALL', labelAr: 'الكل (مفتوح للجميع)', labelEn: 'Open to All Levels' },
  ];

  for (const opt of options) {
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
  marketOptions?: { targetMarkets?: MarketScope[]; targetCountry?: string | null },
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
    marketOptions?.targetMarkets && marketOptions.targetMarkets.length > 0
      ? formatMarketScopeSummary(marketOptions.targetMarkets, marketOptions.targetCountry, lang)
      : REGION_LABELS[region]
        ? REGION_LABELS[region][lang]
        : REGION_LABELS[RegionPreference.BOTH][lang];
  const regionLabel = escapeTelegramMarkdown(rawMarketText);
  const expLabel = escapeTelegramMarkdown(formatExperienceDisplay(experienceLevel, lang));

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
      `📊 *Experience Level:*\n• ${expLabel}\n\n` +
      `📍 *Market Scope:*\n• ${regionLabel}\n\n` +
      `💡 Pick what you'd like to update below:`
    );
  }

  return (
    `⚙️ *إعدادات الـ Pipeline في DeployMe*\n\n` +
    `📡 *حالة الرادار:* ${statusLabel}\n` +
    `🎯 *الـ Stack المفعّل:*\n• ${specsList}\n\n` +
    `📊 *مستوى الخبرة:*\n• ${expLabel}\n\n` +
    `📍 *نطاق السوق:*\n• ${regionLabel}\n\n` +
    `💡 اختار شو حابب تعدّل من الأزرار تحت:`
  );
}

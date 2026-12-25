import { InlineKeyboard } from 'grammy';
import {
  FrameworkFilterMode,
  Specialization,
  formatFrameworksSummary,
  getFrameworksForSpecializations,
} from '../../modules/preferences/preference.taxonomy.js';
import type { SupportedLanguage } from '../session.js';

export const FRAMEWORKS_PER_PAGE = 8;

export function formatFrameworkPrompt(
  specializations: readonly Specialization[],
  selectedFrameworks: readonly string[],
  mode: FrameworkFilterMode | string,
  lang: SupportedLanguage = 'ar',
): string {
  const summary = formatFrameworksSummary(selectedFrameworks, mode, lang);
  const specCount = specializations.length;

  if (lang === 'en') {
    return (
      `🧩 *Frameworks & Tech Stack (${specCount} specialization${specCount === 1 ? '' : 's'})*\n\n` +
      `Selected: ${summary}\n\n` +
      `• *⚡ Boost*: Prioritizes matching frameworks without hiding other roles in your specialization.\n` +
      `• *🔒 Strict*: Shows ONLY jobs matching your selected frameworks.\n\n` +
      `Tap frameworks below, pick a mode, then tap *Save*:`
    );
  }

  return (
    `🧩 *اختيار الفريمورك والتقنيات (${specCount} تخصص)*\n\n` +
    `المحدد حالياً: ${summary}\n\n` +
    `• *⚡ Boost*: يعطي أولوية وأعلى ترتيب للفرص المطابقة بدون إخفاء باقي وظائف تخصصك.\n` +
    `• *🔒 Strict*: يعرض فقط الوظائف المطابقة للفريموركس المختارة.\n\n` +
    `اختار تقنياتك وحدد الوضع ثم اضغط *حفظ*:`
  );
}

export interface BuildFrameworkKeyboardParams {
  specializations: readonly Specialization[];
  selectedFrameworks?: readonly string[];
  mode?: FrameworkFilterMode | string | null;
  lang?: SupportedLanguage;
  page?: number;
}

/**
 * Builds the inline keyboard for selecting frameworks/stacks scoped to the user's
 * selected specializations, toggling BOOST/STRICT mode, and returning to /settings.
 * All callback_data values remain strictly <= 25 bytes (well under Telegram's 64-byte cap).
 */
export function buildFrameworkKeyboard(params: BuildFrameworkKeyboardParams): InlineKeyboard {
  const {
    specializations,
    selectedFrameworks = [],
    mode = FrameworkFilterMode.BOOST,
    lang = 'ar',
    page = 1,
  } = params;

  const keyboard = new InlineKeyboard();
  const isAr = lang === 'ar';
  const selectedSet = new Set(selectedFrameworks.map((f) => f.trim().toUpperCase()));
  const options = getFrameworksForSpecializations(specializations);

  const usePagination = options.length > 10;
  const totalPages = usePagination
    ? Math.max(1, Math.ceil(options.length / FRAMEWORKS_PER_PAGE))
    : 1;
  const safePage = Math.min(Math.max(1, page), totalPages);
  const visible = usePagination
    ? options.slice((safePage - 1) * FRAMEWORKS_PER_PAGE, safePage * FRAMEWORKS_PER_PAGE)
    : options;

  for (let i = 0; i < visible.length; i += 2) {
    const left = visible[i];
    const right = visible[i + 1];

    const leftSelected = selectedSet.has(left.id);
    const leftText = `${leftSelected ? '✅' : '▫️'} ${left.labelEn}`;
    keyboard.text(leftText, `fw:t:${left.id}`);

    if (right) {
      const rightSelected = selectedSet.has(right.id);
      const rightText = `${rightSelected ? '✅' : '▫️'} ${right.labelEn}`;
      keyboard.text(rightText, `fw:t:${right.id}`);
    }

    keyboard.row();
  }

  if (totalPages > 1) {
    if (safePage > 1) {
      keyboard.text(isAr ? '◀️ السابق' : '◀️ Prev', `fw:p:${safePage - 1}`);
    }
    if (safePage < totalPages) {
      keyboard.text(isAr ? 'المزيد ▶️' : 'More ▶️', `fw:p:${safePage + 1}`);
    }
    keyboard.row();
  }

  const normMode = (mode || FrameworkFilterMode.BOOST).toUpperCase();
  const boostLabel = `${normMode === FrameworkFilterMode.BOOST ? '✅ ' : ''}⚡ Boost`;
  const strictLabel = `${normMode === FrameworkFilterMode.STRICT ? '✅ ' : ''}🔒 Strict`;
  keyboard.text(boostLabel, 'fw:m:BOOST').text(strictLabel, 'fw:m:STRICT').row();

  const clearLabel = isAr ? '🗑️ مسح الكل' : '🗑️ Clear';
  const saveLabel = isAr ? '💾 حفظ' : '💾 Save';
  keyboard.text(clearLabel, 'fw:clear').text(saveLabel, 'fw:save').row();

  const backLabel = isAr ? '↩️ رجوع' : '↩️ Back';
  keyboard.text(backLabel, 'settings_back');

  return keyboard;
}


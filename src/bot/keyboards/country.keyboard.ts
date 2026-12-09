import { InlineKeyboard } from 'grammy';
import { TARGET_COUNTRY_OPTIONS } from '../../modules/preferences/preference.taxonomy.js';
import type { SupportedLanguage } from '../session.js';

export const COUNTRIES_PER_PAGE = 10;

/**
 * Builds paginated inline keyboard for choosing targetCountry (Arab + international)
 * when MarketScope.LOCAL is selected.
 */
export function buildCountryKeyboard(
  selectedCountry?: string | null,
  lang: SupportedLanguage = 'ar',
  page: number = 1,
): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  const totalPages = Math.max(1, Math.ceil(TARGET_COUNTRY_OPTIONS.length / COUNTRIES_PER_PAGE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * COUNTRIES_PER_PAGE;
  const pageItems = TARGET_COUNTRY_OPTIONS.slice(start, start + COUNTRIES_PER_PAGE);
  const normSelected = selectedCountry?.trim().toUpperCase() || null;

  for (let i = 0; i < pageItems.length; i += 2) {
    const pair = pageItems.slice(i, i + 2);
    for (const country of pair) {
      const isSelected = normSelected === country.code;
      const name = lang === 'en' ? country.labelEn : country.labelAr;
      const prefix = isSelected ? '✅ ' : '';
      keyboard.text(`${prefix}${country.flag} ${name}`, `country_select:${country.code}`);
    }
    keyboard.row();
  }

  if (totalPages > 1) {
    if (safePage > 1) {
      keyboard.text(lang === 'ar' ? '◀️ السابق' : '◀️ Prev', `country_page:${safePage - 1}`);
    }
    if (safePage < totalPages) {
      keyboard.text(lang === 'ar' ? 'المزيد ▶️' : 'More ▶️', `country_page:${safePage + 1}`);
    }
    keyboard.row();
  }

  const backLabel = lang === 'ar' ? 'رجوع للنطاق ↩️' : 'Back to Markets ↩️';
  keyboard.text(backLabel, 'country_back');

  return keyboard;
}

import { InlineKeyboard } from 'grammy';
import type { SupportedLanguage } from '../session.js';
import type { JobSortOrder, ExplorerJobItem } from '../../modules/jobs/jobExplorer.service.js';

export interface JobExplorerKeyboardOptions {
  currentPage: number;
  totalPages: number;
  sort?: JobSortOrder;
  language?: SupportedLanguage;
  jobs?: ExplorerJobItem[];
}

/**
 * Builds the interactive inline keyboard for the `/jobs` database explorer:
 * 1. Feedback buttons row(s) for each job on the active page (👍 / 👎).
 * 2. Sorting toggle button (Best Match vs Latest).
 * 3. Keyset navigation buttons (Prev, Page indicator, Next).
 */
export function buildJobExplorerKeyboard(options: JobExplorerKeyboardOptions): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  const {
    currentPage,
    totalPages,
    sort = 'BEST_MATCH',
    language = 'ar',
    jobs: _jobs = [],
  } = options;
  const isArabic = language === 'ar';

  // 2. Sorting Toggle button — names both current order and tap action using site wording
  const nextSort: JobSortOrder = sort === 'BEST_MATCH' ? 'LATEST' : 'BEST_MATCH';
  const sortToggleLabel =
    sort === 'BEST_MATCH'
      ? isArabic
        ? '🎯 الحالي: الأنسب لمهاراتك | التبديل إلى: الأحدث نزولاً'
        : '🎯 Current: Best match | Tap for Latest first'
      : isArabic
        ? '⏱️ الحالي: الأحدث نزولاً | التبديل إلى: الأنسب لمهاراتك'
        : '⏱️ Current: Latest first | Tap for Best match';

  keyboard.text(sortToggleLabel, `jobs:sort:${nextSort}`).row();

  // 3. Pagination controls if more than 1 page exists
  if (totalPages > 1) {
    const safeCurrent = Math.max(1, Math.min(currentPage, totalPages));
    const prevText = isArabic ? '◀️ السابق' : '◀️ Prev';
    const nextText = isArabic ? 'التالي ▶️' : 'Next ▶️';
    const indicatorText = `📄 ${safeCurrent}/${totalPages}`;

    if (safeCurrent > 1) {
      keyboard.text(prevText, `jobs:page:${sort}:${safeCurrent - 1}`);
    }

    keyboard.text(indicatorText, 'jobs:noop');

    if (safeCurrent < totalPages) {
      keyboard.text(nextText, `jobs:page:${sort}:${safeCurrent + 1}`);
    }
  }

  return keyboard;
}

/**
 * Builds an empty-state keyboard prompting the candidate to adjust settings or broaden market scope.
 */
export function buildJobExplorerEmptyKeyboard(language: SupportedLanguage = 'ar'): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  const isArabic = language === 'ar';

  const editSpecsLabel = isArabic ? 'تعديل المهارات والتخصص 🛠️' : 'Edit Skills & Stack 🛠️';
  const expandRegionLabel = isArabic ? 'توسيع نطاق السوق 🌍' : 'Expand Target Region 🌍';

  keyboard.text(editSpecsLabel, 'settings_edit_specs').row();
  keyboard.text(expandRegionLabel, 'settings_edit_region');

  return keyboard;
}

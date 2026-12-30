import { describe, it, expect } from 'vitest';
import {
  buildJobExplorerKeyboard,
  buildJobExplorerEmptyKeyboard,
} from '../../src/bot/keyboards/jobExplorer.keyboard.js';
import { UI_COPY } from '../../web/src/i18n/copy.js';

describe('TASK-75.2: Job Explorer Keyboard Sort Button & Plain Arabic Copy', () => {
  it('names both current order and tap action in Arabic using the same sort wording as the site', () => {
    const latestKeyboard = buildJobExplorerKeyboard({
      currentPage: 1,
      totalPages: 3,
      sort: 'LATEST',
      language: 'ar',
    });
    const latestBtn = latestKeyboard.inline_keyboard
      .flat()
      .find((b) => 'callback_data' in b && b.callback_data === 'jobs:sort:BEST_MATCH');

    expect(latestBtn).toBeDefined();
    expect(latestBtn!.text).toContain(UI_COPY.ar.sortLatest);
    expect(latestBtn!.text).toContain(UI_COPY.ar.sortBestMatch);
    expect(latestBtn!.text).not.toContain('Stack');
    expect(latestBtn!.text).not.toBe(UI_COPY.ar.sortBestMatch);

    const bestKeyboard = buildJobExplorerKeyboard({
      currentPage: 1,
      totalPages: 3,
      sort: 'BEST_MATCH',
      language: 'ar',
    });
    const bestBtn = bestKeyboard.inline_keyboard
      .flat()
      .find((b) => 'callback_data' in b && b.callback_data === 'jobs:sort:LATEST');

    expect(bestBtn).toBeDefined();
    expect(bestBtn!.text).toContain(UI_COPY.ar.sortBestMatch);
    expect(bestBtn!.text).toContain(UI_COPY.ar.sortLatest);
    expect(bestBtn!.text).not.toContain('Stack');
  });

  it('names both current order and tap action in English using the same sort wording as the site', () => {
    const latestKeyboard = buildJobExplorerKeyboard({
      currentPage: 1,
      totalPages: 2,
      sort: 'LATEST',
      language: 'en',
    });
    const latestBtn = latestKeyboard.inline_keyboard
      .flat()
      .find((b) => 'callback_data' in b && b.callback_data === 'jobs:sort:BEST_MATCH');

    expect(latestBtn).toBeDefined();
    expect(latestBtn!.text).toContain(UI_COPY.en.sortLatest);
    expect(latestBtn!.text).toContain(UI_COPY.en.sortBestMatch);

    const bestKeyboard = buildJobExplorerKeyboard({
      currentPage: 1,
      totalPages: 2,
      sort: 'BEST_MATCH',
      language: 'en',
    });
    const bestBtn = bestKeyboard.inline_keyboard
      .flat()
      .find((b) => 'callback_data' in b && b.callback_data === 'jobs:sort:LATEST');

    expect(bestBtn).toBeDefined();
    expect(bestBtn!.text).toContain(UI_COPY.en.sortBestMatch);
    expect(bestBtn!.text).toContain(UI_COPY.en.sortLatest);
  });

  it('removes "Stack" jargon from the Arabic empty-state keyboard CTA', () => {
    const emptyKeyboard = buildJobExplorerEmptyKeyboard('ar');
    const labels = emptyKeyboard.inline_keyboard.flat().map((b) => b.text);
    for (const label of labels) {
      expect(label).not.toContain('Stack');
    }
  });
});

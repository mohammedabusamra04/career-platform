import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import {
  ONBOARDING_STEP_SEQUENCE,
  resolveOnboardingStepNumber,
  getRegionPromptMessage,
  getExperienceStepPromptMessage,
} from '../../src/bot/handlers/onboardingPrompts.js';
import { buildJobExplorerKeyboard } from '../../src/bot/keyboards/jobExplorer.keyboard.js';
import { formatJobsExplorerMessage } from '../../src/modules/jobs/explorer/jobExplorer.formatter.js';
import { formatDigestPageMessage } from '../../src/modules/notifications/telegram/digestCard.formatter.js';
import { UI_COPY } from '../../web/src/i18n/copy.js';
import { FiltersBar } from '../../web/src/components/FiltersBar.js';
import { DEFAULT_FILTERS } from '../../web/src/utils/urlSync.js';

describe('TASK-75.2: Bot Onboarding Step Numbering, Plain Arabic Copy & Active Market Display', () => {
  it('derives onboarding step numbers dynamically from step sequence when moving forward, skipping, or going back', () => {
    expect(ONBOARDING_STEP_SEQUENCE).toEqual([
      'language',
      'specializations',
      'region',
      'experience',
      'summary',
    ]);

    // Default full flow
    expect(resolveOnboardingStepNumber('region')).toBe(3);
    expect(resolveOnboardingStepNumber('experience')).toBe(4);
    expect(getRegionPromptMessage('en')).toContain('Step 3:');
    expect(getRegionPromptMessage('ar')).toContain('الخطوة 3:');
    expect(getExperienceStepPromptMessage('en')).toContain('Step 4:');
    expect(getExperienceStepPromptMessage('ar')).toContain('الخطوة 4:');

    // Skipping specializations forward keeps numbering dense: region becomes 2, experience becomes 3
    const skippedSpecs = ['language', 'region', 'experience', 'summary'] as const;
    expect(getRegionPromptMessage('en', skippedSpecs)).toContain('Step 2:');
    expect(getRegionPromptMessage('ar', skippedSpecs)).toContain('الخطوة 2:');
    expect(getExperienceStepPromptMessage('en', skippedSpecs)).toContain('Step 3:');
    expect(getExperienceStepPromptMessage('ar', skippedSpecs)).toContain('الخطوة 3:');

    // Walking backward to region keeps Step 2 (not stale Step 3)
    expect(getRegionPromptMessage('en', skippedSpecs)).toContain('Step 2:');
  });

  it('keeps Arabic copy free of "Stack", "Pipeline", and "Ping" jargon in updated bot UX blocks', () => {
    const arKeyboard = buildJobExplorerKeyboard({
      currentPage: 1,
      totalPages: 2,
      sort: 'BEST_MATCH',
      language: 'ar',
    });
    const keyboardTexts = arKeyboard.inline_keyboard.flat().map((b) => b.text);
    const explorerText = formatJobsExplorerMessage(
      {
        hasMatches: true,
        totalMatches: 1,
        currentPage: 1,
        totalPages: 1,
        pageSize: 5,
        sort: 'BEST_MATCH',
        jobs: [
          {
            id: 'j1',
            title: 'Backend Engineer',
            company: 'Acme',
            url: 'https://example.com/1',
            score: 85,
          },
        ],
        executionTimeMs: 5,
      },
      { language: 'ar', templateIndex: 0 },
    );
    const emptyDigestAr = formatDigestPageMessage([], { language: 'ar' });

    const blocks = [
      ...keyboardTexts,
      getRegionPromptMessage('ar'),
      getExperienceStepPromptMessage('ar'),
      explorerText,
      emptyDigestAr,
      UI_COPY.ar.sortLatest,
      UI_COPY.ar.sortBestMatch,
      UI_COPY.ar.activeMarketDefault,
    ];

    for (const text of blocks) {
      expect(text).not.toMatch(/\bStack\b/i);
      expect(text).not.toMatch(/\bPipeline\b/i);
      expect(text).not.toMatch(/\bPing\b/i);
    }
  });

  it('displays the active market state in the web FiltersBar in both Arabic and English', () => {
    const defaultArHtml = renderToStaticMarkup(
      React.createElement(FiltersBar, {
        filters: DEFAULT_FILTERS,
        chips: [],
        lang: 'ar',
        onUpdate: () => {},
        onReset: () => {},
      }),
    );
    expect(defaultArHtml).toContain(UI_COPY.ar.activeMarketDefault);

    const defaultEnHtml = renderToStaticMarkup(
      React.createElement(FiltersBar, {
        filters: DEFAULT_FILTERS,
        chips: [],
        lang: 'en',
        onUpdate: () => {},
        onReset: () => {},
      }),
    );
    expect(defaultEnHtml).toContain(UI_COPY.en.activeMarketDefault);

    const localPsHtml = renderToStaticMarkup(
      React.createElement(FiltersBar, {
        filters: { ...DEFAULT_FILTERS, market: 'LOCAL', country: 'PS' },
        chips: [],
        lang: 'en',
        onUpdate: () => {},
        onReset: () => {},
      }),
    );
    expect(localPsHtml).toContain('Palestine');
  });
});

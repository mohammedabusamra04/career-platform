import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Header } from '../../../web/src/components/Header.js';

describe('TASK-81: Header language toggle accessible name (WCAG 2.5.3)', () => {
  it('includes visible label text inside the language button accessible name in both languages', () => {
    for (const [lang, expectedVisible] of [
      ['ar', 'EN'],
      ['en', 'عربي'],
    ] as const) {
      const html = renderToStaticMarkup(
        React.createElement(Header, {
          currentPath: '/',
          onNavigate: () => {},
          lang,
          onToggleLang: () => {},
          theme: 'dark',
          onToggleTheme: () => {},
        }),
      );

      const btnMatch = /<button[^>]*class="pill-icon-btn"[^>]*>([\s\S]*?)<\/button>/i.exec(html);
      expect(btnMatch, `missing language toggle button for lang=${lang}`).toBeTruthy();

      const openTag = btnMatch![0];
      const parser = new DOMParser();
      const parsed = parser.parseFromString(btnMatch![1], 'text/html');
      const innerText = (parsed.body.textContent ?? '').trim();
      expect(innerText).toBe(expectedVisible);

      const ariaLabelMatch = /aria-label="([^"]*)"/i.exec(openTag);
      if (ariaLabelMatch) {
        expect(ariaLabelMatch[1]).toContain(innerText);
      }
    }
  });
});

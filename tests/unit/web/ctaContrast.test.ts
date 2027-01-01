import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const themeCssPath = path.join(repoRoot, 'web', 'src', 'styles', 'theme.css');

function parseCssVariables(block: string): Map<string, string> {
  const vars = new Map<string, string>();
  const regex = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(block)) !== null) {
    vars.set(match[1].trim(), match[2].trim());
  }
  return vars;
}

function extractBlock(css: string, selectorRegex: RegExp): string {
  const match = selectorRegex.exec(css);
  if (!match) {
    throw new Error(`Selector not found: ${selectorRegex}`);
  }
  const startIdx = css.indexOf('{', match.index);
  let depth = 0;
  for (let i = startIdx; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return css.slice(startIdx + 1, i);
      }
    }
  }
  throw new Error(`Unclosed CSS block for: ${selectorRegex}`);
}

function resolveColorValue(rawValue: string, vars: Map<string, string>): string {
  const varMatch = /^var\(\s*(--[a-z0-9-]+)\s*\)$/i.exec(rawValue.trim());
  if (varMatch) {
    const resolved = vars.get(varMatch[1]);
    if (!resolved) {
      throw new Error(`Unresolved CSS variable: ${varMatch[1]}`);
    }
    return resolveColorValue(resolved, vars);
  }
  return rawValue.trim();
}

function parseHexRgb(hex: string): [number, number, number] {
  const normalized = hex.replace('#', '').trim();
  const full =
    normalized.length === 3
      ? normalized
          .split('')
          .map((c) => c + c)
          .join('')
      : normalized;
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    throw new Error(`Unsupported color format (expected hex): ${hex}`);
  }
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('TASK-81: .bot-cta-btn WCAG AA color contrast', () => {
  it('meets at least 4.5:1 contrast ratio in both light and dark themes', () => {
    const css = fs.readFileSync(themeCssPath, 'utf8');
    const rootVars = parseCssVariables(extractBlock(css, /:root\s*\{/));
    const darkVars = new Map(rootVars);
    for (const [k, v] of parseCssVariables(extractBlock(css, /\[data-theme='dark'\]\s*\{/))) {
      darkVars.set(k, v);
    }

    const ctaBlock = extractBlock(css, /\.bot-cta-btn\s*\{/);
    const bgMatch = /(?:^|;|\s)background(?:-color)?\s*:\s*([^;]+);/i.exec(ctaBlock);
    const colorMatch = /(?:^|;|\s)color\s*:\s*([^;]+);/i.exec(ctaBlock);

    expect(bgMatch).toBeTruthy();
    expect(colorMatch).toBeTruthy();

    for (const [themeName, vars] of [
      ['light', rootVars],
      ['dark', darkVars],
    ] as const) {
      const bgHex = resolveColorValue(bgMatch![1], vars);
      const fgHex = resolveColorValue(colorMatch![1], vars);
      const ratio = contrastRatio(bgHex, fgHex);
      expect(
        ratio,
        `${themeName} theme .bot-cta-btn contrast (${fgHex} on ${bgHex})`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});

import { describe, it, expect } from 'vitest';
import {
  cleanJobSkills,
  formatDateSourceLabel,
  formatJobDateLabel,
  formatRelativeDate,
  isolateLatinRuns,
  resolveResultsScrollTargetY,
} from '../../../web/src/utils/jobDisplay.js';

describe('Web job display helpers (relative time & skill tag cleaning)', () => {
  it('formats natural Arabic relative time without abbreviated س / ي', () => {
    const now = Date.UTC(2026, 11, 27, 12, 0, 0);
    const isoHoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();

    expect(formatRelativeDate(isoHoursAgo(1), 'ar', now)).toBe('منذ ساعة');
    expect(formatRelativeDate(isoHoursAgo(2), 'ar', now)).toBe('منذ ساعتين');
    expect(formatRelativeDate(isoHoursAgo(3), 'ar', now)).toBe('منذ 3 ساعات');
    expect(formatRelativeDate(isoHoursAgo(12), 'ar', now)).toBe('منذ 12 ساعة');
    expect(formatRelativeDate(isoHoursAgo(24), 'ar', now)).toBe('منذ يوم');
    expect(formatRelativeDate(isoHoursAgo(48), 'ar', now)).toBe('منذ يومين');
    expect(formatRelativeDate(isoHoursAgo(72), 'ar', now)).toBe('منذ 3 أيام');
    expect(formatRelativeDate(isoHoursAgo(3), 'en', now)).toBe('3h ago');
    expect(formatRelativeDate(isoHoursAgo(48), 'en', now)).toBe('2d ago');
  });

  it('filters noisy placeholder tags, exact job title matches, and case-insensitive duplicates', () => {
    const cleaned = cleanJobSkills(
      ['All', 'Senior Backend Engineer', 'Node.js', 'node.js', 'PostgreSQL', 'N/A', '', 'Docker'],
      'Senior Backend Engineer',
    );
    expect(cleaned).toEqual(['Node.js', 'PostgreSQL', 'Docker']);
  });

  it('formats posted vs added provenance labels for PUBLISHED and SCRAPED in AR and EN', () => {
    const now = Date.UTC(2026, 11, 27, 12, 0, 0);
    const twoHoursAgo = new Date(now - 2 * 3_600_000).toISOString();

    expect(formatDateSourceLabel('PUBLISHED', 'en').toLowerCase()).toBe('posted');
    expect(formatDateSourceLabel('SCRAPED', 'en').toLowerCase()).toBe('added');
    expect(formatDateSourceLabel('PUBLISHED', 'ar')).toBe('نُشرت');
    expect(formatDateSourceLabel('SCRAPED', 'ar')).toBe('أُضيفت');

    expect(formatJobDateLabel(twoHoursAgo, 'PUBLISHED', 'en', now)).toBe('Posted 2h ago');
    expect(formatJobDateLabel(twoHoursAgo, 'SCRAPED', 'en', now)).toBe('Added 2h ago');
    expect(formatJobDateLabel(twoHoursAgo, 'PUBLISHED', 'ar', now)).toBe('نُشرت منذ ساعتين');
    expect(formatJobDateLabel(twoHoursAgo, 'SCRAPED', 'ar', now)).toBe('أُضيفت منذ ساعتين');
  });

  it('isolates Latin technical terms in Arabic RTL strings while leaving English untouched', () => {
    const isolated = isolateLatinRuns('مطور .NET و Flutter / Node.js أول', 'ar');
    expect(isolated).toBe('مطور \u2066.NET\u2069 و \u2066Flutter / Node.js\u2069 أول');
    expect(isolateLatinRuns('.NET / C#', 'ar')).toBe('\u2066.NET / C#\u2069');
    expect(isolateLatinRuns('مهندس برمجيات', 'ar')).toBe('مهندس برمجيات');
    expect(isolateLatinRuns('.NET & C#', 'en')).toBe('.NET & C#');
    expect(isolateLatinRuns(isolated, 'ar')).toBe(isolated);
  });

  it('jumps instantly to results header on page change only when header is not in view', () => {
    expect(resolveResultsScrollTargetY(120, 160, 0, 813, 76)).toBeNull();
    expect(resolveResultsScrollTargetY(-340, -300, 900, 813, 76)).toBe(484);
    expect(resolveResultsScrollTargetY(900, 940, 100, 813, 76)).toBe(924);
  });
});

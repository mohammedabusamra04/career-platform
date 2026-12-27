import { describe, it, expect } from 'vitest';
import { cleanJobSkills, formatRelativeDate } from '../../../web/src/utils/jobDisplay.js';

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
});

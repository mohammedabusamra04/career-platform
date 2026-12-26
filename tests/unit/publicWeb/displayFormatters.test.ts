import { describe, it, expect } from 'vitest';
import { formatScopeLabel, formatSourceLabel } from '../../../web/src/i18n/copy.js';

describe('Web display formatters for Source and Scope', () => {
  it('formats technical source keys into clean localized labels', () => {
    expect(formatSourceLabel('google_boolean', 'ar')).toBe('محرك البحث (ATS)');
    expect(formatSourceLabel('google_boolean', 'en')).toBe('Direct ATS Search');
    expect(formatSourceLabel('we_work_remotely', 'en')).toBe('We Work Remotely');
    expect(formatSourceLabel('custom_job_board', 'en')).toBe('Custom Job Board');
  });

  it('converts UNKNOWN with Remote hint to Remote and hides truly UNKNOWN scopes', () => {
    expect(formatScopeLabel('UNKNOWN', 'Remote', null, 'ar')).toBe('عن بُعد (Remote)');
    expect(formatScopeLabel('UNKNOWN', 'Remote', null, 'en')).toBe('Remote');
    expect(formatScopeLabel('UNKNOWN', 'Cairo', null, 'en')).toBeNull();
    expect(formatScopeLabel('WORLDWIDE', null, null, 'ar')).toBe('عن بُعد (عالمي)');
    expect(formatScopeLabel('COUNTRY', 'Egypt', 'EG', 'en')).toBe('Local (Egypt)');
  });
});


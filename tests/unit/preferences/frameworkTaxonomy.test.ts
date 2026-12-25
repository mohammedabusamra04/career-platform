import { describe, it, expect } from 'vitest';
import {
  FrameworkFilterMode,
  RegionPreference,
  Specialization,
} from '../../../src/shared/types/domain.types.js';
import {
  APPROVED_SPECIALIZATIONS,
  validateUserPreferences,
  safeValidateUserPreferences,
  PreferenceValidationError,
  computePreferenceHash,
  buildPreferenceVectorString,
} from '../../../src/modules/preferences/index.js';
import {
  FRAMEWORK_TAXONOMY,
  ALL_FRAMEWORK_OPTIONS,
  APPROVED_FRAMEWORK_IDS,
  isApprovedFramework,
  getFrameworksForSpecializations,
  normalizeFrameworkAlias,
  normalizeFrameworkList,
  formatFrameworkLabel,
  formatFrameworksSummary,
} from '../../../src/modules/preferences/framework.taxonomy.js';

describe('TASK-68: Framework Taxonomy, Validation & Hash Compatibility', () => {
  describe('All 10 Specializations Coverage', () => {
    it('maps every single one of the 10 approved specializations to non-empty canonical frameworks', () => {
      for (const spec of APPROVED_SPECIALIZATIONS) {
        const items = FRAMEWORK_TAXONOMY[spec];
        expect(items, `Missing taxonomy for ${spec}`).toBeDefined();
        expect(items.length).toBeGreaterThanOrEqual(5);
      }
      expect(Object.keys(FRAMEWORK_TAXONOMY)).toHaveLength(10);
      expect(ALL_FRAMEWORK_OPTIONS.length).toBeGreaterThanOrEqual(55);
      expect(new Set(APPROVED_FRAMEWORK_IDS).size).toBe(APPROVED_FRAMEWORK_IDS.length);
    });

    it('exposes only frameworks belonging to requested specializations', () => {
      const backendOnly = getFrameworksForSpecializations([Specialization.BACKEND]);
      expect(backendOnly.every((f) => f.specialization === Specialization.BACKEND)).toBe(true);
      expect(backendOnly.map((f) => f.id)).toContain('LARAVEL');
      expect(backendOnly.map((f) => f.id)).toContain('NODEJS_TS');
      expect(backendOnly.map((f) => f.id)).not.toContain('REACT');

      const combined = getFrameworksForSpecializations([
        Specialization.FRONTEND,
        Specialization.MOBILE,
      ]);
      expect(combined.map((f) => f.id)).toContain('REACT');
      expect(combined.map((f) => f.id)).toContain('FLUTTER');
      expect(combined.map((f) => f.id)).not.toContain('LARAVEL');
    });

    it('returns empty array when specializations list is empty', () => {
      expect(getFrameworksForSpecializations([])).toEqual([]);
    });
  });

  describe('Bilingual (English + Arabic) Alias Normalization', () => {
    it.each([
      ['node', 'NODEJS_TS'],
      ['nodejs', 'NODEJS_TS'],
      ['Node.js', 'NODEJS_TS'],
      ['express', 'NODEJS_TS'],
      ['nestjs', 'NODEJS_TS'],
      ['لارافيل', 'LARAVEL'],
      ['laravel', 'LARAVEL'],
      ['ديجانغو', 'DJANGO_PYTHON'],
      ['بايثون', 'DJANGO_PYTHON'],
      ['django', 'DJANGO_PYTHON'],
      ['رياكت', 'REACT'],
      ['reactjs', 'REACT'],
      ['نكست', 'NEXTJS'],
      ['next.js', 'NEXTJS'],
      ['انجلر', 'ANGULAR'],
      ['أنجلر', 'ANGULAR'],
      ['فيو', 'VUE'],
      ['vuejs', 'VUE'],
      ['فلاتر', 'FLUTTER'],
      ['dart', 'FLUTTER'],
      ['سويفت', 'IOS_SWIFT'],
      ['كوتلن', 'ANDROID_KOTLIN'],
      ['دوكر', 'DOCKER_K8S'],
      ['k8s', 'DOCKER_K8S'],
      ['kubernetes', 'DOCKER_K8S'],
      ['فيجما', 'FIGMA'],
      ['باور بي آي', 'POWER_BI'],
      ['postgres', 'SQL_POSTGRES'],
      ['postgresql', 'SQL_POSTGRES'],
      ['سيلينيوم', 'SELENIUM'],
      ['سايبرس', 'CYPRESS'],
      ['اختبار اختراق', 'PENTEST'],
      ['باي تورش', 'PYTORCH'],
      ['تنسرفلو', 'TENSORFLOW'],
      ['golang', 'GO'],
      ['راست', 'RUST'],
    ])('resolves alias "%s" -> "%s"', (alias, expected) => {
      expect(normalizeFrameworkAlias(alias)).toBe(expected);
      expect(isApprovedFramework(expected)).toBe(true);
    });

    it('returns null for unknown aliases and normalizes lists without duplicates', () => {
      expect(normalizeFrameworkAlias('nonexistent-fw-xyz')).toBeNull();
      expect(normalizeFrameworkAlias('')).toBeNull();
      expect(normalizeFrameworkList(['laravel', 'لارافيل', 'Node.js', 'unknown'])).toEqual([
        'LARAVEL',
        'NODEJS_TS',
      ]);
    });

    it('formats bilingual framework labels and summaries cleanly without Markdown brackets', () => {
      expect(formatFrameworkLabel('LARAVEL', 'en')).toContain('Laravel');
      expect(formatFrameworkLabel('LARAVEL', 'ar')).toBeTruthy();
      expect(formatFrameworksSummary([], FrameworkFilterMode.BOOST, 'en')).toContain('All');
      const strictSummary = formatFrameworksSummary(
        ['REACT', 'NEXTJS'],
        FrameworkFilterMode.STRICT,
        'en',
      );
      expect(strictSummary).toContain('Strict');
      expect(strictSummary).not.toMatch(/[[\]]/);
      const arSummary = formatFrameworksSummary(['NODEJS_TS'], FrameworkFilterMode.BOOST, 'ar');
      expect(arSummary).toContain('Boost');
      expect(arSummary).not.toMatch(/[[\]]/);
    });
  });

  describe('UserPreferenceSchema Validation for frameworks & frameworkFilterMode', () => {
    it('accepts omitted frameworks and defaults mode safely', () => {
      const parsed = validateUserPreferences({
        specializations: [Specialization.BACKEND],
      });
      expect(parsed.specializations).toEqual([Specialization.BACKEND]);
    });

    it('normalizes framework aliases and validates BOOST / STRICT modes', () => {
      const parsed = validateUserPreferences({
        specializations: [Specialization.BACKEND, Specialization.FRONTEND],
        frameworks: ['لارافيل', 'node.js', 'REACT'],
        frameworkFilterMode: 'strict',
      });

      expect(parsed.frameworks).toEqual(['LARAVEL', 'NODEJS_TS', 'REACT']);
      expect(parsed.frameworkFilterMode).toBe(FrameworkFilterMode.STRICT);
    });

    it('rejects duplicate frameworks, invalid frameworks, and invalid modes', () => {
      expect(() =>
        validateUserPreferences({
          specializations: [Specialization.BACKEND],
          frameworks: ['LARAVEL', 'لارافيل'],
        }),
      ).toThrow(PreferenceValidationError);

      expect(() =>
        validateUserPreferences({
          specializations: [Specialization.BACKEND],
          frameworks: ['INVALID_FW_999'],
        }),
      ).toThrow(PreferenceValidationError);

      const badMode = safeValidateUserPreferences({
        specializations: [Specialization.BACKEND],
        frameworkFilterMode: 'LOOSE',
      });
      expect(badMode.success).toBe(false);
    });
  });

  describe('Preference Hasher Backward Compatibility', () => {
    it('keeps legacy vector and hash 100% identical when frameworks is empty or omitted', () => {
      const legacyVector = buildPreferenceVectorString({
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.ARAB,
      });
      const emptyFwVector = buildPreferenceVectorString({
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.ARAB,
        frameworks: [],
        frameworkFilterMode: FrameworkFilterMode.BOOST,
      });

      expect(legacyVector).toBe('BACKEND|ARAB|ANY|ANY');
      expect(emptyFwVector).toBe(legacyVector);

      const legacyHash = computePreferenceHash({
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.ARAB,
      });
      const emptyFwHash = computePreferenceHash({
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.ARAB,
        frameworks: [],
        frameworkFilterMode: FrameworkFilterMode.STRICT,
      });
      expect(emptyFwHash).toBe(legacyHash);
    });

    it('differentiates hashes when frameworks or frameworkFilterMode differ (order-invariant)', () => {
      const h1 = computePreferenceHash({
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        frameworks: ['LARAVEL', 'NODEJS_TS'],
        frameworkFilterMode: FrameworkFilterMode.BOOST,
      });
      const h2 = computePreferenceHash({
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        frameworks: ['NODEJS_TS', 'LARAVEL'],
        frameworkFilterMode: FrameworkFilterMode.BOOST,
      });
      const hStrict = computePreferenceHash({
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        frameworks: ['LARAVEL', 'NODEJS_TS'],
        frameworkFilterMode: FrameworkFilterMode.STRICT,
      });

      expect(h1).toBe(h2);
      expect(h1).not.toBe(hStrict);
    });
  });
});

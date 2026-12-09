import { describe, it, expect } from 'vitest';
import {
  DeterministicScoringCalculator,
  type ScorableJob,
  type ScoringCandidatePreferences,
} from '../../src/modules/matching/scoring.calculator.js';
import { EquivalenceMatchingService } from '../../src/modules/matching/equivalenceMatching.service.js';
import { HardFilterEngine } from '../../src/modules/matching/hardFilter.engine.js';
import {
  MarketScope,
  RegionPreference,
  Specialization,
} from '../../src/modules/preferences/preference.taxonomy.js';
import { buildExperienceKeyboard } from '../../src/bot/keyboards/experience.keyboard.js';
import {
  buildExperienceSettingsKeyboard,
  formatExperienceDisplay,
} from '../../src/bot/handlers/settingsDashboard.formatter.js';
import { formatExperienceLevel } from '../../src/modules/notifications/telegram/digestCard.formatter.js';
import { isValidCallbackData } from '../../src/bot/middleware/callbackValidation.middleware.js';

describe('TASK-61 (RED/GREEN): Student & Internship Matching, Fallback & Bot UX', () => {
  const calculator = new DeterministicScoringCalculator();
  const hardFilter = new HardFilterEngine();
  const now = new Date('2026-12-09T10:00:00Z');

  describe('DeterministicScoringCalculator & HardFilterEngine for INTERN subscribers', () => {
    const internPrefs: ScoringCandidatePreferences = {
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.BOTH,
      targetMarkets: [MarketScope.ARAB_REMOTE, MarketScope.GLOBAL_REMOTE],
      experienceLevel: 'INTERN',
    };

    it('gives INTERN roles a higher score than JUNIOR roles for INTERN subscribers', () => {
      const internJob: ScorableJob = {
        id: 'intern-1',
        title: 'Backend Engineering Intern',
        primarySpecialization: Specialization.BACKEND,
        experienceLevel: 'INTERN',
        remoteScope: 'WORLDWIDE',
        publishedAt: now,
      };
      const juniorJob: ScorableJob = {
        id: 'junior-1',
        title: 'Junior Backend Engineer',
        primarySpecialization: Specialization.BACKEND,
        experienceLevel: 'JUNIOR',
        remoteScope: 'WORLDWIDE',
        publishedAt: now,
      };

      const internScore = calculator.calculateScore(internJob, internPrefs, now);
      const juniorScore = calculator.calculateScore(juniorJob, internPrefs, now);

      expect(internScore.isEligibleForDigest).toBe(true);
      expect(juniorScore.isEligibleForDigest).toBe(true);
      expect(internScore.score).toBeGreaterThan(juniorScore.score);
      expect(internScore.breakdown.levelScore).toBeGreaterThan(juniorScore.breakdown.levelScore);
    });

    it('strictly blocks SENIOR, MID, and LEAD roles for INTERN subscribers', () => {
      const seniorJob: ScorableJob = {
        title: 'Senior Backend Engineer',
        primarySpecialization: Specialization.BACKEND,
        experienceLevel: 'SENIOR',
      };
      const midJob: ScorableJob = {
        title: 'Mid-Level Backend Developer',
        primarySpecialization: Specialization.BACKEND,
        experienceLevel: 'MID',
      };
      const leadJob: ScorableJob = {
        title: 'Tech Lead Backend',
        primarySpecialization: Specialization.BACKEND,
      };

      expect(hardFilter.isExperienceCompatible(seniorJob, 'INTERN')).toBe(false);
      expect(hardFilter.isExperienceCompatible(midJob, 'INTERN')).toBe(false);
      expect(hardFilter.isExperienceCompatible(leadJob, 'INTERN')).toBe(false);
    });
  });

  describe('EquivalenceMatchingService Smart Fallback (< 5 pure INTERN matches)', () => {
    it('falls back to eligible JUNIOR roles below INTERN roles when fewer than 5 pure INTERN matches exist', () => {
      const matcher = new EquivalenceMatchingService();
      const jobs: ScorableJob[] = [
        {
          id: 'intern-1',
          title: 'Backend Intern',
          primarySpecialization: Specialization.BACKEND,
          experienceLevel: 'INTERN',
          remoteScope: 'WORLDWIDE',
          publishedAt: now,
        },
        {
          id: 'intern-2',
          title: 'Node.js Internship',
          primarySpecialization: Specialization.BACKEND,
          experienceLevel: 'INTERN',
          remoteScope: 'WORLDWIDE',
          publishedAt: now,
        },
        {
          id: 'junior-1',
          title: 'Junior Backend Developer',
          primarySpecialization: Specialization.BACKEND,
          experienceLevel: 'JUNIOR',
          remoteScope: 'WORLDWIDE',
          publishedAt: now,
        },
        {
          id: 'senior-1',
          title: 'Senior Backend Architect',
          primarySpecialization: Specialization.BACKEND,
          experienceLevel: 'SENIOR',
          remoteScope: 'WORLDWIDE',
          publishedAt: now,
        },
      ];

      const ranked = matcher.matchGroup(
        {
          preferenceHash: 'hash-intern-fallback',
          specializations: [Specialization.BACKEND],
          regionPreference: RegionPreference.BOTH,
          targetMarkets: [MarketScope.GLOBAL_REMOTE],
          experienceLevel: 'INTERN',
          userIds: ['student-1'],
        },
        jobs,
      );

      expect(ranked.map((r) => r.job.id)).toEqual(['intern-1', 'intern-2', 'junior-1']);
      expect(ranked.some((r) => r.job.id === 'senior-1')).toBe(false);
    });

    it('keeps only pure INTERN roles when 5 or more pure INTERN matches exist', () => {
      const matcher = new EquivalenceMatchingService();
      const jobs: ScorableJob[] = [
        ...Array.from({ length: 5 }, (_, i) => ({
          id: `intern-${i + 1}`,
          title: `Backend Intern ${i + 1}`,
          primarySpecialization: Specialization.BACKEND,
          experienceLevel: 'INTERN',
          remoteScope: 'WORLDWIDE',
          publishedAt: now,
        })),
        {
          id: 'junior-extra',
          title: 'Junior Backend Developer',
          primarySpecialization: Specialization.BACKEND,
          experienceLevel: 'JUNIOR',
          remoteScope: 'WORLDWIDE',
          publishedAt: now,
        },
      ];

      const ranked = matcher.matchGroup(
        {
          preferenceHash: 'hash-intern-full',
          specializations: [Specialization.BACKEND],
          regionPreference: RegionPreference.BOTH,
          targetMarkets: [MarketScope.GLOBAL_REMOTE],
          experienceLevel: 'INTERN',
          userIds: ['student-2'],
        },
        jobs,
      );

      expect(ranked).toHaveLength(5);
      expect(ranked.every((r) => r.job.experienceLevel === 'INTERN')).toBe(true);
    });
  });

  describe('Bot UX Keyboards, Callbacks & Digest Badges', () => {
    it('includes Intern / Student button in /start and /settings keyboards and allows callbacks', () => {
      const startKb = buildExperienceKeyboard('INTERN', 'ar');
      const startButtons = startKb.inline_keyboard.flat();
      const startInternBtn = startButtons.find((b) => b.callback_data === 'exp_step_select:INTERN');
      expect(startInternBtn).toBeDefined();
      expect(startInternBtn?.text).toContain('🎓 متدرب / تدريب (Intern / Student)');

      const settingsKb = buildExperienceSettingsKeyboard('INTERN', 'ar');
      const settingsButtons = settingsKb.inline_keyboard.flat();
      const settingsInternBtn = settingsButtons.find(
        (b) => b.callback_data === 'settings_exp:INTERN',
      );
      expect(settingsInternBtn).toBeDefined();
      expect(settingsInternBtn?.text).toContain('🎓 متدرب / تدريب (Intern / Student)');

      expect(isValidCallbackData('exp_step_select:INTERN')).toBe(true);
      expect(isValidCallbackData('settings_exp:INTERN')).toBe(true);
      expect(formatExperienceDisplay('INTERN', 'ar')).toContain('متدرب');
      expect(formatExperienceDisplay('INTERN', 'en')).toContain('Intern');
    });

    it('renders Intern badge cleanly in digestCard.formatter.ts in Arabic and English', () => {
      expect(formatExperienceLevel('INTERN', 'ar')).toBe('🎓 تدريب / متدرب (Intern)');
      expect(formatExperienceLevel('INTERN', 'en')).toContain('Intern');
    });
  });
});

import { describe, expect, it } from 'vitest';
import { JobSourceRegistry } from '../../src/modules/jobs/sources/jobSource.registry.js';
import { NegativeExclusionMatcher } from '../../src/modules/jobs/classifier/negativeExclusion.matcher.js';
import { HardFilterEngine } from '../../src/modules/matching/hardFilter.engine.js';
import { formatRemoteScope } from '../../src/modules/notifications/telegram/digestCard.formatter.js';
import {
  MarketScope,
  RegionPreference,
  RemoteScope,
  Specialization,
} from '../../src/shared/types/domain.types.js';

describe('Production Readiness Matrix', () => {
  describe('JobSourceRegistry', () => {
    it('registers all 21 job sources', () => {
      const expectedSources = [
        'linkedin',
        'firecrawl_linkedin',
        'tanqeeb',
        'mostaql',
        'baeed',
        'wuzzuf',
        'forasna',
        'bayt',
        'adzuna',
        'jooble',
        'arbeitnow',
        'remotive',
        'we_work_remotely',
        'naukrigulf',
        'for9a',
        'akhtaboot',
        'gulftalent',
        'jobmatch_palestine',
        'greenhouse',
        'lever',
        'ashby',
      ];

      expect(expectedSources).toHaveLength(21);

      for (const source of expectedSources) {
        const badge = JobSourceRegistry.formatSourceBadge(source, 'en');
        expect(badge).toMatch(/^Platform: .+/);
      }

      expect(JobSourceRegistry.formatSourceBadge('firecrawl_linkedin', 'en')).toBe(
        'Platform: LinkedIn',
      );
      expect(JobSourceRegistry.formatSourceBadge('we_work_remotely', 'en')).toBe(
        'Platform: WeWorkRemotely',
      );
      expect(JobSourceRegistry.formatSourceBadge('jobmatch_palestine', 'en')).toBe(
        'Platform: JobMatch Palestine',
      );
    });
  });

  describe('NegativeExclusionMatcher', () => {
    const matcher = new NegativeExclusionMatcher();

    it('excludes non-technical titles', () => {
      const excludedTitles = [
        'Driver',
        'Waiter/waitress',
        'Crane Operator',
        'Food Production Worker',
        'Real Estate Sales Agent',
        'Safety and Health Officer',
        'Restaurant Manager',
        'Formwork Supervisor',
        'Banking & Investment Analyst',
        'Electrical Engineer',
        'Recruiter',
        'Sales Manager',
      ];

      for (const title of excludedTitles) {
        expect(matcher.evaluate(title).isExcluded).toBe(true);
      }
    });

    it('keeps technical titles', () => {
      const keptTitles = [
        'Backend Developer',
        'Software Architect',
        'Solutions Architect',
        'IT Supervisor',
      ];

      for (const title of keptTitles) {
        expect(matcher.evaluate(title).isExcluded).toBe(false);
      }
    });
  });

  describe('HardFilterEngine preference matrix', () => {
    const engine = new HardFilterEngine();

    it('Backend + GLOBAL_REMOTE accepts WORLDWIDE/Remote and rejects ON_SITE', () => {
      const prefs = {
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.INTERNATIONAL,
        targetMarkets: [MarketScope.GLOBAL_REMOTE],
      };

      expect(
        engine.isMarketCompatible(
          { remoteScope: RemoteScope.WORLDWIDE, remote: true, location: 'Remote' },
          prefs,
        ),
      ).toBe(true);

      expect(
        engine.isMarketCompatible(
          { location: 'London', remote: false, remoteScope: RemoteScope.UNKNOWN },
          prefs,
        ),
      ).toBe(false);
    });

    it('Backend + ARAB_REMOTE accepts Arab remote jobs and rejects non-Arab on-site jobs', () => {
      const prefs = {
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.ARAB,
        targetMarkets: [MarketScope.ARAB_REMOTE],
      };

      expect(
        engine.isMarketCompatible(
          {
            source: 'bayt',
            remote: true,
            remoteScope: RemoteScope.REGION,
            location: 'Dubai, UAE',
          },
          prefs,
        ),
      ).toBe(true);

      expect(
        engine.isMarketCompatible(
          {
            source: 'for9a',
            remote: true,
            remoteScope: RemoteScope.REGION,
            location: 'Amman, Jordan',
          },
          prefs,
        ),
      ).toBe(true);

      expect(
        engine.isMarketCompatible(
          {
            source: 'linkedin',
            remote: false,
            remoteScope: RemoteScope.UNKNOWN,
            location: 'Berlin, Germany',
            country: 'DE',
          },
          prefs,
        ),
      ).toBe(false);
    });

    it('Backend + LOCAL (countryCode: EG) accepts Cairo/Egypt and rejects Dubai/Saudi Arabia', () => {
      const prefs = {
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.ARAB,
        targetMarkets: [MarketScope.LOCAL],
        targetCountry: 'EG',
      };

      expect(
        engine.isMarketCompatible(
          { location: 'Cairo, Egypt', country: 'EG', remote: false },
          prefs,
        ),
      ).toBe(true);

      expect(
        engine.isMarketCompatible(
          { location: 'Dubai, UAE', country: 'AE', remote: false },
          prefs,
        ),
      ).toBe(false);

      expect(
        engine.isMarketCompatible(
          { location: 'Riyadh, Saudi Arabia', country: 'SA', remote: false },
          prefs,
        ),
      ).toBe(false);
    });

    it('enforces experience level compatibility', () => {
      expect(engine.isExperienceCompatible({ experienceLevel: 'SENIOR' }, 'JUNIOR')).toBe(
        false,
      );
      expect(engine.isExperienceCompatible({ experienceLevel: 'SENIOR' }, 'INTERN')).toBe(
        false,
      );
      expect(engine.isExperienceCompatible({ experienceLevel: 'JUNIOR' }, 'SENIOR')).toBe(
        false,
      );
      expect(engine.isExperienceCompatible({ experienceLevel: 'INTERN' }, 'SENIOR')).toBe(
        false,
      );
    });
  });

  describe('formatRemoteScope', () => {
    it('does not return On-site / Hybrid when remoteScope is UNKNOWN and location contains Remote', () => {
      const arScope = formatRemoteScope('UNKNOWN', null, 'Remote', 'ar');
      expect(arScope).not.toContain('\u062d\u0636\u0648\u0631\u064a / \u0647\u062c\u064a\u0646');
      expect(arScope).not.toContain('On-site / Hybrid');

      const enScope = formatRemoteScope('UNKNOWN', null, 'Remote', 'en');
      expect(enScope).not.toContain('\u062d\u0636\u0648\u0631\u064a / \u0647\u062c\u064a\u0646');
      expect(enScope).not.toContain('On-site / Hybrid');
    });
  });
});

import { NegativeExclusionMatcher } from '../../src/modules/jobs/classifier/negativeExclusion.matcher.js';
import { HardFilterEngine } from '../../src/modules/matching/hardFilter.engine.js';
import { formatRemoteScope } from '../../src/modules/notifications/telegram/digestCard.formatter.js';
import {
  MarketScope,
  RegionPreference,
  RemoteScope,
  Specialization,
} from '../../src/shared/types/domain.types.js';

describe('Production Readiness Matrix', () => {
  describe('JobSourceRegistry', () => {
    it('registers all 21 job sources', () => {
      const expectedSources = [
        'linkedin',
        'firecrawl_linkedin',
        'tanqeeb',
        'mostaql',
        'baeed',
        'wuzzuf',
        'forasna',
        'bayt',
        'adzuna',
        'jooble',
        'arbeitnow',
        'remotive',
        'we_work_remotely',
        'naukrigulf',
        'for9a',
        'akhtaboot',
        'gulftalent',
        'jobmatch_palestine',
        'greenhouse',
        'lever',
        'ashby',
      ];

      expect(expectedSources).toHaveLength(21);

      for (const source of expectedSources) {
        const badge = JobSourceRegistry.formatSourceBadge(source, 'en');
        expect(badge).toMatch(/^Platform: .+/);
      }

      expect(JobSourceRegistry.formatSourceBadge('firecrawl_linkedin', 'en')).toBe(
        'Platform: LinkedIn',
      );
      expect(JobSourceRegistry.formatSourceBadge('we_work_remotely', 'en')).toBe(
        'Platform: WeWorkRemotely',
      );
      expect(JobSourceRegistry.formatSourceBadge('jobmatch_palestine', 'en')).toBe(
        'Platform: JobMatch Palestine',
      );
    });
  });

  describe('NegativeExclusionMatcher', () => {
    const matcher = new NegativeExclusionMatcher();

    it('excludes non-technical titles', () => {
      const excludedTitles = [
        'Driver',
        'Waiter/waitress',
        'Crane Operator',
        'Food Production Worker',
        'Real Estate Sales Agent',
        'Safety and Health Officer',
        'Restaurant Manager',
        'Formwork Supervisor',
        'Banking & Investment Analyst',
        'Electrical Engineer',
        'Recruiter',
        'Sales Manager',
      ];

      for (const title of excludedTitles) {
        expect(matcher.evaluate(title).isExcluded).toBe(true);
      }
    });

    it('keeps technical titles', () => {
      const keptTitles = [
        'Backend Developer',
        'Software Architect',
        'Solutions Architect',
        'IT Supervisor',
      ];

      for (const title of keptTitles) {
        expect(matcher.evaluate(title).isExcluded).toBe(false);
      }
    });
  });

  describe('HardFilterEngine preference matrix', () => {
    const engine = new HardFilterEngine();

    it('Backend + GLOBAL_REMOTE accepts WORLDWIDE/Remote and rejects ON_SITE', () => {
      const prefs = {
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.INTERNATIONAL,
        targetMarkets: [MarketScope.GLOBAL_REMOTE],
      };

      expect(
        engine.isMarketCompatible(
          { remoteScope: RemoteScope.WORLDWIDE, remote: true, location: 'Remote' },
          prefs,
        ),
      ).toBe(true);

      expect(
        engine.isMarketCompatible(
          { location: 'London', remote: false, remoteScope: RemoteScope.UNKNOWN },
          prefs,
        ),
      ).toBe(false);
    });

    it('Backend + ARAB_REMOTE accepts Arab remote jobs and rejects non-Arab on-site jobs', () => {
      const prefs = {
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.ARAB,
        targetMarkets: [MarketScope.ARAB_REMOTE],
      };

      expect(
        engine.isMarketCompatible(
          {
            source: 'bayt',
            remote: true,
            remoteScope: RemoteScope.REGION,
            location: 'Dubai, UAE',
          },
          prefs,
        ),
      ).toBe(true);

      expect(
        engine.isMarketCompatible(
          {
            source: 'for9a',
            remote: true,
            remoteScope: RemoteScope.REGION,
            location: 'Amman, Jordan',
          },
          prefs,
        ),
      ).toBe(true);

      expect(
        engine.isMarketCompatible(
          {
            source: 'linkedin',
            remote: false,
            remoteScope: RemoteScope.UNKNOWN,
            location: 'Berlin, Germany',
            country: 'DE',
          },
          prefs,
        ),
      ).toBe(false);
    });

    it('Backend + LOCAL (countryCode: EG) accepts Cairo/Egypt and rejects Dubai/Saudi Arabia', () => {
      const prefs = {
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.ARAB,
        targetMarkets: [MarketScope.LOCAL],
        targetCountry: 'EG',
      };

      expect(
        engine.isMarketCompatible(
          { location: 'Cairo, Egypt', country: 'EG', remote: false },
          prefs,
        ),
      ).toBe(true);

      expect(
        engine.isMarketCompatible(
          { location: 'Dubai, UAE', country: 'AE', remote: false },
          prefs,
        ),
      ).toBe(false);

      expect(
        engine.isMarketCompatible(
          { location: 'Riyadh, Saudi Arabia', country: 'SA', remote: false },
          prefs,
        ),
      ).toBe(false);
    });

    it('enforces experience level compatibility', () => {
      expect(engine.isExperienceCompatible({ experienceLevel: 'SENIOR' }, 'JUNIOR')).toBe(
        false,
      );
      expect(engine.isExperienceCompatible({ experienceLevel: 'SENIOR' }, 'INTERN')).toBe(
        false,
      );
      expect(engine.isExperienceCompatible({ experienceLevel: 'JUNIOR' }, 'SENIOR')).toBe(
        false,
      );
      expect(engine.isExperienceCompatible({ experienceLevel: 'INTERN' }, 'SENIOR')).toBe(
        false,
      );
    });
  });

  describe('formatRemoteScope', () => {
    it('does not return On-site / Hybrid when remoteScope is UNKNOWN and location contains Remote', () => {
      const arScope = formatRemoteScope('UNKNOWN', null, 'Remote', 'ar');
      expect(arScope).not.toContain('حضوري / هجين');
      expect(arScope).not.toContain('On-site / Hybrid');

      const enScope = formatRemoteScope('UNKNOWN', null, 'Remote', 'en');
      expect(enScope).not.toContain('حضوري / هجين');
      expect(enScope).not.toContain('On-site / Hybrid');
    });
  });
});

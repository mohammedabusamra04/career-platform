import { describe, it, expect } from 'vitest';
import {
  FrameworkFilterMode,
  RegionPreference,
  RemoteScope,
  Specialization,
} from '../../src/shared/types/domain.types.js';
import { evaluateFrameworkMatch } from '../../src/modules/matching/frameworkFilter.evaluator.js';
import {
  HardFilterEngine,
  type FilterableJob,
} from '../../src/modules/matching/hardFilter.engine.js';
import {
  DeterministicScoringCalculator,
  type ScorableJob,
} from '../../src/modules/matching/scoring.calculator.js';
import { EquivalenceMatchingService } from '../../src/modules/matching/equivalenceMatching.service.js';

describe('TASK-68: Framework Filter Evaluator, HardFilter (STRICT) & Scoring (BOOST)', () => {
  const hardFilter = new HardFilterEngine();
  const scoring = new DeterministicScoringCalculator();
  const now = new Date('2026-12-20T12:00:00Z');

  describe('Pure Evaluator: evaluateFrameworkMatch()', () => {
    it('passes through with 0 boost when user frameworks are empty or omitted', () => {
      const job = {
        title: 'Backend Engineer',
        skills: ['Django', 'PostgreSQL'],
        description: 'Python backend role.',
      };

      expect(evaluateFrameworkMatch(job, { frameworks: [] })).toEqual({
        matched: true,
        matchedFrameworks: [],
        matchStrength: 'NONE',
        scoreBoost: 0,
      });
      expect(evaluateFrameworkMatch(job, {})).toEqual({
        matched: true,
        matchedFrameworks: [],
        matchStrength: 'NONE',
        scoreBoost: 0,
      });
    });

    it('matches across skills, title, and description with OR semantics across multiple frameworks', () => {
      const titleMatch = evaluateFrameworkMatch(
        {
          title: 'Senior Laravel Developer',
          skills: ['PHP', 'MySQL'],
          description: 'Build APIs.',
        },
        { frameworks: ['NODEJS_TS', 'LARAVEL'] },
      );
      expect(titleMatch.matched).toBe(true);
      expect(titleMatch.matchedFrameworks).toContain('LARAVEL');
      expect(titleMatch.matchStrength).toBe('TITLE');

      const skillsMatch = evaluateFrameworkMatch(
        {
          title: 'Backend Engineer',
          skills: ['Node.js', 'TypeScript'],
          description: 'Cloud services.',
        },
        { frameworks: ['NODEJS_TS', 'LARAVEL'] },
      );
      expect(skillsMatch.matched).toBe(true);
      expect(skillsMatch.matchedFrameworks).toContain('NODEJS_TS');
      expect(skillsMatch.matchStrength).toBe('SKILLS');

      const descMatch = evaluateFrameworkMatch(
        {
          title: 'Frontend Engineer',
          skills: [],
          description: 'Experience building modern UIs with Next.js and Tailwind.',
        },
        { frameworks: ['NEXTJS'] },
      );
      expect(descMatch.matched).toBe(true);
      expect(descMatch.matchedFrameworks).toContain('NEXTJS');
      expect(descMatch.matchStrength).toBe('DESCRIPTION');
      expect(titleMatch.scoreBoost).toBeGreaterThanOrEqual(skillsMatch.scoreBoost);
      expect(skillsMatch.scoreBoost).toBeGreaterThanOrEqual(descMatch.scoreBoost);
    });

    it('returns matched=false when none of the selected frameworks appear', () => {
      const res = evaluateFrameworkMatch(
        {
          title: 'Senior Java Spring Boot Engineer',
          skills: ['Java', 'Spring Boot', 'Kafka'],
          description: 'Microservices in Java.',
        },
        { frameworks: ['LARAVEL', 'DJANGO_PYTHON'] },
      );
      expect(res.matched).toBe(false);
      expect(res.matchedFrameworks).toEqual([]);
      expect(res.scoreBoost).toBe(0);
    });

    it('avoids false positives for short/ambiguous tokens like Go vs Google and Java vs JavaScript', () => {
      const googleNotGo = evaluateFrameworkMatch(
        {
          title: 'Backend Developer',
          skills: ['Python'],
          description: 'We are going to build Google Cloud integrations.',
        },
        { frameworks: ['GO'] },
      );
      expect(googleNotGo.matched).toBe(false);

      const golangMatch = evaluateFrameworkMatch(
        {
          title: 'Senior Golang Backend Engineer',
          skills: ['Go', 'gRPC'],
          description: 'High throughput services.',
        },
        { frameworks: ['GO'] },
      );
      expect(golangMatch.matched).toBe(true);

      const jsNotJava = evaluateFrameworkMatch(
        {
          title: 'JavaScript Backend Developer',
          skills: ['JavaScript', 'Express'],
          description: 'Node APIs.',
        },
        { frameworks: ['SPRING_JAVA'] },
      );
      expect(jsNotJava.matched).toBe(false);
    });

    it('rejects false description match when job title explicitly locks a competing framework', () => {
      const laravelRoleMentioningNode = evaluateFrameworkMatch(
        {
          title: 'Junior Laravel Backend Developer',
          skills: ['PHP', 'Laravel'],
          description:
            'Build REST APIs with Laravel. Bonus: basic familiarity with Node.js frontend tooling.',
        },
        { frameworks: ['NODEJS_TS'] },
      );
      expect(laravelRoleMentioningNode.matched).toBe(false);
    });
  });

  describe('HardFilterEngine: STRICT vs BOOST Mode', () => {
    const djangoJob: FilterableJob = {
      id: 'job-django',
      title: 'Backend Engineer (Django)',
      primarySpecialization: Specialization.BACKEND,
      remoteScope: RemoteScope.WORLDWIDE,
      skills: ['Python', 'Django'],
      description: 'Django REST framework.',
    };

    const laravelJob: FilterableJob = {
      id: 'job-laravel',
      title: 'Senior Laravel Engineer',
      primarySpecialization: Specialization.BACKEND,
      remoteScope: RemoteScope.WORLDWIDE,
      skills: ['PHP', 'Laravel'],
      description: 'Laravel SaaS platform.',
    };

    it('excludes mismatched jobs with FRAMEWORK_MISMATCH in STRICT mode', () => {
      const strictPrefs = {
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        frameworks: ['LARAVEL'],
        frameworkFilterMode: FrameworkFilterMode.STRICT,
      };

      const resDjango = hardFilter.evaluate(djangoJob, strictPrefs);
      expect(resDjango.passed).toBe(false);
      expect(resDjango.exclusionReason).toBe('FRAMEWORK_MISMATCH');

      const resLaravel = hardFilter.evaluate(laravelJob, strictPrefs);
      expect(resLaravel.passed).toBe(true);

      const filtered = hardFilter.filter([djangoJob, laravelJob], strictPrefs);
      expect(filtered.map((j) => j.id)).toEqual(['job-laravel']);
    });

    it('allows non-matching jobs in same specialization when mode is BOOST', () => {
      const boostPrefs = {
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        frameworks: ['LARAVEL'],
        frameworkFilterMode: FrameworkFilterMode.BOOST,
      };

      expect(hardFilter.evaluate(djangoJob, boostPrefs).passed).toBe(true);
      expect(hardFilter.evaluate(laravelJob, boostPrefs).passed).toBe(true);
      expect(hardFilter.filter([djangoJob, laravelJob], boostPrefs)).toHaveLength(2);
    });
  });

  describe('DeterministicScoringCalculator & EquivalenceMatchingService: BOOST Priority', () => {
    it('keeps legacy scores unchanged when frameworks is empty', () => {
      const job: ScorableJob = {
        id: 'legacy-1',
        title: 'Backend Engineer',
        primarySpecialization: Specialization.BACKEND,
        remoteScope: RemoteScope.WORLDWIDE,
        experienceLevel: 'MID',
        publishedAt: new Date('2026-12-15T12:00:00Z'), // 5d -> 50 + 10 + 15 + 5 = 80
      };
      const res = scoring.calculateScore(
        job,
        {
          specializations: [Specialization.BACKEND],
          regionPreference: RegionPreference.BOTH,
          frameworks: [],
        },
        now,
      );
      expect(res.score).toBe(80);
    });

    it('elevates framework-matching jobs above non-matching jobs in BOOST mode clamped 0-100', () => {
      const matcher = new EquivalenceMatchingService();
      const nonMatchingJob: ScorableJob = {
        id: 'job-python',
        title: 'Backend Engineer',
        primarySpecialization: Specialization.BACKEND,
        remoteScope: RemoteScope.WORLDWIDE,
        skills: ['Python', 'Django'],
        description: 'Django APIs.',
        publishedAt: new Date('2026-12-18T12:00:00Z'),
      };
      const matchingJob: ScorableJob = {
        id: 'job-laravel',
        title: 'Laravel Backend Engineer',
        primarySpecialization: Specialization.BACKEND,
        remoteScope: RemoteScope.WORLDWIDE,
        skills: ['PHP', 'Laravel'],
        description: 'Laravel APIs.',
        publishedAt: new Date('2026-12-18T12:00:00Z'),
      };

      const ranked = matcher.matchGroup(
        {
          preferenceHash: 'hash-boost-laravel',
          specializations: [Specialization.BACKEND],
          regionPreference: RegionPreference.BOTH,
          frameworks: ['LARAVEL'],
          frameworkFilterMode: FrameworkFilterMode.BOOST,
          experienceLevel: null,
          workType: null,
          userIds: ['u-1'],
        },
        [nonMatchingJob, matchingJob],
      );

      expect(ranked).toHaveLength(2);
      expect(ranked[0].job.id).toBe('job-laravel');
      expect(ranked[0].scoring.score).toBeGreaterThan(ranked[1].scoring.score);
      expect(ranked[0].scoring.score).toBeLessThanOrEqual(100);
    });

    it('ranks older description-only framework match strictly above fresher non-matching ATS job in BOOST mode', () => {
      const matcher = new EquivalenceMatchingService();
      const freshNonMatchingJob: ScorableJob = {
        id: 'job-django-fresh-ats',
        title: 'Junior Backend Engineer',
        primarySpecialization: Specialization.BACKEND,
        remoteScope: RemoteScope.WORLDWIDE,
        experienceLevel: 'JUNIOR',
        source: 'greenhouse',
        skills: ['Python', 'Django'],
        description: 'Build Django microservices.',
        publishedAt: new Date(),
      };
      const olderDescNodeJob: ScorableJob = {
        id: 'job-node-desc-older',
        title: 'Backend Software Engineer',
        primarySpecialization: Specialization.BACKEND,
        remoteScope: RemoteScope.WORLDWIDE,
        experienceLevel: 'JUNIOR',
        source: 'remotive',
        skills: [],
        description: 'Develop scalable backend APIs using Node.js, Express, and TypeScript.',
        publishedAt: new Date(Date.now() - 6 * 24 * 60 * 60 * 1000),
      };

      const ranked = matcher.matchGroup(
        {
          preferenceHash: 'hash-boost-node-priority',
          specializations: [Specialization.BACKEND],
          regionPreference: RegionPreference.BOTH,
          frameworks: ['NODEJS_TS'],
          frameworkFilterMode: FrameworkFilterMode.BOOST,
          experienceLevel: 'JUNIOR',
          workType: null,
          userIds: ['u-2'],
        },
        [freshNonMatchingJob, olderDescNodeJob],
      );

      expect(ranked.map((r) => r.job.id)).toEqual(['job-node-desc-older', 'job-django-fresh-ats']);
    });
  });
});

import { describe, it, expect, vi } from 'vitest';
import {
  FrameworkFilterMode,
  MarketScope,
  RegionPreference,
  RemoteScope,
  Specialization,
} from '../../src/shared/types/domain.types.js';
import { normalizeStackQuery } from '../../src/modules/preferences/framework.taxonomy.js';
import {
  evaluateFrameworkMatch,
  evaluateStackSearchMatch,
  rankJobsByStackSearch,
} from '../../src/modules/matching/frameworkFilter.evaluator.js';
import { HardFilterEngine } from '../../src/modules/matching/hardFilter.engine.js';
import { DeterministicJobClassifier } from '../../src/modules/jobs/classifier/job.classifier.js';
import { LOOKALIKE_EXCLUSION_RULES } from '../../src/modules/jobs/classifier/classificationTaxonomy.config.js';
import { GeminiAmbiguityResolver } from '../../src/modules/jobs/classifier/geminiAmbiguity.resolver.js';
import { sanitizeCompanyName } from '../../src/modules/jobs/sanitization/companySanitizer.js';
import { normalizeJob } from '../../src/modules/jobs/job.normalizer.js';
import { GoogleBooleanJobSource } from '../../src/modules/jobs/sources/aggregators/googleBoolean.source.js';
import env from '../../src/config/env.js';

describe('TASK-70.1: Shared Stack Aliases, Weighted Search & Classification/Geo Hardening', () => {
  describe('Canonical Stack Alias Normalization & Word-Boundary Safety', () => {
    it('canonicalizes equivalent stack aliases (node/nodejs/node.js, postgres/postgresql, c#/dotnet, c++/cpp)', () => {
      const n1 = normalizeStackQuery('node');
      const n2 = normalizeStackQuery('nodejs');
      const n3 = normalizeStackQuery('Node.js');

      expect(n1.canonicalSlug).toBe('node.js');
      expect(n2.canonicalSlug).toBe('node.js');
      expect(n3.canonicalSlug).toBe('node.js');
      expect(n1.taxonomyId).toBe('NODEJS_TS');
      expect(n1.matchTokens).toEqual(n2.matchTokens);
      expect(n2.matchTokens).toEqual(n3.matchTokens);

      const p1 = normalizeStackQuery('postgres');
      const p2 = normalizeStackQuery('PostgreSQL');
      expect(p1.canonicalSlug).toBe('postgresql');
      expect(p2.canonicalSlug).toBe('postgresql');
      expect(p1.taxonomyId).toBe('SQL_POSTGRES');
      expect(p1.matchTokens).toEqual(p2.matchTokens);

      const cs1 = normalizeStackQuery('C#');
      const cs2 = normalizeStackQuery('.NET');
      expect(cs1.taxonomyId).toBe('DOTNET');
      expect(cs2.taxonomyId).toBe('DOTNET');

      const cpp1 = normalizeStackQuery('C++');
      const cpp2 = normalizeStackQuery('cpp');
      expect(cpp1.canonicalSlug).toBe('c++');
      expect(cpp2.canonicalSlug).toBe('c++');
      expect(cpp1.matchTokens).toEqual(cpp2.matchTokens);
    });

    it('enforces safe word-boundary matching (java vs javascript, go vs google/mongodb, C# vs C++, .NET)', () => {
      expect(
        evaluateStackSearchMatch(
          {
            title: 'JavaScript Backend Developer',
            skills: ['JavaScript'],
            description: 'Node APIs',
          },
          'java',
        ).matched,
      ).toBe(false);

      expect(
        evaluateStackSearchMatch(
          {
            title: 'Backend Developer',
            skills: ['MongoDB'],
            description: 'Going to use Google Cloud',
          },
          'go',
        ).matched,
      ).toBe(false);

      expect(
        evaluateStackSearchMatch(
          { title: 'Senior C++ Graphics Engineer', skills: ['C++'], description: 'Modern C++20' },
          'C#',
        ).matched,
      ).toBe(false);

      expect(
        evaluateStackSearchMatch(
          {
            title: 'Senior C# / .NET Engineer',
            skills: ['C#', '.NET'],
            description: 'ASP.NET Core',
          },
          'C++',
        ).matched,
      ).toBe(false);

      expect(
        evaluateStackSearchMatch(
          { title: 'Senior C++ Systems Engineer', skills: ['C++'], description: 'Low latency' },
          'C++',
        ).matched,
      ).toBe(true);

      expect(
        evaluateStackSearchMatch(
          { title: 'Backend Engineer', skills: [], description: 'Visit example.net for details' },
          '.NET',
        ).matched,
      ).toBe(false);

      expect(
        evaluateStackSearchMatch(
          { title: 'Backend .NET Core Engineer', skills: ['.NET'], description: 'APIs' },
          'dotnet',
        ).matched,
      ).toBe(true);
    });

    it('ranks matches strictly title > skills > description and returns identical results for nodejs vs Node.js', () => {
      const jobs = [
        {
          id: 'desc-only',
          title: 'Backend Software Engineer',
          skills: ['Docker'],
          description: 'Build high-throughput services using Node.js and Redis.',
        },
        {
          id: 'skills-match',
          title: 'Backend Software Engineer',
          skills: ['Node.js', 'TypeScript'],
          description: 'Build distributed services.',
        },
        {
          id: 'title-match',
          title: 'Senior Node.js Engineer',
          skills: ['TypeScript'],
          description: 'Lead API development.',
        },
        {
          id: 'no-match',
          title: 'Python Django Engineer',
          skills: ['Python', 'Django'],
          description: 'Django microservices.',
        },
      ];

      const resNodeJs = rankJobsByStackSearch(jobs, 'nodejs');
      const resCanonical = rankJobsByStackSearch(jobs, 'Node.js');

      expect(resNodeJs.map((r) => r.job.id)).toEqual(['title-match', 'skills-match', 'desc-only']);
      expect(resCanonical.map((r) => r.job.id)).toEqual(resNodeJs.map((r) => r.job.id));
      expect(resCanonical.map((r) => r.score)).toEqual(resNodeJs.map((r) => r.score));
      expect(resNodeJs[0].matchStrength).toBe('TITLE');
      expect(resNodeJs[1].matchStrength).toBe('SKILLS');
      expect(resNodeJs[2].matchStrength).toBe('DESCRIPTION');
    });
  });

  describe('Classification, OCP Lookalikes, Default-Deny & Binary Gemini Check', () => {
    const classifier = new DeterministicJobClassifier();

    it('keeps targeted lookalike exclusions in external OCP config data', () => {
      const labels = LOOKALIKE_EXCLUSION_RULES.map((r) => r.label);
      expect(labels.length).toBeGreaterThanOrEqual(4);
      for (const title of [
        'Data Entry Operator',
        'Sales Engineer',
        'Customer Service Representative',
        'Technical Support Specialist',
      ]) {
        const res = classifier.classify({ title });
        expect(res.isExcluded, `Expected "${title}" to be excluded`).toBe(true);
        expect(res.primarySpecialization).toBeNull();
      }
    });

    it('rejects non-tech jobs without explicit tech title signal even with tech words in description (Default-Deny)', async () => {
      const mockResolver = { resolve: vi.fn() };

      const financeResearcher = {
        title: 'Domain Researcher, Finance (M&A)',
        description:
          'Analyze M&A deals using SQL, Python, data analytics, and machine learning dashboards.',
        skills: ['SQL', 'Python'],
      };
      const res1 = classifier.classify(financeResearcher);
      expect(res1.primarySpecialization).toBeNull();
      expect(res1.isExcluded).toBe(true);
      expect(classifier.isAmbiguous(financeResearcher, res1)).toBe(false);

      const vagueArabic = {
        title: 'تعديل على منصة',
        description: 'نحتاج تعديل بسيط على منصة ويب باستخدام React و Node.js.',
      };
      const res2 = classifier.classify(vagueArabic);
      expect(res2.primarySpecialization).toBeNull();
      expect(res2.isExcluded).toBe(true);
      expect(classifier.isAmbiguous(vagueArabic, res2)).toBe(false);

      await classifier.classifyWithFallback(financeResearcher, mockResolver);
      await classifier.classifyWithFallback(vagueArabic, mockResolver);
      expect(mockResolver.resolve).not.toHaveBeenCalled();
    });

    it('routes gray-zone titles (Analyst, Specialist, Coordinator) to binary Gemini check and drops non-tech confirmations', async () => {
      const nonTechProvider = {
        generateText: vi.fn().mockResolvedValue(
          JSON.stringify({
            isTechnical: false,
            specialization: null,
            confidence: 0.94,
            reasoning: 'Operations coordination role, not software/data/security engineering.',
          }),
        ),
      };
      const resolver = new GeminiAmbiguityResolver({ provider: nonTechProvider });

      const grayZoneJob = {
        title: 'Operations Specialist & Coordinator',
        description: 'Coordinate vendor onboarding and track spreadsheet metrics.',
      };

      expect(classifier.isAmbiguous(grayZoneJob)).toBe(true);
      const res = await classifier.classifyWithFallback(grayZoneJob, resolver);
      expect(nonTechProvider.generateText).toHaveBeenCalledTimes(1);
      expect(res.primarySpecialization).toBeNull();
      expect(res.isExcluded).toBe(true);
    });
  });

  describe('Tighter STRICT Framework Matching', () => {
    it('rejects casual single description-only mention in STRICT mode unless in requirements/tech-stack section or repeated', () => {
      const casualMention = {
        title: 'Senior Backend Engineer',
        skills: ['Python', 'PostgreSQL'],
        description: 'Build core Python services. You may occasionally see legacy React code.',
      };

      const strictCasual = evaluateFrameworkMatch(casualMention, {
        frameworks: ['REACT'],
        frameworkFilterMode: FrameworkFilterMode.STRICT,
      });
      expect(strictCasual.matched).toBe(false);

      const boostCasual = evaluateFrameworkMatch(casualMention, {
        frameworks: ['REACT'],
        frameworkFilterMode: FrameworkFilterMode.BOOST,
      });
      expect(boostCasual.matched).toBe(true);

      const requirementsSection = {
        title: 'Frontend Software Engineer',
        skills: [],
        description:
          'Join our product team.\nRequirements:\n- 3+ years of experience with React and TypeScript.',
      };
      const strictReq = evaluateFrameworkMatch(requirementsSection, {
        frameworks: ['REACT'],
        frameworkFilterMode: FrameworkFilterMode.STRICT,
      });
      expect(strictReq.matched).toBe(true);

      const repeatedMention = {
        title: 'Frontend Software Engineer',
        skills: [],
        description:
          'We build React applications at scale. Strong proficiency in React state management is essential.',
      };
      const strictRepeated = evaluateFrameworkMatch(repeatedMention, {
        frameworks: ['REACT'],
        frameworkFilterMode: FrameworkFilterMode.STRICT,
      });
      expect(strictRepeated.matched).toBe(true);
    });
  });

  describe('Company Placeholder Sanitization & Geo-Leak Guardrails', () => {
    const classifier = new DeterministicJobClassifier();
    const hardFilter = new HardFilterEngine();

    it('sanitizes invalid company placeholders (goto, Company, Onrender) in normalizer and GoogleBoolean source', async () => {
      expect(sanitizeCompanyName('goto', '')).toBe('');
      expect(sanitizeCompanyName('Company', '')).toBe('');
      expect(sanitizeCompanyName('Onrender', '')).toBe('');
      expect(sanitizeCompanyName('  Vercel  ')).toBe('Vercel');

      const normalizedGoto = normalizeJob({
        title: 'Backend Engineer',
        company: 'goto',
        url: 'https://boards.greenhouse.io/goto/jobs/123',
      });
      expect(normalizedGoto.company.toLowerCase()).not.toBe('goto');

      const normalizedOnrender = normalizeJob({
        title: 'Backend Engineer',
        company: 'Onrender',
        url: 'https://career-platform.onrender.com/jobs/1',
      });
      expect(normalizedOnrender.company.toLowerCase()).not.toBe('onrender');

      const source = new GoogleBooleanJobSource();
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            items: [
              {
                title: 'Senior Backend Engineer - Stripe',
                link: 'https://boards.greenhouse.io/goto/jobs/999',
                snippet: 'Remote Node.js role.',
              },
              {
                title: 'Full Stack Developer',
                link: 'https://jobs.lever.co/onrender/jobs/888',
                snippet: 'Remote React role.',
              },
            ],
          }),
        }),
      );

      const prevSerper = env.serperApiKey;
      const prevCseKey = env.googleCseApiKey;
      const prevCseCx = env.googleCseCx;
      env.serperApiKey = '';
      env.googleCseApiKey = 'test-key';
      env.googleCseCx = 'test-cx';
      const jobs = await source.fetchJobs().finally(() => {
        env.serperApiKey = prevSerper;
        env.googleCseApiKey = prevCseKey;
        env.googleCseCx = prevCseCx;
        vi.unstubAllGlobals();
      });

      for (const job of jobs) {
        expect(['goto', 'company', 'onrender', 'unknown']).not.toContain(job.company.toLowerCase());
      }
      const stripeJob = jobs.find((j) => j.url.includes('999'));
      expect(stripeJob?.company).toBe('Stripe');
    });

    it('blocks country-restricted non-Arab remote roles (Malaysia, Czechia, Austria, Oceania, New Zealand) from ARAB_REMOTE & GLOBAL_REMOTE', () => {
      const restrictedCases = [
        { title: 'Remote Backend Engineer', location: 'Malaysia' },
        { title: 'Senior Node.js Developer (Remote)', location: 'Prague, Czechia' },
        { title: 'Backend Engineer', location: 'Vienna, Austria', remote: true },
        { title: 'Fullstack Developer', location: 'Oceania, New Zealand', remote: true },
      ];

      for (const raw of restrictedCases) {
        const classified = classifier.classify(raw);
        expect(classified.remoteScope).not.toBe(RemoteScope.WORLDWIDE);
        expect(classified.remoteScope).not.toBe(RemoteScope.UNKNOWN);

        const job = {
          ...raw,
          primarySpecialization: classified.primarySpecialization ?? Specialization.BACKEND,
          remoteScope: classified.remoteScope,
          country: classified.country,
        };

        expect(
          hardFilter.evaluate(job, {
            specializations: [Specialization.BACKEND, Specialization.FULLSTACK],
            regionPreference: RegionPreference.INTERNATIONAL,
            targetMarkets: [MarketScope.GLOBAL_REMOTE],
          }).passed,
          `Expected "${raw.location}" to be blocked from GLOBAL_REMOTE`,
        ).toBe(false);

        expect(
          hardFilter.evaluate(job, {
            specializations: [Specialization.BACKEND, Specialization.FULLSTACK],
            regionPreference: RegionPreference.ARAB,
            targetMarkets: [MarketScope.ARAB_REMOTE],
          }).passed,
          `Expected "${raw.location}" to be blocked from ARAB_REMOTE`,
        ).toBe(false);
      }
    });
  });
});

import { describe, it, expect, vi } from 'vitest';
import ms from 'ms';
import { extractJsonLdJobPostings } from '../../src/modules/jobs/sources/core/jsonLdJobExtractor.js';
import {
  HardFilterEngine,
  type FilterableJob,
} from '../../src/modules/matching/hardFilter.engine.js';
import {
  DeterministicScoringCalculator,
  MIN_DIGEST_SCORE_THRESHOLD,
} from '../../src/modules/matching/scoring.calculator.js';
import { DeterministicJobClassifier } from '../../src/modules/jobs/classifier/job.classifier.js';
import { GeminiAmbiguityResolver } from '../../src/modules/jobs/classifier/geminiAmbiguity.resolver.js';
import { JobCollectionService } from '../../src/modules/jobs/job.collection.service.js';
import { JobSourceType } from '../../src/modules/jobs/job.types.js';
import {
  MarketScope,
  RegionPreference,
  RemoteScope,
  Specialization,
} from '../../src/shared/types/domain.types.js';

describe('TASK-60 Pillar 3: 3-Layer Precision Matching (Structured Signals + Hard Gates + Gemini Fallback)', () => {
  const hardFilter = new HardFilterEngine();
  const scoring = new DeterministicScoringCalculator();

  describe('Layer 1: Schema.org JobPosting JSON-LD Extraction', () => {
    it('extracts jobLocationType TELECOMMUTE and applicantLocationRequirements into structured country/remoteScope', () => {
      const now = new Date('2026-12-09T12:00:00Z');
      const html = `
        <html><head>
          <script type="application/ld+json">
            [
              {
                "@type": "JobPosting",
                "title": "Senior Backend Engineer",
                "url": "https://example.com/jobs/1",
                "hiringOrganization": { "name": "GlobalTech" },
                "jobLocationType": "TELECOMMUTE",
                "datePosted": "2026-12-09T10:00:00Z",
                "description": "Worldwide remote role."
              },
              {
                "@type": "JobPosting",
                "title": "Platform Engineer",
                "url": "https://example.com/jobs/2",
                "hiringOrganization": { "name": "USCorp" },
                "jobLocationType": "TELECOMMUTE",
                "applicantLocationRequirements": { "@type": "Country", "name": "United States" },
                "datePosted": "2026-12-09T10:00:00Z",
                "description": "Remote for US residents."
              },
              {
                "@type": "JobPosting",
                "title": "Frontend Developer",
                "url": "https://example.com/jobs/3",
                "hiringOrganization": { "name": "CairoSoft" },
                "jobLocation": { "address": { "addressLocality": "Cairo", "addressCountry": "EG" } },
                "datePosted": "2026-12-09T10:00:00Z",
                "description": "On-site in Cairo."
              }
            ]
          </script>
        </head></html>
      `;

      const { items } = extractJsonLdJobPostings(html, {
        source: JobSourceType.FOR9A,
        baseUrl: 'https://example.com',
        fallbackCompany: 'Fallback',
        fallbackLocation: 'Remote',
        maxAgeMs: ms('14d'),
        now,
      });

      expect(items).toHaveLength(3);
      expect(items[0].remote).toBe(true);
      expect(items[0].remoteScope).toBe(RemoteScope.WORLDWIDE);

      expect(items[1].remote).toBe(true);
      expect(items[1].country).toBe('US');
      expect(items[1].remoteScope).toBe(RemoteScope.COUNTRY);

      expect(items[2].remote).toBe(false);
      expect(items[2].country).toBe('EG');
      expect(items[2].remoteScope).toBe(RemoteScope.COUNTRY);
    });
  });

  describe('Layer 2: HardFilterEngine Strict Market & Seniority Gates', () => {
    it('rejects SENIOR, LEAD, PRINCIPAL, and STAFF roles for JUNIOR users', () => {
      const titles = [
        'Senior Backend Engineer',
        'Tech Lead Backend',
        'Principal Software Engineer',
        'Staff Backend Engineer',
      ];
      for (const title of titles) {
        const job: FilterableJob = {
          title,
          primarySpecialization: Specialization.BACKEND,
          remoteScope: RemoteScope.WORLDWIDE,
        };
        const res = hardFilter.evaluate(job, {
          specializations: [Specialization.BACKEND],
          regionPreference: RegionPreference.BOTH,
          experienceLevel: 'JUNIOR',
        });
        expect(res.passed).toBe(false);
        expect(res.exclusionReason).toBe('EXPERIENCE_INCOMPATIBLE');
      }
    });

    it('rejects foreign COUNTRY and non-MENA REGION roles when Global Remote is selected', () => {
      const prefs = {
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.INTERNATIONAL,
        targetMarkets: [MarketScope.GLOBAL_REMOTE],
      };

      const usRemote: FilterableJob = {
        title: 'Remote Backend Engineer (US Only)',
        primarySpecialization: Specialization.BACKEND,
        remoteScope: RemoteScope.COUNTRY,
        country: 'US',
        location: 'USA Only',
      };
      const europeRemote: FilterableJob = {
        title: 'Remote Backend Engineer (Europe)',
        primarySpecialization: Specialization.BACKEND,
        remoteScope: RemoteScope.REGION,
        location: 'Europe Only',
      };
      const worldwideRemote: FilterableJob = {
        title: 'Global Remote Backend Engineer',
        primarySpecialization: Specialization.BACKEND,
        remoteScope: RemoteScope.WORLDWIDE,
        location: 'Worldwide',
      };
      const emeaRemote: FilterableJob = {
        title: 'Backend Engineer (EMEA Remote)',
        primarySpecialization: Specialization.BACKEND,
        remoteScope: RemoteScope.REGION,
        location: 'EMEA',
      };

      expect(hardFilter.evaluate(usRemote, prefs).passed).toBe(false);
      expect(hardFilter.evaluate(europeRemote, prefs).passed).toBe(false);
      expect(hardFilter.evaluate(worldwideRemote, prefs).passed).toBe(true);
      expect(hardFilter.evaluate(emeaRemote, prefs).passed).toBe(true);
    });

    it('rejects ONSITE roles unless LOCAL is selected, and matches targetCountry when LOCAL is selected', () => {
      const remoteOnlyPrefs = {
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.ARAB,
        targetMarkets: [MarketScope.ARAB_REMOTE],
      };
      const localEgyptPrefs = {
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.ARAB,
        targetMarkets: [MarketScope.LOCAL],
        targetCountry: 'EG',
      };

      const cairoOnsite: FilterableJob = {
        title: 'Backend Engineer',
        primarySpecialization: Specialization.BACKEND,
        remoteScope: RemoteScope.COUNTRY,
        country: 'EG',
        location: 'Cairo, Egypt',
        workType: 'ON_SITE',
      };
      const riyadhOnsite: FilterableJob = {
        title: 'Backend Engineer',
        primarySpecialization: Specialization.BACKEND,
        remoteScope: RemoteScope.COUNTRY,
        country: 'SA',
        location: 'Riyadh, Saudi Arabia',
        workType: 'ON_SITE',
      };

      expect(hardFilter.evaluate(cairoOnsite, remoteOnlyPrefs).passed).toBe(false);
      expect(hardFilter.evaluate(cairoOnsite, localEgyptPrefs).passed).toBe(true);
      expect(hardFilter.evaluate(riyadhOnsite, localEgyptPrefs).passed).toBe(false);
    });
  });

  describe('MIN_DIGEST_SCORE_THRESHOLD & Title/Skills Priority', () => {
    it('raises MIN_DIGEST_SCORE_THRESHOLD to 65', () => {
      expect(MIN_DIGEST_SCORE_THRESHOLD).toBe(65);
    });

    it('prioritizes explicit skills over incidental description keywords in classification', () => {
      const classifier = new DeterministicJobClassifier();
      const result = classifier.classify({
        title: 'Software Engineer',
        skills: ['React', 'TypeScript', 'Next.js'],
        description:
          'Build modern frontend apps. You will occasionally collaborate with DevOps on Docker deployments and QA on testing releases.',
      });

      expect(result.primarySpecialization).toBe(Specialization.FRONTEND);
    });

    it('excludes weak 60-point secondary-only matches from digest eligibility', () => {
      const now = new Date('2026-12-09T12:00:00Z');
      const res = scoring.calculateScore(
        {
          primarySpecialization: Specialization.FULLSTACK,
          secondarySpecialization: Specialization.BACKEND,
          experienceLevel: 'MID',
          remoteScope: RemoteScope.WORLDWIDE,
          source: 'wuzzuf',
          publishedAt: new Date('2026-12-04T12:00:00Z'), // 5d old -> 30+10+15+5 = 60
        },
        {
          specializations: [Specialization.BACKEND],
          regionPreference: RegionPreference.BOTH,
          experienceLevel: 'ALL',
        },
        now,
      );

      expect(res.score).toBe(60);
      expect(res.isEligibleForDigest).toBe(false);
    });
  });

  describe('Layer 3: Gemini Fallback for UNKNOWN RemoteScope & Persistence at Collection Time', () => {
    it('routes remaining UNKNOWN remoteScope jobs with location/description context to GeminiAmbiguityResolver once at collection time', async () => {
      const mockProvider = {
        generateText: vi.fn().mockResolvedValue(
          JSON.stringify({
            remoteScope: 'COUNTRY',
            country: 'US',
            confidence: 0.91,
            reasoning: 'Requires US work authorization in body text',
          }),
        ),
      };
      const resolver = new GeminiAmbiguityResolver({ provider: mockProvider });
      const classifier = new DeterministicJobClassifier();

      const job = {
        title: 'Senior Backend Engineer',
        location: 'Remote',
        description: 'Must be legally authorized to work and reside within US timezones.',
      };

      const res = await classifier.classifyWithFallback(job, resolver);
      expect(res.primarySpecialization).toBe(Specialization.BACKEND);
      expect(res.remoteScope).toBe(RemoteScope.COUNTRY);
      expect(res.country).toBe('US');
      expect(mockProvider.generateText).toHaveBeenCalledTimes(1);
    });

    it('persists Gemini-resolved remoteScope and country in PostgreSQL during JobCollectionService cycle', async () => {
      const mockSourceManager = {
        fetchJobsDetailed: vi.fn().mockResolvedValue({
          jobs: [
            {
              title: 'Senior Backend Engineer',
              company: 'CloudCo',
              source: JobSourceType.REMOTIVE,
              url: 'https://remotive.com/remote-jobs/dev/123',
              applicationUrl: 'https://remotive.com/remote-jobs/dev/123',
              location: 'Remote',
              remote: true,
              description:
                'Remote engineering role with specific payroll eligibility discussed during screening.',
              skills: ['Go'],
              publicationDate: new Date(),
              scrapedAt: new Date(),
            },
          ],
          attempted: 1,
          failed: 0,
          telemetry: [],
        }),
        fetchJobs: vi.fn(),
        getLastTelemetry: vi.fn().mockReturnValue([]),
      };
      const mockJobRepo = {
        findByDeduplicationKey: vi.fn().mockResolvedValue(null),
        upsertJobWithResult: vi.fn().mockResolvedValue({ isNew: true, job: {} }),
        upsertJob: vi.fn(),
        findById: vi.fn(),
        findBySemanticKey: vi.fn(),
        count: vi.fn(),
        findActiveJobs: vi.fn(),
        findExplorerCandidates: vi.fn(),
        expireStaleJobs: vi.fn(),
        markJobAsClosed: vi.fn(),
        updateStatus: vi.fn(),
      };
      const mockResolver = {
        resolve: vi.fn(),
        resolveRemoteScope: vi.fn().mockResolvedValue({
          remoteScope: RemoteScope.COUNTRY,
          country: 'DE',
          confidence: 0.9,
          reasoning: 'Payroll compliance in Germany',
        }),
      };

      const collectionService = new JobCollectionService(
        mockSourceManager as any,
        mockJobRepo as any,
        undefined,
        undefined,
        new DeterministicJobClassifier(),
        {
          tryAcquire: vi.fn().mockResolvedValue(true),
          release: vi.fn().mockResolvedValue(true),
          withLock: vi.fn(),
        },
        mockResolver,
      );

      await collectionService.executeCollectionCycle({ force: true });

      expect(mockResolver.resolveRemoteScope).toHaveBeenCalledTimes(1);
      expect(mockJobRepo.upsertJobWithResult).toHaveBeenCalledWith(
        expect.objectContaining({
          remoteScope: RemoteScope.COUNTRY,
          country: 'DE',
        }),
      );
    });
  });
});

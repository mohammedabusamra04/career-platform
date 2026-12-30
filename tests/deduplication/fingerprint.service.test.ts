import { describe, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { FingerprintService } from '../../src/modules/deduplication/fingerprint.service.js';
import { DeduplicationService } from '../../src/modules/deduplication/deduplication.service.js';
import { ListingMergerService } from '../../src/modules/deduplication/listingMerger.service.js';
import { normalizeJob } from '../../src/modules/jobs/job.normalizer.js';
import { JobSourceType, type Job } from '../../src/modules/jobs/job.types.js';
import { runMergePlaceholderDuplicates } from '../../src/scripts/mergePlaceholderDuplicates.js';

describe('TASK-28: Two-Tier Deduplication & Rich Data Merger', () => {
  const service = new FingerprintService();

  const baseJob: Job = {
    title: 'Senior Node.js Developer',
    company: 'Google LLC',
    source: JobSourceType.ARBEITNOW,
    applicationUrl: 'https://google.com/jobs/123?utm_source=linkedin&ref=tracker',
    url: 'https://google.com/jobs/123?utm_source=linkedin&ref=tracker',
    skills: ['Node.js'],
    publicationDate: new Date(),
    scrapedAt: new Date(),
  };

  describe('TASK-28.1: Level 1 SHA-256 Composite Fingerprint Engine', () => {
    describe('Formula Verification', () => {
      it('generates SHA256(canonicalTitle | canonicalCompany | canonicalUrl)', () => {
        const job: Job = {
          title: 'Backend Engineer',
          company: 'Stripe',
          source: JobSourceType.REMOTIVE,
          applicationUrl: 'https://stripe.com/jobs/456',
          url: 'https://stripe.com/jobs/456',
          skills: ['TypeScript'],
          publicationDate: new Date(),
          scrapedAt: new Date(),
        };

        const expectedData = 'backend engineer|stripe|https://stripe.com/jobs/456';
        const expectedHash = createHash('sha256').update(expectedData).digest('hex');

        expect(service.generate(job)).toBe(expectedHash);
        expect(service.generateDeduplicationKey(job)).toBe(expectedHash);
      });
    });

    describe('Acceptance Criteria: Whitespace & Casing Invariance', () => {
      it('produces identical fingerprints regardless of varying whitespace in title, company, or URL', () => {
        const job1: Job = {
          ...baseJob,
          title: '  Senior   Node.js\t Developer \n',
          company: '  Google   LLC  ',
          applicationUrl: ' https://google.com/jobs/123 ',
        };

        const job2: Job = {
          ...baseJob,
          title: 'Senior Node.js Developer',
          company: 'Google LLC',
          applicationUrl: 'https://google.com/jobs/123',
        };

        expect(service.generate(job1)).toBe(service.generate(job2));
      });

      it('produces identical fingerprints regardless of uppercase vs lowercase variations', () => {
        const upperJob: Job = {
          ...baseJob,
          title: 'SENIOR NODE.JS DEVELOPER',
          company: 'GOOGLE LLC',
          applicationUrl: 'HTTPS://GOOGLE.COM/JOBS/123',
        };

        const lowerJob: Job = {
          ...baseJob,
          title: 'senior node.js developer',
          company: 'google llc',
          applicationUrl: 'https://google.com/jobs/123',
        };

        expect(service.generate(upperJob)).toBe(service.generate(lowerJob));
      });
    });

    describe('URL Canonicalization Invariance', () => {
      it('generates identical fingerprints for URLs differing only by tracking parameters', () => {
        const job1 = {
          ...baseJob,
          applicationUrl:
            'https://google.com/jobs/123?utm_source=adzuna&utm_medium=cpc&fbclid=xyz123',
        };
        const job2 = {
          ...baseJob,
          applicationUrl: 'https://www.google.com/jobs/123/?gclid=abc999&ref=jobboard',
        };

        expect(service.generate(job1)).toBe(service.generate(job2));
      });

      it('generates identical fingerprints when functional query parameters appear in different orders', () => {
        const jobOrderA = {
          ...baseJob,
          applicationUrl: 'https://company.com/job?role=backend&id=100&dept=engineering',
        };
        const jobOrderB = {
          ...baseJob,
          applicationUrl: 'https://company.com/job?dept=engineering&id=100&role=backend',
        };

        expect(service.generate(jobOrderA)).toBe(service.generate(jobOrderB));
      });

      it('canonicalizes URLs by removing www, default ports, and hash fragments', () => {
        const raw = 'https://WWW.Example.com:443/jobs/dev/?utm_campaign=winter#application-form';
        const canonical = service.canonicalizeUrl(raw);
        expect(canonical).toBe('https://example.com/jobs/dev');
      });
    });

    describe('Title & Company Canonicalization', () => {
      it('strips common noise tags from job titles', () => {
        expect(service.canonicalizeTitle('Software Engineer (m/f/d)')).toBe('software engineer');
        expect(service.canonicalizeTitle('DevOps Engineer [Remote]')).toBe('devops engineer');
        expect(service.canonicalizeTitle('Backend Developer (Remote) [Urgent]')).toBe(
          'backend developer',
        );
      });

      it('strips common corporate entity suffixes from companies', () => {
        expect(service.canonicalizeCompany('Amazon Inc.')).toBe('amazon');
        expect(service.canonicalizeCompany('Meta Platforms, LLC')).toBe('meta platforms');
        expect(service.canonicalizeCompany('Shopify Ltd.')).toBe('shopify');
        expect(service.canonicalizeCompany('Siemens AG GMBH')).toBe('siemens ag');
        expect(service.canonicalizeCompany('شركة أرامكو السعودية')).toBe('أرامكو السعودية');
      });

      it('handles Arabic job titles and companies cleanly', () => {
        const job1: Job = {
          ...baseJob,
          title: 'مهندس برمجيات خلفية (عن بعد)',
          company: 'شركة التقنية المتقدمة ذ.م.م',
          applicationUrl: 'https://tech.sa/jobs/1',
        };

        const job2: Job = {
          ...baseJob,
          title: '  مهندس برمجيات خلفية  ',
          company: 'التقنية المتقدمة',
          applicationUrl: 'https://tech.sa/jobs/1?utm_source=tanqeeb',
        };

        expect(service.generate(job1)).toBe(service.generate(job2));
      });
    });

    describe('Distinct Job Separation', () => {
      it('produces distinct fingerprints for distinct job titles', () => {
        const jobA = { ...baseJob, title: 'Node.js Developer' };
        const jobB = { ...baseJob, title: 'Python Developer' };

        expect(service.generate(jobA)).not.toBe(service.generate(jobB));
      });

      it('produces distinct fingerprints for different companies', () => {
        const jobA = { ...baseJob, company: 'Google' };
        const jobB = { ...baseJob, company: 'Microsoft' };

        expect(service.generate(jobA)).not.toBe(service.generate(jobB));
      });

      it('produces distinct fingerprints for different job posting URLs', () => {
        const jobA = { ...baseJob, applicationUrl: 'https://company.com/job/1' };
        const jobB = { ...baseJob, applicationUrl: 'https://company.com/job/2' };

        expect(service.generate(jobA)).not.toBe(service.generate(jobB));
      });
    });
  });

  describe('TASK-28.2: Level 2 Cross-Source Semantic Fingerprint Engine', () => {
    describe('Acceptance Criteria: Cross-Source Detection Benchmark', () => {
      it('detects cross-source duplicate between "Senior Backend Engineer" (Source A) and "Sr. Back End Engineer" (Source B)', () => {
        const jobSourceA: Job = {
          title: 'Senior Backend Engineer',
          company: 'Acme Corp',
          source: JobSourceType.ADZUNA,
          applicationUrl: 'https://adzuna.com/jobs/101',
          url: 'https://adzuna.com/jobs/101',
          skills: ['Node.js'],
          publicationDate: new Date(),
          scrapedAt: new Date(),
        };

        const jobSourceB: Job = {
          title: 'Sr. Back End Engineer',
          company: 'Acme Corp',
          source: JobSourceType.REMOTIVE,
          applicationUrl: 'https://remotive.com/jobs/202',
          url: 'https://remotive.com/jobs/202',
          skills: ['Node.js', 'PostgreSQL'],
          publicationDate: new Date(),
          scrapedAt: new Date(),
        };

        // Level 1 differs because URLs and sources are different
        expect(service.generate(jobSourceA)).not.toBe(service.generate(jobSourceB));

        // Level 2 matches because semantic title and company are equivalent
        const semA = service.generateSemanticFingerprint(jobSourceA);
        const semB = service.generateSemanticFingerprint(jobSourceB);

        expect(semA).toBe(semB);
      });

      it('canonicalizes common title variants: Back End -> Backend, Full-Stack -> Full Stack, Sr. -> Senior', () => {
        expect(service.canonicalizeSemanticTitle('Back End Developer')).toBe('backend developer');
        expect(service.canonicalizeSemanticTitle('Back-End Developer')).toBe('backend developer');

        expect(service.canonicalizeSemanticTitle('Full-Stack Engineer')).toBe(
          'full stack engineer',
        );
        expect(service.canonicalizeSemanticTitle('Fullstack Engineer')).toBe('full stack engineer');

        expect(service.canonicalizeSemanticTitle('Sr. Software Engineer')).toBe(
          'senior software engineer',
        );
        expect(service.canonicalizeSemanticTitle('Jr. Frontend Developer')).toBe(
          'junior frontend developer',
        );
        expect(service.canonicalizeSemanticTitle('Mid-Level Python Developer')).toBe(
          'mid python developer',
        );
      });

      it('canonicalizes technical domain variations like Dev-Ops, QA, and ML', () => {
        expect(service.canonicalizeSemanticTitle('Dev-Ops Engineer')).toBe('devops engineer');
        expect(service.canonicalizeSemanticTitle('Quality Assurance Analyst')).toBe('qa analyst');
        expect(service.canonicalizeSemanticTitle('ML Engineer')).toBe('machine learning engineer');
      });

      it('canonicalizes framework names in titles: React.js -> react, Node.js -> node', () => {
        expect(service.canonicalizeSemanticTitle('Senior React.js Developer')).toBe(
          'senior react developer',
        );
        expect(service.canonicalizeSemanticTitle('Senior ReactJS Developer')).toBe(
          'senior react developer',
        );
        expect(service.canonicalizeSemanticTitle('Node.js Backend Developer')).toBe(
          'node backend developer',
        );
      });

      it('detects cross-source duplicates in Arabic with dialect and abbreviation synonyms', () => {
        const arabicA: Job = {
          title: 'مطور واجهات خلفية أول',
          company: 'شركة مسار للتقنية',
          source: JobSourceType.MOSTAQEL,
          applicationUrl: 'https://mostaql.com/job/1',
          url: 'https://mostaql.com/job/1',
          skills: ['PHP'],
          publicationDate: new Date(),
          scrapedAt: new Date(),
        };

        const arabicB: Job = {
          title: 'مطور خلفي سينيور',
          company: 'مسار للتقنية ذ.م.م',
          source: JobSourceType.BAEED,
          applicationUrl: 'https://baeed.com/job/2',
          url: 'https://baeed.com/job/2',
          skills: ['PHP', 'Laravel'],
          publicationDate: new Date(),
          scrapedAt: new Date(),
        };

        const semA = service.generateSemanticFingerprint(arabicA);
        const semB = service.generateSemanticFingerprint(arabicB);

        expect(semA).toBe(semB);
      });

      it('does not merge roles when titles differ semantically', () => {
        const frontend: Job = {
          title: 'Frontend Engineer',
          company: 'Stripe',
          source: JobSourceType.ADZUNA,
          applicationUrl: 'https://adzuna.com/1',
          url: 'https://adzuna.com/1',
          skills: ['React'],
          publicationDate: new Date(),
          scrapedAt: new Date(),
        };

        const backend: Job = {
          title: 'Backend Engineer',
          company: 'Stripe',
          source: JobSourceType.REMOTIVE,
          applicationUrl: 'https://remotive.com/2',
          url: 'https://remotive.com/2',
          skills: ['Node.js'],
          publicationDate: new Date(),
          scrapedAt: new Date(),
        };

        expect(service.generateSemanticFingerprint(frontend)).not.toBe(
          service.generateSemanticFingerprint(backend),
        );
      });
    });
  });

  describe('TASK-74.1: Placeholder Company Deduplication & Identity Anchor', () => {
    it('generates SHA256(canonicalTitle | canonicalUrl) and identical Level 1 keys across three placeholder labels for the same URL', () => {
      const url = 'https://boards.greenhouse.io/acme/jobs/777?utm_source=feed';
      const jobGoto: Job = {
        ...baseJob,
        title: 'Platform Infrastructure Engineer',
        company: 'goto',
        applicationUrl: url,
        url,
      };
      const jobCompany: Job = { ...jobGoto, company: 'Company' };
      const jobDirect: Job = { ...jobGoto, company: 'Direct Employer' };
      const jobDjinni: Job = { ...jobGoto, company: 'Djinni Employer' };

      const fpGoto = service.generate(jobGoto);
      const fpCompany = service.generate(jobCompany);
      const fpDirect = service.generate(jobDirect);
      const fpDjinni = service.generate(jobDjinni);

      const expectedWithoutCompany = createHash('sha256')
        .update('platform infrastructure engineer|https://boards.greenhouse.io/acme/jobs/777')
        .digest('hex');

      expect(fpGoto).toBe(expectedWithoutCompany);
      expect(fpCompany).toBe(fpGoto);
      expect(fpDirect).toBe(fpGoto);
      expect(fpDjinni).toBe(fpGoto);
    });

    it('normalizes Headway title-suffix drift across real and placeholder company labels to one Level 1 key', () => {
      const title = 'Senior Product Designer, Patient Growth @ Headway';
      const url = 'https://jobs.ashbyhq.com/headway/abc-123';
      const runs = ['Headway', 'Direct Employer', 'goto'].map((company) =>
        normalizeJob({
          title,
          company,
          url,
          applicationUrl: url,
        }),
      );

      expect(runs.map((r) => r.company)).toEqual(['Headway', 'Headway', 'Headway']);
      const keys = runs.map((r) => service.generate(r));
      expect(keys[0]).toBe(keys[1]);
      expect(keys[1]).toBe(keys[2]);
    });

    it('produces different Level 1 and Level 2 keys for two real employers with the same generic title', () => {
      const stripe: Job = {
        ...baseJob,
        title: 'Software Engineer',
        company: 'Stripe',
        applicationUrl: 'https://stripe.com/jobs/se',
        url: 'https://stripe.com/jobs/se',
      };
      const vercel: Job = {
        ...baseJob,
        title: 'Software Engineer',
        company: 'Vercel',
        applicationUrl: 'https://vercel.com/jobs/se',
        url: 'https://vercel.com/jobs/se',
      };

      expect(service.generate(stripe)).not.toBe(service.generate(vercel));
      expect(service.generateSemanticFingerprint(stripe)).not.toBe('');
      expect(service.generateSemanticFingerprint(vercel)).not.toBe('');
      expect(service.generateSemanticFingerprint(stripe)).not.toBe(
        service.generateSemanticFingerprint(vercel),
      );
    });

    it('never produces a Level 2 semantic key for placeholder companies and falls back to Level 1 in DeduplicationService', async () => {
      for (const placeholder of [
        'goto',
        'Company',
        'Direct Employer',
        'Djinni Employer',
        'Unknown',
        'N/A',
      ]) {
        expect(
          service.generateSemanticFingerprint({
            ...baseJob,
            title: 'Software Engineer',
            company: placeholder,
          }),
        ).toBe('');
      }

      const dedup = new DeduplicationService(service);
      const genericDifferentJobs: Job[] = [
        {
          ...baseJob,
          title: 'Software Engineer',
          company: 'goto',
          applicationUrl: 'https://company-a.example.com/jobs/1',
          url: 'https://company-a.example.com/jobs/1',
        },
        {
          ...baseJob,
          title: 'Software Engineer',
          company: 'Direct Employer',
          applicationUrl: 'https://company-b.example.com/jobs/2',
          url: 'https://company-b.example.com/jobs/2',
        },
      ];

      const distinctResult = await dedup.deduplicate(genericDifferentJobs);
      expect(distinctResult.uniqueJobs).toHaveLength(2);
      expect(distinctResult.duplicateJobs).toHaveLength(0);

      const sameUrlDriftJobs: Job[] = [
        {
          ...baseJob,
          title: 'Software Engineer',
          company: 'goto',
          applicationUrl: 'https://company-a.example.com/jobs/1',
          url: 'https://company-a.example.com/jobs/1',
        },
        {
          ...baseJob,
          title: 'Software Engineer',
          company: 'Company',
          applicationUrl: 'https://company-a.example.com/jobs/1',
          url: 'https://company-a.example.com/jobs/1',
        },
        {
          ...baseJob,
          title: 'Software Engineer',
          company: 'Direct Employer',
          applicationUrl: 'https://company-a.example.com/jobs/1',
          url: 'https://company-a.example.com/jobs/1',
        },
      ];

      const collapsedResult = await dedup.deduplicate(sameUrlDriftJobs);
      expect(collapsedResult.uniqueJobs).toHaveLength(1);
      expect(collapsedResult.duplicateJobs).toHaveLength(2);
    });

    it('preserves real employer and does not bump publishedAt when merging re-scraped placeholder listings', () => {
      const merger = new ListingMergerService();
      const firstPublished = new Date('2026-12-01T10:00:00Z');
      const rescrapePublished = new Date('2026-12-20T10:00:00Z');

      const existingPlaceholder: Job = {
        ...baseJob,
        source: JobSourceType.GOOGLE_ALERTS,
        company: 'Direct Employer',
        publishedAt: firstPublished,
        publicationDate: firstPublished,
      };
      const incomingReal: Job = {
        ...baseJob,
        source: JobSourceType.GREENHOUSE,
        company: 'Headway',
        publishedAt: rescrapePublished,
        publicationDate: rescrapePublished,
      };

      const mergedUpgraded = merger.mergeJobs(existingPlaceholder, incomingReal);
      expect(mergedUpgraded.company).toBe('Headway');
      expect(mergedUpgraded.publishedAt?.getTime()).toBe(firstPublished.getTime());

      const existingReal: Job = {
        ...baseJob,
        source: JobSourceType.WE_WORK_REMOTELY,
        company: 'Headway',
        publishedAt: firstPublished,
        publicationDate: firstPublished,
      };
      const incomingHigherTierPlaceholder: Job = {
        ...baseJob,
        source: JobSourceType.GREENHOUSE,
        company: 'goto',
        publishedAt: rescrapePublished,
        publicationDate: rescrapePublished,
      };

      const mergedProtected = merger.mergeJobs(existingReal, incomingHigherTierPlaceholder);
      expect(mergedProtected.company).toBe('Headway');
      expect(mergedProtected.publishedAt?.getTime()).toBe(firstPublished.getTime());
    });

    it('runMergePlaceholderDuplicates groups by canonical title + clean URL, defaults to --dry-run, and commits via repository methods', async () => {
      const rows = [
        {
          id: 'job-goto-1',
          deduplicationKey: 'k1',
          semanticKey: '',
          title: 'Senior Product Designer, Patient Growth @ Headway',
          company: 'goto',
          url: 'https://boards.greenhouse.io/headway/jobs/1?utm_source=x',
          publishedAt: new Date('2026-12-01T00:00:00Z'),
          createdAt: new Date('2026-12-01T00:00:00Z'),
        },
        {
          id: 'job-headway',
          deduplicationKey: 'k2',
          semanticKey: 's2',
          title: 'Senior Product Designer, Patient Growth @ Headway',
          company: 'Headway',
          url: 'https://boards.greenhouse.io/headway/jobs/1',
          publishedAt: new Date('2026-12-03T00:00:00Z'),
          createdAt: new Date('2026-12-03T00:00:00Z'),
        },
        {
          id: 'job-direct',
          deduplicationKey: 'k3',
          semanticKey: '',
          title: 'Senior Product Designer, Patient Growth @ Headway',
          company: 'Direct Employer',
          url: 'https://boards.greenhouse.io/headway/jobs/1',
          publishedAt: new Date('2026-12-04T00:00:00Z'),
          createdAt: new Date('2026-12-04T00:00:00Z'),
        },
        {
          id: 'job-generic-other',
          deduplicationKey: 'k4',
          semanticKey: '',
          title: 'Software Engineer',
          company: 'Direct Employer',
          url: 'https://other.example.com/jobs/99',
          publishedAt: new Date('2026-12-05T00:00:00Z'),
          createdAt: new Date('2026-12-05T00:00:00Z'),
        },
      ];

      const mockRepo = {
        findActiveJobs: vi.fn().mockResolvedValue(rows),
        reassignSentJobs: vi.fn().mockResolvedValue(2),
        markJobAsClosed: vi.fn().mockResolvedValue(rows[0]),
      };

      const dryRunSummary = await runMergePlaceholderDuplicates(mockRepo as any, { commit: false });
      expect(dryRunSummary.dryRun).toBe(true);
      expect(dryRunSummary.duplicateGroups).toBe(1);
      expect(dryRunSummary.losersToClose).toBe(2);
      expect(dryRunSummary.groups[0]?.winnerId).toBe('job-headway');
      expect(dryRunSummary.groups[0]?.winnerCompany).toBe('Headway');
      expect(dryRunSummary.groups[0]?.loserIds).toEqual(['job-goto-1', 'job-direct']);
      expect(mockRepo.reassignSentJobs).not.toHaveBeenCalled();
      expect(mockRepo.markJobAsClosed).not.toHaveBeenCalled();

      const commitSummary = await runMergePlaceholderDuplicates(mockRepo as any, { commit: true });
      expect(commitSummary.dryRun).toBe(false);
      expect(commitSummary.movedSentJobs).toBe(2);
      expect(commitSummary.closedJobs).toBe(2);
      expect(mockRepo.reassignSentJobs).toHaveBeenCalledWith(
        ['job-goto-1', 'job-direct'],
        'job-headway',
      );
      expect(mockRepo.markJobAsClosed).toHaveBeenCalledWith('job-goto-1', 'duplicate');
      expect(mockRepo.markJobAsClosed).toHaveBeenCalledWith('job-direct', 'duplicate');
    });
  });
});

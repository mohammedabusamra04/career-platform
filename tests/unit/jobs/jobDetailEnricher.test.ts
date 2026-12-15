import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  JobDetailEnricher,
  WORKER_MAX_HTML_BYTES,
  extractJobPostingDetails,
  fetchHtmlSnippet,
  fetchHtmlStrict,
  hashUrl,
  resolveInitialAnalysisStatus,
  shouldEnrichJob,
} from '../../../src/modules/jobs/jobDetailEnricher.js';
import type { Cache } from '../../../src/cache/cache.interface.js';
import type { Job } from '../../../src/modules/jobs/job.types.js';

describe('JobDetailEnricher', () => {
  let mockCache: {
    get: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
    setNx: ReturnType<typeof vi.fn>;
    del: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockCache = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
      setNx: vi.fn().mockResolvedValue(true),
      del: vi.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('extractJobPostingDetails', () => {
    it('extracts Schema.org JSON-LD JobPosting with HTML cleaning', () => {
      const sampleHtml = `
        <!DOCTYPE html>
        <html>
          <head>
            <script type="application/ld+json">
              {
                "@context": "https://schema.org",
                "@type": "JobPosting",
                "title": "Senior Data Engineer",
                "description": "<p>We are seeking a <strong>Senior Data Engineer</strong> to design scalable pipelines with Python, Spark, and PostgreSQL.</p>",
                "experienceRequirements": "5+ years",
                "jobLocationType": "TELECOMMUTE",
                "applicantLocationRequirements": {
                  "@type": "Country",
                  "name": "Worldwide"
                }
              }
            </script>
          </head>
          <body>
            <div>Short content</div>
          </body>
        </html>
      `;

      const result = extractJobPostingDetails(sampleHtml);
      expect(result).not.toBeNull();
      expect(result?.description).toContain('We are seeking a Senior Data Engineer');
      expect(result?.description).not.toContain('<p>');
      expect(result?.experienceRequirements).toBe('5+ years');
      expect(result?.jobLocationType).toBe('TELECOMMUTE');
      expect(result?.applicantLocationRequirements).toBe('Worldwide');
    });

    it('extracts JobPosting nested in @graph structure', () => {
      const sampleHtml = `
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "Organization",
                "name": "Tech Corp"
              },
              {
                "@type": "JobPosting",
                "title": "Backend Architect",
                "description": "Comprehensive job description for Backend Architect requiring extensive Golang, Kubernetes, and distributed architecture background over 8 years.",
                "experienceRequirements": "Senior"
              }
            ]
          }
        </script>
      `;

      const result = extractJobPostingDetails(sampleHtml);
      expect(result).not.toBeNull();
      expect(result?.description).toContain('Comprehensive job description for Backend Architect');
      expect(result?.experienceRequirements).toBe('Senior');
    });

    it('falls back to DOM selectors when JSON-LD is missing', () => {
      const sampleHtml = `
        <html>
          <body>
            <main>
              <article class="job-description">
                Join our engineering team to build the next-generation analytics platform.
                You will be working with Python, BigQuery, dbt, and modern orchestration frameworks.
                Responsibilities include building robust ETL data models and real-time streaming architectures.
              </article>
            </main>
          </body>
        </html>
      `;

      const result = extractJobPostingDetails(sampleHtml);
      expect(result).not.toBeNull();
      expect(result?.description).toContain(
        'Join our engineering team to build the next-generation analytics platform',
      );
    });

    it('returns null if content is too short or missing', () => {
      const emptyHtml = '<html><body><p>Too short</p></body></html>';
      expect(extractJobPostingDetails(emptyHtml)).toBeNull();
      expect(extractJobPostingDetails('')).toBeNull();
    });
  });

  describe('JobDetailEnricher pipeline & caching', () => {
    it('skips enrichment if job description is already substantial (>= 350 chars)', async () => {
      const longDescription = 'A'.repeat(360);
      const job: Partial<Job> = {
        title: 'Data Engineer',
        url: 'https://example.com/jobs/1',
        description: longDescription,
      };

      const enricher = new JobDetailEnricher(mockCache as unknown as Cache);
      const enriched = await enricher.enrichJob(job);

      expect(enriched.description).toBe(longDescription);
      expect(mockCache.get).not.toHaveBeenCalled();
    });

    it('uses cached enrichment data when available in Redis', async () => {
      const cachedData = {
        description:
          'Cached comprehensive description for data engineer with extensive ETL experience.',
        experienceRequirements: 'Mid',
      };
      mockCache.get.mockResolvedValueOnce(cachedData);

      const job: Partial<Job> = {
        title: 'Data Engineer',
        url: 'https://example.com/jobs/2',
        description: 'Brief text',
      };

      const enricher = new JobDetailEnricher(mockCache as unknown as Cache);
      const enriched = await enricher.enrichJob(job);

      expect(mockCache.get).toHaveBeenCalledWith(`job:enrichment:${hashUrl(job.url!)}`);
      expect(enriched.description).toBe(cachedData.description);
    });

    it('gracefully handles network errors and retains original job description', async () => {
      const job: Partial<Job> = {
        title: 'Data Engineer',
        url: 'https://invalid-non-existent-domain-12345.xyz/job',
        description: 'Original brief description',
      };

      const enricher = new JobDetailEnricher(mockCache as unknown as Cache, {
        timeoutMs: 100,
      });

      const enriched = await enricher.enrichJob(job);
      expect(enriched.description).toBe('Original brief description');
    });

    it('enriches multiple jobs concurrently preserving order', async () => {
      const jobs: Partial<Job>[] = [
        {
          title: 'Job 1',
          url: 'https://example.com/j1',
          description: 'A'.repeat(400), // already long
        },
        {
          title: 'Job 2',
          url: 'https://example.com/j2',
          description: 'Short',
        },
      ];

      mockCache.get.mockImplementation(async (key: string) => {
        if (key.includes(hashUrl('https://example.com/j2'))) {
          return { description: 'Enriched full description for Job 2 from cache' };
        }
        return null;
      });

      const enricher = new JobDetailEnricher(mockCache as unknown as Cache, { concurrency: 2 });
      const enrichedJobs = await enricher.enrichJobs(jobs);

      expect(enrichedJobs.length).toBe(2);
      expect(enrichedJobs[0].description).toBe('A'.repeat(400));
      expect(enrichedJobs[1].description).toBe('Enriched full description for Job 2 from cache');
    });
  });

  describe('TASK-62 Enrichment Trigger Rules & 300KB Extraction', () => {
    it.each([
      'bayt',
      'forasna',
      'jooble',
      'adzuna',
      'tanqeeb',
      'gulftalent',
      'narigulf',
      'akhtaboot',
      'for9a',
      'baeed',
      'jobmatch_palestine',
    ])('triggers enrichment when description < 650 chars on snippet source "%s"', (source) => {
      const snippet500 = 'S'.repeat(500);
      expect(
        shouldEnrichJob({
          source,
          title: 'Backend Engineer',
          company: 'Acme',
          location: 'Remote',
          description: snippet500,
          url: 'https://example.com/jobs/1',
        }),
      ).toBe(true);

      expect(
        resolveInitialAnalysisStatus({
          source,
          title: 'Backend Engineer',
          company: 'Acme',
          location: 'Remote',
          description: snippet500,
          url: 'https://example.com/jobs/1',
        }),
      ).toBe('PENDING');

      const full700 = 'F'.repeat(700);
      expect(
        shouldEnrichJob({
          source,
          title: 'Backend Engineer',
          company: 'Acme',
          location: 'Remote',
          description: full700,
          url: 'https://example.com/jobs/1',
        }),
      ).toBe(false);
    });

    it('triggers enrichment on trailing ellipsis (... or …) even when snippet >= 650 chars', () => {
      expect(
        shouldEnrichJob({
          source: 'adzuna',
          description: `${'A'.repeat(680)}...`,
        }),
      ).toBe(true);

      expect(
        shouldEnrichJob({
          source: 'jooble',
          description: `${'B'.repeat(700)}…`,
        }),
      ).toBe(true);
    });

    it('triggers enrichment on synthetic "at ... in ..." and Baeed fallback descriptions', () => {
      expect(
        shouldEnrichJob({
          source: 'wuzzuf',
          title: 'Senior Backend Engineer',
          company: 'Acme Tech',
          location: 'Cairo, Egypt',
          description: 'Senior Backend Engineer at Acme Tech in Cairo, Egypt',
        }),
      ).toBe(true);

      expect(
        shouldEnrichJob({
          source: 'linkedin',
          title: 'DevOps Engineer',
          company: 'CloudCo',
          location: 'Dubai',
          description: 'DevOps Engineer at CloudCo in Dubai',
        }),
      ).toBe(true);

      expect(
        shouldEnrichJob({
          source: 'baeed',
          title: 'مطور خلفية',
          company: 'شركة',
          description: 'مطور خلفية - وظيفة عن بعد عبر منصة بعيد',
        }),
      ).toBe(true);
    });

    it.each([
      'greenhouse',
      'lever',
      'ashby',
      'remotive',
      'arbeitnow',
      'we_work_remotely',
      'mostaqel',
      'mostaql',
    ])('skips enrichment and marks READY for full-API source "%s"', (source) => {
      expect(
        shouldEnrichJob({
          source,
          title: 'Platform Engineer',
          company: 'FullApiCo',
          description: 'Full API posting description with stack and location details.',
          url: 'https://example.com/jobs/api-1',
        }),
      ).toBe(false);

      expect(
        resolveInitialAnalysisStatus({
          source,
          title: 'Platform Engineer',
          company: 'FullApiCo',
          description: 'Full API posting description with stack and location details.',
          url: 'https://example.com/jobs/api-1',
        }),
      ).toBe('READY');
    });

    it('skips enrichment for Wuzzuf JSON:API and LinkedIn API jobs with complete descriptions', () => {
      const completeDesc =
        'We are hiring a Senior Backend Engineer with 5+ years of Node.js, TypeScript, and PostgreSQL experience. Remote worldwide.';
      expect(
        shouldEnrichJob({
          source: 'wuzzuf',
          title: 'Senior Backend Engineer',
          description: completeDesc,
        }),
      ).toBe(false);
      expect(
        shouldEnrichJob({
          source: 'linkedin',
          title: 'Senior Backend Engineer',
          description: completeDesc,
        }),
      ).toBe(false);
    });

    it('streams HTML up to 300KB to extract JSON-LD JobPosting placed past 40KB and caps oversize bodies', async () => {
      const padding = '<!-- ' + 'X'.repeat(80 * 1024) + ' -->';
      const jsonLd = `
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "JobPosting",
            "title": "Staff Backend Engineer",
            "description": "<p>Build distributed Go and PostgreSQL microservices for global remote engineering teams.</p>",
            "jobLocationType": "TELECOMMUTE"
          }
        </script>
      `;
      const htmlPayload = `<html><head>${padding}${jsonLd}</head><body><main>Short</main></body></html>`;
      const bytes = new TextEncoder().encode(htmlPayload);
      const chunk1 = bytes.subarray(0, 50 * 1024);
      const chunk2 = bytes.subarray(50 * 1024);

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(chunk1);
          controller.enqueue(chunk2);
          controller.close();
        },
      });

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(stream, { status: 200, headers: { 'Content-Type': 'text/html' } }),
      );

      const fetched = await fetchHtmlSnippet('https://example.com/jobs/large');
      expect(fetched.length).toBeGreaterThan(80 * 1024);

      const details = extractJobPostingDetails(fetched);
      expect(details?.description).toContain('Build distributed Go and PostgreSQL microservices');
      expect(details?.jobLocationType).toBe('TELECOMMUTE');

      // Verify strict 300KB cap aborts stream once WORKER_MAX_HTML_BYTES is reached
      const hugeChunk = new Uint8Array(200 * 1024).fill(65); // 'A'
      const cancelSpy = vi.fn();
      let enqueueCount = 0;
      const hugeStream = new ReadableStream<Uint8Array>({
        pull(controller) {
          enqueueCount++;
          if (enqueueCount <= 3) {
            controller.enqueue(hugeChunk);
          } else {
            controller.close();
          }
        },
        cancel() {
          cancelSpy();
        },
      });

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(hugeStream, { status: 200 }),
      );

      const capped = await fetchHtmlStrict('https://example.com/jobs/huge');
      expect(Buffer.byteLength(capped, 'utf-8')).toBe(WORKER_MAX_HTML_BYTES);
      expect(cancelSpy).toHaveBeenCalledTimes(1);
    });

    it('extracts DOM content cleanly after 40KB offset while stripping script/style noise', () => {
      const padding = '<div>' + 'P'.repeat(60 * 1024) + '</div>';
      const html = `
        <html><body>
          ${padding}
          <main>
            <div class="job-description">
              <script>window.__secret = "noise";</script>
              <style>.hidden{display:none}</style>
              We are looking for a DevOps Engineer experienced with Kubernetes, Terraform, AWS, and CI/CD pipelines across remote teams.
            </div>
          </main>
        </body></html>
      `;

      const details = extractJobPostingDetails(html);
      expect(details?.description).toContain('DevOps Engineer experienced with Kubernetes');
      expect(details?.description).not.toContain('window.__secret');
      expect(details?.description).not.toContain('.hidden');
    });

    it('throws in fetchHtmlStrict on HTTP 429 or 500 so the background worker can retry', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response('Too Many Requests', { status: 429 }),
      );

      await expect(fetchHtmlStrict('https://bayt.com/en/job/123')).rejects.toThrow('HTTP 429');
    });
  });
});

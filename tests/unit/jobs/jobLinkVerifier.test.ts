import { describe, it, expect, vi, beforeEach } from 'vitest';
import dns from 'node:dns/promises';
import {
  verifyJobLinkLiveness,
  verifyBatchLinks,
  filterLiveJobs,
  EXPIRED_JOB_REGEX,
  STALE_POSTING_REGEX,
} from '../../../src/modules/jobs/job.linkVerifier.js';
import { PrismaJobRepository } from '../../../src/modules/jobs/repositories/prismaJob.repository.js';
import { runLinkSweep } from '../../../src/scripts/linkSweep.js';
import type { Cache } from '../../../src/cache/cache.interface.js';

describe('JobLinkVerifier (Expired & Stale Link Detection)', () => {
  let mockCache: {
    get: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
    setIfNotExists: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(dns, 'lookup').mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as any);
    mockCache = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
      setIfNotExists: vi.fn().mockResolvedValue(true),
      delete: vi.fn().mockResolvedValue(undefined),
    };
  });

  describe('Regex Matching', () => {
    it('detects various expired/closed job phrases', () => {
      const phrases = [
        'This job has expired and is no longer open.',
        'The job position is no longer available.',
        'This listing was removed by the employer.',
        'We are no longer accepting applications for this role.',
        'The application period has ended.',
        'This position has been filled. Thank you for your interest.',
        'Sorry, job not found in our database.',
      ];

      for (const phrase of phrases) {
        expect(EXPIRED_JOB_REGEX.test(phrase)).toBe(true);
      }
    });

    it('does not falsely trigger expired regex on normal active job descriptions', () => {
      const activeText =
        'As a Senior Backend Engineer, you will design scalable APIs. Apply now before the job closes.';
      expect(EXPIRED_JOB_REGEX.test(activeText)).toBe(false);
    });

    it('detects stale postings older than months/years', () => {
      const stalePhrases = [
        'Posted almost 2 years ago',
        'Posted 2 years ago on Career',
        'posted 1 year ago',
        'Posted 3 months ago',
        'Posted 11 months ago',
      ];

      for (const phrase of stalePhrases) {
        expect(STALE_POSTING_REGEX.test(phrase)).toBe(true);
      }
    });

    it('does not falsely trigger stale regex on recent job postings', () => {
      const freshPhrases = [
        'Posted 2 days ago',
        'Posted 1 hour ago',
        'Posted 3 weeks ago',
        'Posted yesterday',
      ];

      for (const phrase of freshPhrases) {
        expect(STALE_POSTING_REGEX.test(phrase)).toBe(false);
      }
    });
  });

  describe('verifyJobLinkLiveness', () => {
    it('maps HTTP 410 Gone and HTTP 404 Not Found to DEAD', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 410,
        ok: false,
      });

      const result410 = await verifyJobLinkLiveness('https://euremotejobs.com/job/123');
      expect(result410.isAlive).toBe(false);
      expect((result410 as any).status).toBe('DEAD');
      expect(result410.statusCode).toBe(410);
      expect(result410.reason).toContain('410');

      global.fetch = vi.fn().mockResolvedValue({
        status: 404,
        ok: false,
      });

      const result404 = await verifyJobLinkLiveness('https://example.com/job/missing');
      expect(result404.isAlive).toBe(false);
      expect((result404 as any).status).toBe('DEAD');
      expect(result404.statusCode).toBe(404);
    });

    it('treats HTTP 504 Gateway Timeout and 502 Bad Gateway as UNVERIFIED (not DEAD)', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 504,
        ok: false,
      });

      const result504 = await verifyJobLinkLiveness('https://tanqeeb.com/jobs/transient-504');
      expect(result504.isAlive).toBe(true);
      expect(result504.inconclusive).toBe(true);
      expect((result504 as any).status).toBe('UNVERIFIED');
      expect(result504.statusCode).toBe(504);

      global.fetch = vi.fn().mockResolvedValue({
        status: 502,
        ok: false,
      });

      const result502 = await verifyJobLinkLiveness('https://example.com/job/502');
      expect(result502.isAlive).toBe(true);
      expect(result502.inconclusive).toBe(true);
      expect((result502 as any).status).toBe('UNVERIFIED');
      expect(result502.statusCode).toBe(502);
    });

    it('maps closed-posting soft-404 pages to DEAD', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        text: async () => `
          <html>
            <body>
              <div class="banner">
                <h1>This Job Has Expired</h1>
                <p>Browse other remote backend jobs.</p>
              </div>
            </body>
          </html>
        `,
      });

      const result = await verifyJobLinkLiveness('https://dailyremote.com/job/expired-post');

      expect(result.isAlive).toBe(false);
      expect((result as any).status).toBe('DEAD');
      expect(result.reason).toContain('Expired/closed job posting');
    });

    it('rejects soft-404 pages containing "The job position is no longer available"', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        text: async () => `
          <div>The job position is no longer available on our portal.</div>
        `,
      });

      const result = await verifyJobLinkLiveness('https://example.com/job/closed');

      expect(result.isAlive).toBe(false);
      expect((result as any).status).toBe('DEAD');
      expect(result.reason).toContain('Expired/closed job posting');
    });

    it('rejects stale postings containing "Posted almost 2 years ago" (e.g. career.io)', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        text: async () => `
          <div class="job-meta">
            <span>Posted almost 2 years ago</span>
            <span>Remote Worldwide</span>
          </div>
        `,
      });

      const result = await verifyJobLinkLiveness('https://career.io/job/remote-backend-developer');

      expect(result.isAlive).toBe(false);
      expect(result.reason).toContain('Stale job age');
    });

    it('maps HTTP 403 (including WAF / Access Denied block pages) to UNVERIFIED', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 403,
        ok: false,
        text: async () => `
          <html>
            <head><title>Access Denied</title></head>
            <body>
              <h1>403 Forbidden</h1>
              <p>You don't have permission to access on this server. Reference #18.edgesuite.net</p>
            </body>
          </html>
        `,
      });

      const result = await verifyJobLinkLiveness('https://totaljobs.com/job/waf-blocked');

      expect(result.isAlive).toBe(true);
      expect(result.inconclusive).toBe(true);
      expect((result as any).status).toBe('UNVERIFIED');
      expect(result.statusCode).toBe(403);
    });

    it('maps HTTP 429 rate-limit responses to UNVERIFIED', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 429,
        ok: false,
        text: async () => '<html><body>Too Many Requests</body></html>',
      });

      const result = await verifyJobLinkLiveness('https://rate-limited.example.com/job/1');

      expect(result.isAlive).toBe(true);
      expect(result.inconclusive).toBe(true);
      expect((result as any).status).toBe('UNVERIFIED');
      expect(result.statusCode).toBe(429);
    });

    it('maps WAF / Cloudflare challenge bodies on 200 or 202 to UNVERIFIED', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        text: async () => `
          <html>
            <head><title>Just a moment...</title></head>
            <body>
              <div id="cf-wrapper">Enable JavaScript and cookies to continue</div>
              <script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script>
            </body>
          </html>
        `,
      });

      const cfResult = await verifyJobLinkLiveness('https://cloudflare-protected.example.com/job');
      expect(cfResult.isAlive).toBe(true);
      expect(cfResult.inconclusive).toBe(true);
      expect((cfResult as any).status).toBe('UNVERIFIED');

      global.fetch = vi.fn().mockResolvedValue({
        status: 202,
        ok: false,
        text: async () => '<script>window.awsWafCookieDomainList = [];</script>',
      });

      const awsWafResult = await verifyJobLinkLiveness('https://awswaf.example.com/job');
      expect(awsWafResult.isAlive).toBe(true);
      expect(awsWafResult.inconclusive).toBe(true);
      expect((awsWafResult as any).status).toBe('UNVERIFIED');
    });

    it('rejects structural soft-404 when closure stem is in <title> (e.g. Workable)', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        text: async () => `
          <html>
            <head><title>This job is not available anymore - Acme Corp</title></head>
            <body>
              <div>Explore other opportunities at Acme</div>
            </body>
          </html>
        `,
      });

      const result = await verifyJobLinkLiveness('https://jobs.workable.com/view/123');

      expect(result.isAlive).toBe(false);
      expect((result as any).status).toBe('DEAD');
      expect(result.reason).toContain('heading closure stem');
    });

    it('rejects structural soft-404 when closure stem is in <h1> or <h2>', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        text: async () => `
          <html>
            <body>
              <h1>Position Filled</h1>
              <p>This vacancy is no longer accepting applicants.</p>
            </body>
          </html>
        `,
      });

      const result = await verifyJobLinkLiveness('https://reed.co.uk/jobs/closed-job');

      expect(result.isAlive).toBe(false);
      expect((result as any).status).toBe('DEAD');
      expect(result.reason).toContain('heading closure stem');
    });

    it('gracefully keeps job on HTTP 403 generic block without WAF signals (UNVERIFIED)', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 403,
        ok: false,
        text: async () =>
          `<html><body>Generic enterprise gate without block signature</body></html>`,
      });

      const result = await verifyJobLinkLiveness('https://protected-site.com/job');

      expect(result.isAlive).toBe(true);
      expect(result.inconclusive).toBe(true);
      expect((result as any).status).toBe('UNVERIFIED');
      expect(result.statusCode).toBe(403);
    });

    it('refuses direct private, loopback, link-local, credentialed, and non-http(s) URLs without calling fetch', async () => {
      const fetchMock = vi.fn();
      global.fetch = fetchMock;

      const unsafeUrls = [
        'http://127.0.0.1/admin',
        'http://10.0.0.5/secret',
        'http://172.16.0.10/internal',
        'http://192.168.1.1/router',
        'http://169.254.169.254/latest/meta-data/',
        'http://[::1]/admin',
        'http://[fe80::1]/meta',
        'http://user:pass@example.com/job',
        'file:///etc/passwd',
      ];

      for (const unsafeUrl of unsafeUrls) {
        const result = await verifyJobLinkLiveness(unsafeUrl);
        expect(result.isAlive).toBe(false);
      }

      // Hostname resolving to a private IP via DNS is also refused before fetch
      vi.spyOn(dns, 'lookup').mockResolvedValueOnce([{ address: '10.0.0.5', family: 4 }] as any);
      const dnsPrivateResult = await verifyJobLinkLiveness('https://rebind.example.com/job');
      expect(dnsPrivateResult.isAlive).toBe(false);

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses a redirect from a public URL to 169.254.169.254 (link-local metadata)', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce({
        status: 302,
        ok: false,
        headers: new Headers({ location: 'http://169.254.169.254/latest/meta-data/' }),
      });
      global.fetch = fetchMock;

      const result = await verifyJobLinkLiveness('https://public-redirector.example.com/job/1');

      expect(result.isAlive).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://public-redirector.example.com/job/1',
        expect.objectContaining({ redirect: 'manual' }),
      );
    });

    it('refuses a redirect from a public URL to 10.0.0.5 (RFC1918 private)', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce({
        status: 301,
        ok: false,
        headers: new Headers({ location: 'http://10.0.0.5/internal-panel' }),
      });
      global.fetch = fetchMock;

      const result = await verifyJobLinkLiveness('https://public-redirector.example.com/job/2');

      expect(result.isAlive).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://public-redirector.example.com/job/2',
        expect.objectContaining({ redirect: 'manual' }),
      );
    });

    it('follows safe public redirects manually with bounded hops', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          status: 302,
          ok: false,
          headers: new Headers({ location: 'https://boards.example.com/role/42' }),
        })
        .mockResolvedValueOnce({
          status: 200,
          ok: true,
          headers: new Headers(),
          text: async () => '<html><body><h1>Senior Engineer</h1><p>Apply now</p></body></html>',
        });
      global.fetch = fetchMock;

      const result = await verifyJobLinkLiveness('https://short.example.com/j/42');

      expect(result.isAlive).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock).toHaveBeenNthCalledWith(
        1,
        'https://short.example.com/j/42',
        expect.objectContaining({ redirect: 'manual' }),
      );
      expect(fetchMock).toHaveBeenNthCalledWith(
        2,
        'https://boards.example.com/role/42',
        expect.objectContaining({ redirect: 'manual' }),
      );
    });

    it('rejects Adzuna generic search fallback pages when ad has expired', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        url: 'https://www.adzuna.co.uk/jobs/search?q=Data+Analyst',
        text: async () => `
          <html>
            <head><title>Adzuna Jobs Search</title></head>
            <body>
              <h1>Search jobs on Adzuna</h1>
            </body>
          </html>
        `,
      });

      const result = await verifyJobLinkLiveness(
        'https://www.adzuna.co.uk/jobs/land/ad/5973010751?se=abc',
      );

      expect(result.isAlive).toBe(false);
      expect(result.reason).toContain('Aggregator search fallback page detected');
    });

    it('rejects Adzuna tracking URLs that time out / drop connection', async () => {
      global.fetch = vi
        .fn()
        .mockRejectedValue(new Error('Connect Timeout Error (UND_ERR_CONNECT_TIMEOUT)'));

      const result = await verifyJobLinkLiveness(
        'https://www.adzuna.co.uk/jobs/land/ad/5973010751?se=xyz',
      );

      expect(result.isAlive).toBe(false);
      expect(result.reason).toContain('Aggregator link unreachable or timed out');
    });

    it('gracefully keeps job on network timeout / fetch exception (inconclusive)', async () => {
      global.fetch = vi
        .fn()
        .mockRejectedValue(new Error('The operation was aborted due to timeout'));

      const result = await verifyJobLinkLiveness('https://slow-server.com/job');

      expect(result.isAlive).toBe(true);
      expect(result.inconclusive).toBe(true);
      expect(result.reason).toContain('timeout');
    });

    it('uses Redis cache to avoid duplicate probes', async () => {
      mockCache.get.mockResolvedValue({
        isAlive: false,
        reason: 'Cached expired status',
      });

      const fetchMock = vi.fn();
      global.fetch = fetchMock;

      const result = await verifyJobLinkLiveness(
        'https://example.com/cached-job',
        mockCache as unknown as Cache,
      );

      expect(result.isAlive).toBe(false);
      expect(result.reason).toBe('Cached expired status');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('stores definitive results in Redis cache with 24h TTL', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 410,
        ok: false,
      });

      await verifyJobLinkLiveness(
        'https://euremotejobs.com/job/410-test',
        mockCache as unknown as Cache,
      );

      expect(mockCache.set).toHaveBeenCalledWith(
        expect.stringContaining('link:liveness:'),
        expect.objectContaining({ isAlive: false, statusCode: 410 }),
        86400,
      );
    });
  });

  describe('filterLiveJobs', () => {
    it('filters out dead and expired jobs while retaining active and inconclusive ones', async () => {
      const jobs = [
        { title: 'Alive Job', url: 'https://example.com/alive' },
        { title: '410 Dead Job', url: 'https://euremotejobs.com/job/dead' },
        { title: 'Expired Job', url: 'https://dailyremote.com/job/expired' },
        { title: 'Timeout Job', url: 'https://timeout.com/job' },
      ];

      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('dead')) {
          return Promise.resolve({ status: 410, ok: false });
        }
        if (url.includes('expired')) {
          return Promise.resolve({
            status: 200,
            ok: true,
            text: async () => '<h1>This Job Has Expired</h1>',
          });
        }
        if (url.includes('timeout')) {
          return Promise.reject(new Error('Timeout'));
        }
        return Promise.resolve({
          status: 200,
          ok: true,
          text: async () => '<main>We are actively hiring!</main>',
        });
      });

      const filtered = await filterLiveJobs(jobs, mockCache as unknown as Cache, 2);

      expect(filtered).toHaveLength(2);
      expect(filtered.map((j) => j.title)).toEqual(['Alive Job', 'Timeout Job']);
    });
  });

  describe('TASK-75.1: Daily Dead-Link Sweep Verdicts, Batch Limits & Repository Persistence (#317)', () => {
    it('maps 200 -> LIVE, 404/410/closed-body/?not_found=true -> DEAD, and 403/429 -> UNVERIFIED with backoffRecommended', async () => {
      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/live')) {
          return Promise.resolve({
            status: 200,
            ok: true,
            url,
            text: async () =>
              '<html><body><h1>Senior Engineer</h1><p>Apply below.</p></body></html>',
          });
        }
        if (url.includes('/not-found-404')) {
          return Promise.resolve({ status: 404, ok: false, url });
        }
        if (url.includes('/gone-410')) {
          return Promise.resolve({ status: 410, ok: false, url });
        }
        if (url.includes('/soft-closed')) {
          return Promise.resolve({
            status: 200,
            ok: true,
            url,
            text: async () => '<div>No longer accepting applications for this role.</div>',
          });
        }
        if (url.includes('/workable-closed')) {
          return Promise.resolve({
            status: 200,
            ok: true,
            url: 'https://apply.workable.com/acme/?not_found=true',
            text: async () => '<div>Role</div>',
          });
        }
        if (url.includes('/forbidden-403')) {
          return Promise.resolve({
            status: 403,
            ok: false,
            url,
            text: async () => '<h1>403 Forbidden</h1>',
          });
        }
        if (url.includes('/rate-limited-429')) {
          return Promise.resolve({
            status: 429,
            ok: false,
            url,
            text: async () => 'Too many requests',
          });
        }
        return Promise.resolve({ status: 200, ok: true, url, text: async () => 'ok' });
      });

      const candidates = [
        { id: 'j-live', url: 'https://example.com/live' },
        { id: 'j-404', url: 'https://example.com/not-found-404' },
        { id: 'j-410', url: 'https://example.com/gone-410' },
        { id: 'j-soft', url: 'https://example.com/soft-closed' },
        { id: 'j-workable', url: 'https://apply.workable.com/acme/j/123' },
        { id: 'j-403', url: 'https://protected.example.com/forbidden-403' },
        { id: 'j-429', url: 'https://protected.example.com/rate-limited-429' },
      ];
      // Override workable URL trigger explicitly
      candidates[4]!.url = 'https://example.com/workable-closed';

      const verdicts = await verifyBatchLinks(candidates, {
        cache: mockCache as unknown as Cache,
        backoffMs: 0,
      });

      const byId = new Map(verdicts.map((v) => [v.jobId, v]));
      expect(byId.get('j-live')?.linkStatus).toBe('LIVE');
      expect(byId.get('j-live')?.backoffRecommended).toBe(false);

      expect(byId.get('j-404')?.linkStatus).toBe('DEAD');
      expect(byId.get('j-410')?.linkStatus).toBe('DEAD');
      expect(byId.get('j-soft')?.linkStatus).toBe('DEAD');
      expect(byId.get('j-workable')?.linkStatus).toBe('DEAD');

      expect(byId.get('j-403')?.linkStatus).toBe('UNVERIFIED');
      expect(byId.get('j-403')?.backoffRecommended).toBe(true);
      expect(byId.get('j-429')?.linkStatus).toBe('UNVERIFIED');
      expect(byId.get('j-429')?.backoffRecommended).toBe(true);
    });

    it('respects batch limit in verifyBatchLinks and skips remaining candidates', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        text: async () => '<main>Open Engineer Position</main>',
      });
      global.fetch = fetchMock;

      const candidates = [
        { id: 'b1', url: 'https://example.com/1' },
        { id: 'b2', url: 'https://example.com/2' },
        { id: 'b3', url: 'https://example.com/3' },
      ];

      const verdicts = await verifyBatchLinks(candidates, { limit: 2, backoffMs: 0 });
      expect(verdicts).toHaveLength(2);
      expect(verdicts.map((v) => v.jobId)).toEqual(['b1', 'b2']);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('repository reads ACTIVE jobs ordered linkCheckedAt nulls first and persists DEAD as EXPIRED without expiring UNVERIFIED', async () => {
      const now = new Date('2026-12-30T12:00:00Z');
      const since = new Date('2026-11-30T12:00:00Z');
      const staleBefore = new Date('2026-12-29T12:00:00Z');

      const txMock = {
        job: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
      };
      const dbMock = {
        job: {
          findMany: vi.fn().mockResolvedValue([]),
        },
        $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      };

      const repo = new PrismaJobRepository(dbMock as any);

      await repo.findActiveJobsForLinkSweep({ since, staleBefore, limit: 50 });
      expect(dbMock.job.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: 'ACTIVE',
            publishedAt: { gte: since },
            OR: [{ linkCheckedAt: null }, { linkCheckedAt: { lt: staleBefore } }],
          }),
          orderBy: expect.arrayContaining([{ linkCheckedAt: { sort: 'asc', nulls: 'first' } }]),
          take: 50,
        }),
      );

      const persisted = await repo.recordLinkVerificationResults([
        { jobId: 'dead-1', linkStatus: 'DEAD', checkedAt: now },
        { jobId: 'live-1', linkStatus: 'LIVE', checkedAt: now },
        { jobId: 'unverified-403', linkStatus: 'UNVERIFIED', checkedAt: now },
      ]);

      expect(persisted.updated).toBe(3);
      expect(persisted.expired).toBe(1);
      expect(txMock.job.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['dead-1'] } },
        data: { linkStatus: 'DEAD', linkCheckedAt: now, status: 'EXPIRED' },
      });
      expect(txMock.job.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['live-1'] } },
        data: { linkStatus: 'LIVE', linkCheckedAt: now },
      });
      expect(txMock.job.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['unverified-403'] } },
        data: { linkStatus: 'UNVERIFIED', linkCheckedAt: now },
      });
    });

    it('runLinkSweep respects --dry-run and persists non-dry-run verdicts via repository', async () => {
      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('404')) {
          return Promise.resolve({ status: 404, ok: false });
        }
        return Promise.resolve({
          status: 200,
          ok: true,
          text: async () => '<p>Active Software Role</p>',
        });
      });

      const mockRepo = {
        findActiveJobsForLinkSweep: vi.fn().mockResolvedValue([
          { id: 's1', title: 'Dead Role', url: 'https://example.com/404' },
          { id: 's2', title: 'Live Role', url: 'https://example.com/ok' },
        ]),
        recordLinkVerificationResults: vi.fn().mockResolvedValue({ updated: 2, expired: 1 }),
      };

      const drySummary = await runLinkSweep(mockRepo as any, { limit: 10, dryRun: true });
      expect(drySummary.dryRun).toBe(true);
      expect(drySummary.scanned).toBe(2);
      expect(drySummary.dead).toBe(1);
      expect(drySummary.live).toBe(1);
      expect(mockRepo.recordLinkVerificationResults).not.toHaveBeenCalled();

      const commitSummary = await runLinkSweep(mockRepo as any, { limit: 10, dryRun: false });
      expect(commitSummary.dryRun).toBe(false);
      expect(commitSummary.expired).toBe(1);
      expect(mockRepo.recordLinkVerificationResults).toHaveBeenCalledTimes(1);
    });
  });
});

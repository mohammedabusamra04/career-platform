import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BrightGazaJobSource } from '../../../src/modules/jobs/sources/regionalMena/brightGaza.source.js';
import { GGatewayJobSource } from '../../../src/modules/jobs/sources/regionalMena/ggateway.source.js';
import { TabbyJobSource } from '../../../src/modules/jobs/sources/regionalMena/tabby.source.js';
import { YabneeJobSource } from '../../../src/modules/jobs/sources/regionalMena/yabnee.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';

describe('TASK-63 Palestine & Arab/MENA Sources', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('BrightGazaJobSource', () => {
    it('extracts Palestinian remote tech roles and ignores /jobs/post navigation links', async () => {
      const html = `
        <a href="/en/jobs/post">Post a job</a>
        <div class="job-card">
          <h3><a href="/en/jobs/145">Remote Fullstack Laravel Developer</a></h3>
          <span class="company-name">Gaza Dev Studio</span>
          <span class="location">Gaza, Palestine</span>
        </div>
      `;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => html,
      });

      const source = new BrightGazaJobSource();
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.BRIGHT_GAZA);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Remote Fullstack Laravel Developer',
        company: 'Gaza Dev Studio',
        country: 'PS',
        remote: true,
        url: 'https://brightgaza.com/en/jobs/145',
      });
    });
  });

  describe('GGatewayJobSource', () => {
    it('extracts Palestinian remote tech opportunities from GGateway Arabic careers page', async () => {
      const html = `
        <article class="opportunity-card">
          <h3><a href="/careers/flutter-remote-2026">مطور تطبيقات Flutter عن بعد</a></h3>
          <span class="company">GGateway Partner</span>
          <span class="location">غزة، فلسطين</span>
        </article>
      `;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => html,
      });

      const source = new GGatewayJobSource();
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.GGATEWAY);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'مطور تطبيقات Flutter عن بعد',
        country: 'PS',
        remote: true,
        url: 'https://ggateway.tech/careers/flutter-remote-2026',
      });
    });
  });

  describe('TabbyJobSource', () => {
    it('collects Tabby tech, infrastructure, and data openings across Remote, Hybrid, and On-site while excluding non-tech', async () => {
      const html = `
        <div class="job-card">
          <h3><a href="/en-AE/careers/1">Senior Data Infrastructure Engineer</a></h3>
          <span class="department">Data & Infrastructure</span>
          <span class="location">Remote (MENA)</span>
        </div>
        <div class="job-card">
          <h3><a href="/en-AE/careers/2">Field Sales Representative</a></h3>
          <span class="department">Sales</span>
          <span class="location">Dubai, On-site</span>
        </div>
        <div class="job-card">
          <h3><a href="/en-AE/careers/3">Office Backend Engineer</a></h3>
          <span class="department">Engineering</span>
          <span class="location">Riyadh, On-site</span>
        </div>
        <div class="job-card">
          <h3><a href="/en-AE/careers/4">Mobile iOS Engineer</a></h3>
          <span class="department">Engineering</span>
          <span class="location">Dubai, Hybrid</span>
        </div>
      `;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => html,
      });

      const source = new TabbyJobSource();
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.TABBY);
      expect(jobs).toHaveLength(3);
      expect(jobs[0]).toMatchObject({
        title: 'Senior Data Infrastructure Engineer',
        company: 'Tabby',
        remote: true,
        workType: 'remote',
      });
      expect(jobs[1]).toMatchObject({
        title: 'Office Backend Engineer',
        workType: 'on-site',
      });
      expect(jobs[2]).toMatchObject({
        title: 'Mobile iOS Engineer',
        workType: 'hybrid',
      });
    });
  });

  describe('YabneeJobSource', () => {
    it('scrapes root and /companies/salla pages and prioritizes Remote Gulf/MENA roles first', async () => {
      const rootHtml = `
        <div class="job-card">
          <h3><a href="/jobs/onsite-riyadh">Backend Engineer</a></h3>
          <span class="company">GulfCorp</span>
          <span class="location">Riyadh, Saudi Arabia</span>
        </div>
      `;
      const sallaHtml = `
        <div class="job-card">
          <h3><a href="/jobs/salla-remote-go">Senior Go Engineer (Remote)</a></h3>
          <span class="location">Remote - Saudi Arabia / MENA</span>
        </div>
      `;

      global.fetch = vi.fn().mockImplementation(async (url: string) => ({
        ok: true,
        text: async () => (String(url).includes('/companies/salla') ? sallaHtml : rootHtml),
      }));

      const source = new YabneeJobSource();
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.YABNEE);
      expect(jobs).toHaveLength(2);
      expect(jobs[0].title).toBe('Senior Go Engineer (Remote)');
      expect(jobs[0].company).toBe('Salla');
      expect(jobs[0].remote).toBe(true);
    });
  });
});

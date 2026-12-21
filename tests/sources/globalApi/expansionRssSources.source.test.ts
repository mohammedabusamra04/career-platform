import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RemoteFirstJobsJobSource } from '../../../src/modules/jobs/sources/globalApi/remoteFirstJobs.source.js';
import { DjinniJobSource } from '../../../src/modules/jobs/sources/globalApi/djinni.source.js';
import { RemoteYeahJobSource } from '../../../src/modules/jobs/sources/globalApi/remoteYeah.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';
import { WorkType } from '../../../src/shared/types/job.js';

describe('Expansion RSS Sources (RemoteFirstJobs & Djinni)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('RemoteFirstJobsJobSource', () => {
    it('parses valid tech roles while rejecting non-tech, closed, CTA noise, and US-only listings', async () => {
      const nowIso = new Date().toUTCString();
      const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0"><channel><title>Remote First Jobs</title>
          <item>
            <title>Senior Backend Engineer at Acme</title>
            <link>https://remotefirstjobs.com/jobs/senior-backend-1</link>
            <description>Build APIs with Node.js and TypeScript. Remote worldwide.</description>
            <pubDate>${nowIso}</pubDate>
            <category>Engineering</category>
          </item>
          <item>
            <title>Product Manager at Beta</title>
            <link>https://remotefirstjobs.com/jobs/pm-1</link>
            <description>Own roadmap and stakeholders.</description>
            <pubDate>${nowIso}</pubDate>
            <category>Management</category>
          </item>
          <item>
            <title>Frontend Engineer at Gamma</title>
            <link>https://remotefirstjobs.com/jobs/fe-closed</link>
            <description>Closed Nov 12, 2026. No longer accepting applications.</description>
            <pubDate>${nowIso}</pubDate>
            <category>Engineering</category>
          </item>
          <item>
            <title>Apply Now</title>
            <link>https://remotefirstjobs.com/jobs/cta</link>
            <description>Software Engineer</description>
            <pubDate>${nowIso}</pubDate>
          </item>
          <item>
            <title>Backend Engineer at UsCorp</title>
            <link>https://remotefirstjobs.com/jobs/us-only</link>
            <description>US Only role</description>
            <location>United States Only</location>
            <pubDate>${nowIso}</pubDate>
            <category>Engineering</category>
          </item>
        </channel></rss>`;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => rssXml,
      });

      const source = new RemoteFirstJobsJobSource([
        'https://remotefirstjobs.com/rss/jobs/software-development.rss',
      ]);
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.REMOTE_FIRST_JOBS);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Senior Backend Engineer',
        company: 'Acme',
        remote: true,
        workType: WorkType.REMOTE,
        url: 'https://remotefirstjobs.com/jobs/senior-backend-1',
      });
    });
  });

  describe('DjinniJobSource', () => {
    it('keeps eligible remote tech jobs and rejects non-tech and Ukraine/Poland-only postings', async () => {
      const nowIso = new Date().toUTCString();
      const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0"><channel><title>Djinni</title>
          <item>
            <title>Senior Node.js Backend Engineer</title>
            <link>https://djinni.co/jobs/101-node-backend/</link>
            <description>Full Remote Worldwide. TypeScript, PostgreSQL, Redis.</description>
            <pubDate>${nowIso}</pubDate>
            <category>Node.js</category>
          </item>
          <item>
            <title>Community Marketing Specialist</title>
            <link>https://djinni.co/jobs/102-marketing/</link>
            <description>Full Remote Worldwide. Social media outreach.</description>
            <pubDate>${nowIso}</pubDate>
            <category>Marketing</category>
          </item>
          <item>
            <title>DevOps Engineer</title>
            <link>https://djinni.co/jobs/103-devops-ua/</link>
            <description>Remote from Ukraine or Poland. AWS and Kubernetes.</description>
            <pubDate>${nowIso}</pubDate>
            <category>DevOps</category>
          </item>
        </channel></rss>`;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => rssXml,
      });

      const source = new DjinniJobSource([
        'https://djinni.co/jobs/rss/?region=europe&primary_keyword=Node.js',
      ]);
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.DJINNI);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Senior Node.js Backend Engineer',
        remote: true,
        workType: WorkType.REMOTE,
        url: 'https://djinni.co/jobs/101-node-backend/',
      });
    });

    it('accepts language/framework category tags (Node.js, Python, Flutter, Fullstack, .NET) when title is technical', async () => {
      const nowIso = new Date().toUTCString();
      const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0"><channel><title>Djinni</title>
          <item>
            <title>Node.js Tech Lead</title>
            <link>https://djinni.co/jobs/201-node/</link>
            <description>Full Remote Worldwide.</description>
            <pubDate>${nowIso}</pubDate>
            <category>Node.js</category>
          </item>
          <item>
            <title>Python Developer</title>
            <link>https://djinni.co/jobs/202-python/</link>
            <description>Full Remote Worldwide.</description>
            <pubDate>${nowIso}</pubDate>
            <category>Python</category>
          </item>
          <item>
            <title>Flutter Mobile Engineer</title>
            <link>https://djinni.co/jobs/203-flutter/</link>
            <description>Full Remote Worldwide.</description>
            <pubDate>${nowIso}</pubDate>
            <category>Flutter</category>
          </item>
          <item>
            <title>Fullstack Engineer</title>
            <link>https://djinni.co/jobs/204-fullstack/</link>
            <description>Full Remote Worldwide.</description>
            <pubDate>${nowIso}</pubDate>
            <category>Fullstack</category>
          </item>
          <item>
            <title>Senior .NET Engineer</title>
            <link>https://djinni.co/jobs/205-dotnet/</link>
            <description>Full Remote Worldwide.</description>
            <pubDate>${nowIso}</pubDate>
            <category>.NET</category>
          </item>
          <item>
            <title>Node.js Sales Manager</title>
            <link>https://djinni.co/jobs/206-sales/</link>
            <description>Full Remote Worldwide.</description>
            <pubDate>${nowIso}</pubDate>
            <category>Node.js</category>
          </item>
        </channel></rss>`;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => rssXml,
      });

      const source = new DjinniJobSource([
        'https://djinni.co/jobs/rss/?region=europe&primary_keyword=Node.js',
      ]);
      const jobs = await source.fetchJobs();

      expect(jobs.map((j) => j.title)).toEqual([
        'Node.js Tech Lead',
        'Python Developer',
        'Flutter Mobile Engineer',
        'Fullstack Engineer',
        'Senior .NET Engineer',
      ]);
    });
  });

  describe('RemoteYeahJobSource', () => {
    it('keeps valid global remote engineering roles and rejects Remote US / non-tech postings', async () => {
      const nowIso = new Date().toUTCString();
      const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0"><channel><title>RemoteYeah</title>
          <item>
            <title>Full-Stack Engineer at CloudCo</title>
            <link>https://remoteyeah.com/jobs/fs-1</link>
            <description>TypeScript, React, Node.js. Worldwide remote.</description>
            <pubDate>${nowIso}</pubDate>
            <category>Engineering</category>
          </item>
          <item>
            <title>CUDA Kernel Engineer (Remote US) at ChipCo</title>
            <link>https://remoteyeah.com/jobs/cuda-us</link>
            <description>Remote US only.</description>
            <pubDate>${nowIso}</pubDate>
            <category>Engineering</category>
          </item>
          <item>
            <title>HR Specialist at PeopleCo</title>
            <link>https://remoteyeah.com/jobs/hr-1</link>
            <description>Recruiting and onboarding.</description>
            <pubDate>${nowIso}</pubDate>
            <category>HR</category>
          </item>
        </channel></rss>`;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => rssXml,
      });

      const source = new RemoteYeahJobSource(['https://remoteyeah.com/rss.xml']);
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.REMOTE_YEAH);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Full-Stack Engineer',
        company: 'CloudCo',
        remote: true,
        workType: WorkType.REMOTE,
        url: 'https://remoteyeah.com/jobs/fs-1',
      });
    });
  });
});

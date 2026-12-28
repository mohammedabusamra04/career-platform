import { describe, it, expect, vi, beforeEach } from 'vitest';
import { activeJobSources } from '../../src/config/services.js';
import { JobSourceType } from '../../src/modules/jobs/job.types.js';
import { JobSourceRegistry } from '../../src/modules/jobs/sources/jobSource.registry.js';
import {
  ALWAYS_FULL_API_SOURCES,
  SNIPPET_FALLBACK_SOURCES,
} from '../../src/modules/jobs/enrichment/enrichmentTrigger.js';
import {
  OnlyFrontendJobsJobSource,
  RemotelyScaledJobSource,
  CodingJobBoardJobSource,
  JobspressoJobSource,
  RemoteOnlyJobSource,
  DeelCareersJobSource,
  DynamiteJobsJobSource,
  OpenTrainAiJobSource,
  CareerSpotlightJobSource,
  MawahebnaJobSource,
  NeptuneCareersJobSource,
  BuildSaudiJobSource,
} from '../../src/modules/jobs/sources/index.js';
import { WorkType } from '../../src/shared/types/job.js';

describe('Batch 3 Sources & Full Registry Verification', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('registers all Batch 2 and Batch 3 sources in activeJobSources, JobSourceRegistry, and enrichmentTrigger', () => {
    const activeTypes = new Set(activeJobSources.map((s) => s.type));
    const expectedTypes: JobSourceType[] = [
      JobSourceType.RECRUITEE,
      JobSourceType.BREEZY_HR,
      JobSourceType.SMART_RECRUITERS,
      JobSourceType.ONLY_FRONTEND_JOBS,
      JobSourceType.REMOTELY_SCALED,
      JobSourceType.CODING_JOB_BOARD,
      JobSourceType.JOBSPRESSO,
      JobSourceType.REMOTE_ONLY,
      JobSourceType.DEEL_CAREERS,
      JobSourceType.DYNAMITE_JOBS,
      JobSourceType.OPENTRAIN_AI,
      JobSourceType.CAREER_SPOTLIGHT,
      JobSourceType.MAWAHEBNA,
      JobSourceType.NEPTUNE_CAREERS,
      JobSourceType.BUILD_SAUDI,
    ];

    for (const sourceType of expectedTypes) {
      expect(activeTypes.has(sourceType)).toBe(true);
      expect(JobSourceRegistry.formatSourceBadge(sourceType, 'en')).not.toContain('_');
      expect(JobSourceRegistry.formatSourceBadge(sourceType, 'ar')).toContain('المنصة:');
    }

    expect(ALWAYS_FULL_API_SOURCES.has('recruitee')).toBe(true);
    expect(ALWAYS_FULL_API_SOURCES.has('neptune_careers')).toBe(true);
    expect(SNIPPET_FALLBACK_SOURCES.has('breezy_hr')).toBe(true);
    expect(SNIPPET_FALLBACK_SOURCES.has('smart_recruiters')).toBe(true);
    expect(SNIPPET_FALLBACK_SOURCES.has('deel_careers')).toBe(true);
  });

  it('OnlyFrontendJobsJobSource preserves Remote, Hybrid, and Onsite roles while rejecting closed/non-tech', async () => {
    const rss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
      <item>
        <title>UI Frontend Developer — United Airlines (Gurugram, India)</title>
        <link>https://www.onlyfrontendjobs.com/jobs/1</link>
        <category>Onsite</category>
        <description><![CDATA[React and TypeScript design systems.]]></description>
        <pubDate>${new Date().toUTCString()}</pubDate>
      </item>
      <item>
        <title>Senior React Engineer — RemoteCo (Worldwide)</title>
        <link>https://www.onlyfrontendjobs.com/jobs/2</link>
        <category>Remote</category>
        <description><![CDATA[Remote worldwide.]]></description>
      </item>
      <item>
        <title>Frontend Engineer — HybridCo (Dubai, UAE)</title>
        <link>https://www.onlyfrontendjobs.com/jobs/3</link>
        <category>Hybrid</category>
        <description><![CDATA[Hybrid in Dubai.]]></description>
      </item>
      <item>
        <title>Product Manager — Foo (Worldwide)</title>
        <link>https://www.onlyfrontendjobs.com/jobs/4</link>
      </item>
    </channel></rss>`;

    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => rss });
    const jobs = await new OnlyFrontendJobsJobSource().fetchJobs();
    expect(jobs.map((j) => [j.title, j.workType])).toEqual([
      ['UI Frontend Developer', WorkType.ON_SITE],
      ['Senior React Engineer', WorkType.REMOTE],
      ['Frontend Engineer', WorkType.HYBRID],
    ]);
  });

  it('RemotelyScaledJobSource keeps Worldwide/EMEA tech jobs and drops US-only or non-tech roles', async () => {
    const rss = `<?xml version="1.0"?><rss><channel>
      <item>
        <title>Platform Security Engineer at CloudGuard</title>
        <link>https://remotelyscaled.com/jobs/1</link>
        <description>Can hire from: Worldwide · Security</description>
      </item>
      <item>
        <title>Backend Engineer at USOnlyCo</title>
        <link>https://remotelyscaled.com/jobs/2</link>
        <description>Can hire from: United States · Engineering</description>
      </item>
      <item>
        <title>Technical Recruiter at TRM</title>
        <link>https://remotelyscaled.com/jobs/3</link>
        <description>Can hire from: Worldwide · Engineering</description>
      </item>
    </channel></rss>`;

    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => rss });
    const jobs = await new RemotelyScaledJobSource([
      'https://remotelyscaled.com/jobs/feed/function-engineering.xml',
    ]).fetchJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: 'Platform Security Engineer',
      company: 'CloudGuard',
      remote: true,
    });
  });

  it('CodingJobBoardJobSource strips "new" badges, preserves metadata, and excludes closed/CTA items', async () => {
    const html = `
      <div>
        <a href="/job/staff-ml-at-quora/1">
          <h2 class="jobl-title">Staff Machine Learning Engineer <span class="new">new</span></h2>
        </a>
        <ul><li><i class="fa fa-building"></i>Quora</li><li><i class="fa fa-braille"></i>Full time</li></ul>
        <ul><li><i class="fa fa-map-marker"></i>Remote</li><li><i class="fa fa-calendar"></i>23 minutes ago</li></ul>
        <ul><li><i class="fa fa-location-arrow"></i>Worldwide</li></ul>
      </div>
      <div>
        <a href="/job/pm-closed/2">
          <h2 class="jobl-title">Product Manager</h2>
        </a>
      </div>
      <div>
        <a href="/job/apply-cta/3">
          <h2 class="jobl-title">Apply on siteApply</h2>
        </a>
      </div>
    `;

    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => html });
    const jobs = await new CodingJobBoardJobSource().fetchJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: 'Staff Machine Learning Engineer',
      company: 'Quora',
      workType: WorkType.REMOTE,
    });
  });

  it('JobspressoJobSource and DynamiteJobsJobSource filter US-only/non-tech while keeping eligible tech roles', async () => {
    const jobspressoHtml = `<ul>
      <li><a href="/job/1">Senior Backend Engineer</a> at OpenCo (Worldwide) <time datetime="${new Date().toISOString()}">Today</time></li>
      <li><a href="/job/2">Senior Backend Engineer</a> at USCo (United States)</li>
      <li><a href="/job/3">HR Specialist</a> at GlobalHR (Worldwide)</li>
    </ul>`;
    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => jobspressoHtml });
    const jpJobs = await new JobspressoJobSource().fetchJobs();
    expect(jpJobs).toHaveLength(1);
    expect(jpJobs[0].company).toBe('OpenCo');

    const dynamiteHtml = `<ul>
      <li class="result-item">
        <a href="/company/acme/remote-job/qa-1">Senior QA Automation Engineer</a>
        <span>Acme</span><span>Full Time</span><span>Anywhere</span>
      </li>
      <li class="result-item">
        <a href="/company/acme/remote-job/sales-2">Sales Development Representative</a>
        <span>Acme</span><span>Worldwide</span>
      </li>
    </ul>`;
    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => dynamiteHtml });
    const djJobs = await new DynamiteJobsJobSource().fetchJobs();
    expect(djJobs).toHaveLength(1);
    expect(djJobs[0].title).toBe('Senior QA Automation Engineer');
  });

  it('RemoteOnlyJobSource excludes civil/bridge engineers and preserves clean company names', async () => {
    const html = `
      <div class="border">
        <a aria-label="View job: Staff Product Designer, AI Models" href="/remote-jobs/gitlab-1"></a>
        <div><p>GitLab</p></div>
      </div>
      <div class="border">
        <a aria-label="View job: Senior Bridge Engineer" href="/remote-jobs/bridge-2"></a>
        <div><p>CivilCorp</p></div>
      </div>
    `;
    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => html });
    const jobs = await new RemoteOnlyJobSource([
      { url: 'https://remoteonly.io/remote-jobs-in-middle-east', defaultLocation: 'Middle East' },
    ]).fetchJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: 'Staff Product Designer, AI Models',
      company: 'GitLab',
      remote: true,
    });
  });

  it('DeelCareersJobSource extracts embedded Ashby JSON jobs and excludes Sales/expired roles', async () => {
    const future = new Date(Date.now() + 86400000).toISOString();
    const past = new Date(Date.now() - 86400000).toISOString();
    const embedded = JSON.stringify([
      {
        ashby_id: '111',
        title: 'Platform Security Specialist',
        department_name: 'engineering',
        team_name: 'Security',
        location_name: 'EMEA',
        employment_type: 'Full-time',
        is_listed: true,
        ashby_published_date: new Date().toISOString(),
        application_deadline: future,
        external_link: 'https://jobs.deel.com/deel/job-details/111/application',
      },
      {
        ashby_id: '222',
        title: 'Account Executive, SMB',
        department_name: 'sales',
        team_name: 'EMEA Sales',
        is_listed: true,
        external_link: 'https://jobs.deel.com/deel/job-details/222/application',
      },
      {
        ashby_id: '333',
        title: 'Expired Backend Engineer',
        department_name: 'engineering',
        is_listed: true,
        application_deadline: past,
        external_link: 'https://jobs.deel.com/deel/job-details/333/application',
      },
    ]);

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => `<script>${embedded.replace(/"/g, '\\"')}</script>`,
    });
    const jobs = await new DeelCareersJobSource().fetchJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: 'Platform Security Specialist',
      company: 'Deel',
      workType: WorkType.REMOTE,
    });
  });

  it('OpenTrainAi, CareerSpotlight, Mawahebna, NeptuneCareers, and BuildSaudi handle Arabic/MENA roles and exclude non-tech', async () => {
    // OpenTrain AI
    const otHtml = `
      <div class="rounded-lg"><h3><a href="/jobs/ai-eval-1"><bdi>Engineering AI Evaluation Expert</bdi></a></h3></div>
      <div class="rounded-lg"><h3><a href="/jobs/counsel-2"><bdi>General Counsel (English), Technology Transactions</bdi></a></h3></div>
      <div class="rounded-lg"><h3><a href="/jobs/cta-3"><bdi>عرض الوظيفة</bdi></a></h3></div>
    `;
    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => otHtml });
    const otJobs = await new OpenTrainAiJobSource().fetchJobs();
    expect(otJobs.map((j) => j.title)).toEqual(['Engineering AI Evaluation Expert']);
    expect(otJobs[0].country).toBe('PS');

    // Career Spotlight
    const csHtml = `
      <article class="csj-card">
        <span class="csj-wt">Hybrid</span>
        <span class="csj-countries">Open to MENA</span>
        <h3><a href="/remote-jobs/listing/talabat-1">Product Designer</a></h3>
        <p class="csj-company">talabat</p>
        <a class="csj-btn-apply" href="https://boards.greenhouse.io/talabat/jobs/1">Apply</a>
      </article>
      <article class="csj-card">
        <span class="csj-wt">Remote</span>
        <h3><a href="/remote-jobs/listing/canon-2">Executive Search Lead, Technology</a></h3>
        <p class="csj-company">Canonical</p>
      </article>
    `;
    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => csHtml });
    const csJobs = await new CareerSpotlightJobSource().fetchJobs();
    expect(csJobs).toHaveLength(1);
    expect(csJobs[0]).toMatchObject({
      title: 'Product Designer',
      company: 'talabat',
      workType: WorkType.HYBRID,
      applicationUrl: 'https://boards.greenhouse.io/talabat/jobs/1',
    });

    // Mawahebna
    const mwHtml = `<div class="mwbjs-list">
      <a class="mwbjs-job" href="/job/ai-agent-ar-1">
        <div class="mwbjs-co">TechCo<span class="cat">AI/ML</span></div>
        <h3>مهندس ذكاء اصطناعي عن بعد</h3>
        <div class="mwbjs-meta"><span class="pl">Amman, Jordan</span><span>Remote</span></div>
      </a>
      <a class="mwbjs-job" href="/job/closed-2">
        <div class="mwbjs-co">TechCo<span class="cat">Engineering</span></div>
        <h3>Backend Developer (مغلق)</h3>
      </a>
    </div>`;
    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => mwHtml });
    const mwJobs = await new MawahebnaJobSource().fetchJobs();
    expect(mwJobs).toHaveLength(1);
    expect(mwJobs[0]).toMatchObject({
      title: 'مهندس ذكاء اصطناعي عن بعد',
      company: 'TechCo',
      country: 'JO',
      workType: WorkType.REMOTE,
    });

    // Neptune Careers
    const nepRss = `<?xml version="1.0"?><rss><channel>
      <item><title>QA Engineer at Neptune Careers</title><link>https://neptune.careers/jobs/1</link><description>Location: Amman, Jordan</description></item>
      <item><title>Junior Architect at Neptune Careers</title><link>https://neptune.careers/jobs/2</link><description>Architectural design</description></item>
    </channel></rss>`;
    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => nepRss });
    const nepJobs = await new NeptuneCareersJobSource().fetchJobs();
    expect(nepJobs.map((j) => j.title)).toEqual(['QA Engineer']);

    // BuildSaudi
    const bsHtml = `
      <div class="group">
        <h2>Cyber Security Specialist</h2>
        <a href="/company/foodics">Foodics</a>
        <span><svg class="lucide-map-pin"></svg>Riyadh, Saudi Arabia</span>
        <span>آخر ظهور 2026-12-26</span>
        <a href="/go/ai-apply?src=job_card" target="_blank">AI Apply</a>
        <a href="https://apply.workable.com/foodics/j/ABC123/" target="_blank">تقديم يدوي</a>
      </div>
      <div class="group">
        <h2>Accountant-ERP</h2>
        <a href="/company/foodics">Foodics</a>
        <a href="https://apply.workable.com/foodics/j/ACC999/" target="_blank">تقديم يدوي</a>
      </div>
    `;
    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => bsHtml });
    const bsJobs = await new BuildSaudiJobSource().fetchJobs();
    expect(bsJobs).toHaveLength(1);
    expect(bsJobs[0]).toMatchObject({
      title: 'Cyber Security Specialist',
      company: 'Foodics',
      country: 'SA',
      workType: WorkType.ON_SITE,
      url: 'https://apply.workable.com/foodics/j/ABC123/',
    });
  });
});

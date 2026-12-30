import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import ms from 'ms';
import {
  ExperienceLevel,
  JobAnalysisStatus,
  JobStatus,
  RemoteScope,
  Specialization,
  WorkType,
} from '../../src/shared/types/domain.types.js';
import type {
  IJobRepository,
  JobEntity,
} from '../../src/modules/jobs/repositories/job.repository.interface.js';
import { DataNormalizationService } from '../../src/modules/jobs/normalization/dataNormalization.service.js';
import { parseNormalizeArgs, runNormalizeCli } from '../../src/scripts/normalizeAllData.js';

function createSeededFixtureRepo() {
  const now = new Date('2026-12-20T10:00:00.000Z');
  const old = new Date(now.getTime() - ms('40d'));

  const jobs: JobEntity[] = [
    {
      id: 'headway-goto',
      deduplicationKey: 'old-key-goto',
      semanticKey: 'old-sem-goto',
      title: 'Senior Product Designer @ Headway',
      company: 'goto',
      source: 'remote_ok',
      url: 'https://jobs.lever.co/headway/growth?utm_source=feed',
      applicationUrl: 'https://jobs.lever.co/headway/growth?utm_source=feed',
      location: 'Remote',
      country: null,
      remoteScope: RemoteScope.WORLDWIDE,
      primarySpecialization: Specialization.UIUX,
      secondarySpecialization: null,
      experienceLevel: ExperienceLevel.SENIOR,
      workType: WorkType.UNKNOWN,
      description: 'Full-time role with 5+ years of product design experience.',
      skills: ['Figma'],
      salaryMin: null,
      salaryMax: null,
      currency: null,
      publishedAt: new Date(now.getTime() - ms('1d')),
      scrapedAt: now,
      dateSource: 'PUBLISHED',
      lastSeenAt: now,
      status: JobStatus.ACTIVE,
      linkStatus: 'UNVERIFIED',
      linkCheckedAt: null,
      analysisStatus: JobAnalysisStatus.READY,
      analysisAttempts: 0,
      lastAnalysisError: null,
      enrichedAt: now,
      createdAt: now,
    },
    {
      id: 'headway-real',
      deduplicationKey: 'old-key-headway',
      semanticKey: 'old-sem-headway',
      title: 'Senior Product Designer @ Headway',
      company: 'Headway',
      source: 'lever',
      url: 'https://jobs.lever.co/headway/growth',
      applicationUrl: 'https://jobs.lever.co/headway/growth',
      location: 'Remote',
      country: null,
      remoteScope: RemoteScope.WORLDWIDE,
      primarySpecialization: Specialization.UIUX,
      secondarySpecialization: null,
      experienceLevel: ExperienceLevel.SENIOR,
      workType: WorkType.UNKNOWN,
      description: 'Full-time role with 5+ years of product design experience.',
      skills: ['Figma'],
      salaryMin: null,
      salaryMax: null,
      currency: null,
      publishedAt: new Date(now.getTime() - ms('2d')),
      scrapedAt: now,
      dateSource: 'PUBLISHED',
      lastSeenAt: now,
      status: JobStatus.ACTIVE,
      linkStatus: 'UNVERIFIED',
      linkCheckedAt: null,
      analysisStatus: JobAnalysisStatus.READY,
      analysisAttempts: 0,
      lastAnalysisError: null,
      enrichedAt: now,
      createdAt: now,
    },
    {
      id: 'pr-specialist',
      deduplicationKey: 'pr-1',
      semanticKey: 'pr-sem-1',
      title: 'Sr. Intel Public Relations Specialist',
      company: 'CrowdStrike',
      source: 'greenhouse',
      url: 'https://boards.greenhouse.io/crowdstrike/1',
      applicationUrl: 'https://boards.greenhouse.io/crowdstrike/1',
      location: 'Worldwide',
      country: null,
      remoteScope: RemoteScope.WORLDWIDE,
      primarySpecialization: Specialization.AI_ENGINEER,
      secondarySpecialization: null,
      experienceLevel: ExperienceLevel.SENIOR,
      workType: WorkType.FULL_TIME,
      description: 'Manage executive media relations and press briefings.',
      skills: [],
      salaryMin: null,
      salaryMax: null,
      currency: null,
      publishedAt: old,
      scrapedAt: old,
      dateSource: 'PUBLISHED',
      lastSeenAt: old,
      status: JobStatus.ACTIVE,
      linkStatus: 'UNVERIFIED',
      linkCheckedAt: null,
      analysisStatus: JobAnalysisStatus.READY,
      analysisAttempts: 0,
      lastAnalysisError: null,
      enrichedAt: old,
      createdAt: old,
    },
    {
      id: 'stale-dead-linkedin',
      deduplicationKey: 'li-dead-1',
      semanticKey: 'li-sem-1',
      title: 'Backend Node.js Engineer',
      company: 'TechCorp',
      source: 'linkedin',
      url: 'https://linkedin.com/jobs/view/expired-999',
      applicationUrl: 'https://linkedin.com/jobs/view/expired-999',
      location: 'MENA Remote',
      country: null,
      remoteScope: RemoteScope.REGION,
      primarySpecialization: Specialization.BACKEND,
      secondarySpecialization: null,
      experienceLevel: ExperienceLevel.UNKNOWN,
      workType: WorkType.UNKNOWN,
      description: 'Requires 3+ years Node.js experience in a full-time team.',
      skills: ['Node.js', 'PostgreSQL'],
      salaryMin: null,
      salaryMax: null,
      currency: null,
      publishedAt: old,
      scrapedAt: old,
      dateSource: 'PUBLISHED',
      lastSeenAt: old,
      status: JobStatus.ACTIVE,
      linkStatus: 'UNVERIFIED',
      linkCheckedAt: null,
      analysisStatus: JobAnalysisStatus.READY,
      analysisAttempts: 0,
      lastAnalysisError: null,
      enrichedAt: old,
      createdAt: old,
    },
    {
      id: 'active-backend',
      deduplicationKey: 'be-live-1',
      semanticKey: 'be-sem-1',
      title: 'TypeScript Backend Engineer',
      company: 'MENA Cloud',
      source: 'wuzzuf',
      url: 'https://wuzzuf.net/jobs/backend-1',
      applicationUrl: 'https://wuzzuf.net/jobs/backend-1',
      location: 'Cairo, Egypt',
      country: 'EG',
      remoteScope: RemoteScope.COUNTRY,
      primarySpecialization: Specialization.BACKEND,
      secondarySpecialization: null,
      experienceLevel: ExperienceLevel.UNKNOWN,
      workType: WorkType.UNKNOWN,
      description: 'Full-time role requiring 3+ years building TypeScript microservices.',
      skills: ['TypeScript', 'Node.js'],
      salaryMin: null,
      salaryMax: null,
      currency: null,
      publishedAt: now,
      scrapedAt: now,
      dateSource: 'PUBLISHED',
      lastSeenAt: now,
      status: JobStatus.ACTIVE,
      linkStatus: 'UNVERIFIED',
      linkCheckedAt: null,
      analysisStatus: JobAnalysisStatus.READY,
      analysisAttempts: 0,
      lastAnalysisError: null,
      enrichedAt: now,
      createdAt: now,
    },
  ];

  const executionLog: string[] = [];

  const repo: IJobRepository = {
    upsertJob: vi.fn(),
    upsertJobWithResult: vi.fn(),
    findById: vi.fn(async (id) => jobs.find((j) => j.id === id) ?? null),
    findByDeduplicationKey: vi.fn(async () => null),
    findBySemanticKey: vi.fn(async () => null),
    count: vi.fn(async (s) => (s ? jobs.filter((j) => j.status === s).length : jobs.length)),
    findActiveJobs: vi.fn(async () => jobs.filter((j) => j.status === JobStatus.ACTIVE)),
    findExplorerCandidates: vi.fn(async () => []),
    expireStaleJobs: vi.fn(async () => 0),
    markJobAsClosed: vi.fn(async (id) => jobs.find((j) => j.id === id)!),
    updateStatus: vi.fn(async (id, s) => {
      const target = jobs.find((j) => j.id === id)!;
      target.status = s;
      return target;
    }),
    findJobsPage: vi.fn(async ({ cursorId, limit, status }) => {
      const filtered = jobs
        .filter((j) => (!status ? true : j.status === status))
        .sort((a, b) => a.id.localeCompare(b.id));
      const idx = cursorId ? filtered.findIndex((j) => j.id > cursorId) : 0;
      if (idx < 0) return [];
      return filtered.slice(idx, idx + limit).map((j) => ({ ...j }));
    }),
    reassignSentJobs: vi.fn(async () => {
      executionLog.push('dedupe:reassignSentJobs');
      return 1;
    }),
    updateJobFingerprints: vi.fn(async (updates) => {
      executionLog.push('dedupe:updateJobFingerprints');
      for (const u of updates) {
        const j = jobs.find((r) => r.id === u.id);
        if (j) {
          j.deduplicationKey = u.deduplicationKey;
          j.semanticKey = u.semanticKey;
        }
      }
      return updates.length;
    }),
    markJobsClosedWithReason: vi.fn(async (updates) => {
      executionLog.push('dedupe:markJobsClosedWithReason');
      for (const u of updates) {
        const j = jobs.find((r) => r.id === u.id);
        if (j) {
          j.status = JobStatus.CLOSED;
          j.lastAnalysisError = u.reason;
          if (u.archivedDeduplicationKey) {
            j.deduplicationKey = u.archivedDeduplicationKey;
          }
        }
      }
      return updates.length;
    }),
    flagNonTechJobs: vi.fn(async (flags) => {
      executionLog.push('reclassify:flagNonTechJobs');
      for (const f of flags) {
        const j = jobs.find((r) => r.id === f.id);
        if (j) j.lastAnalysisError = f.reasonCode;
      }
      return flags.length;
    }),
    deleteJobsByIds: vi.fn(async () => 0),
    recordLinkVerificationResults: vi.fn(async (verdicts) => {
      executionLog.push('sweep:recordLinkVerificationResults');
      let expired = 0;
      for (const v of verdicts) {
        const j = jobs.find((r) => r.id === v.jobId);
        if (j) {
          j.linkStatus = v.linkStatus;
          j.linkCheckedAt = v.checkedAt;
          if (v.linkStatus === 'DEAD') {
            j.status = JobStatus.EXPIRED;
            expired++;
          }
        }
      }
      return { updated: verdicts.length, expired };
    }),
    updateJobTagging: vi.fn(async (updates) => {
      executionLog.push('retag:updateJobTagging');
      for (const u of updates) {
        const j = jobs.find((r) => r.id === u.id);
        if (j) {
          j.experienceLevel = u.experienceLevel;
          j.workType = u.workType;
        }
      }
      return updates.length;
    }),
  };

  return { repo, jobs, executionLog };
}

describe('TASK-75.3: Full Data Normalization Integration Flow', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs dry-run then commit across all four steps in order and stays idempotent on re-run', async () => {
    const { repo, jobs, executionLog } = createSeededFixtureRepo();
    const dir = mkdtempSync(path.join(tmpdir(), 'norm-int-'));
    tempDirs.push(dir);
    const reportPath = path.join(dir, 'normalization-report.json');

    const service = new DataNormalizationService({
      jobRepository: repo,
      linkVerifier: {
        verifyJobLinkLiveness: vi.fn(),
        verifyBatchLinks: vi.fn(async (batch) =>
          batch.map((job) => ({
            jobId: job.id,
            url: job.url,
            linkStatus: job.id === 'stale-dead-linkedin' ? ('DEAD' as const) : ('LIVE' as const),
            statusCode: job.id === 'stale-dead-linkedin' ? 404 : 200,
            checkedAt: new Date(),
            backoffRecommended: false,
          })),
        ),
      },
      verifyPrerequisite: vi.fn(async (issueNumber) => ({ issueNumber, ok: true })),
    });

    // 1. Dry-run executes planning and produces report + token with 0 DB mutations
    const dryReport = await service.run({ commit: false, reportPath });
    expect(executionLog).toEqual([]);
    expect(dryReport.dryRunToken).toBeTruthy();
    expect(dryReport.steps.dedupe.groups).toHaveLength(1);
    expect(dryReport.steps.reclassify.flagged.map((f) => f.id)).toEqual(['pr-specialist']);
    expect(dryReport.steps.sweep.expiredBySource.linkedin).toBe(1);
    expect(dryReport.steps.retag.before.unknownWorkTypeShare).toBeGreaterThan(0);
    expect(dryReport.steps.retag.after.unknownWorkTypeShare).toBe(0);

    // 2. Commit with dry-run token writes all four steps in exact fixed order
    const commitReport = await service.run({
      commit: true,
      commitToken: dryReport.dryRunToken,
      reportPath,
    });

    expect(executionLog).toEqual([
      'dedupe:reassignSentJobs',
      'dedupe:markJobsClosedWithReason',
      'dedupe:updateJobFingerprints',
      'reclassify:flagNonTechJobs',
      'sweep:recordLinkVerificationResults',
      'retag:updateJobTagging',
    ]);

    expect(jobs.find((j) => j.id === 'headway-goto')!.status).toBe(JobStatus.CLOSED);
    expect(jobs.find((j) => j.id === 'headway-real')!.status).toBe(JobStatus.ACTIVE);
    expect(jobs.find((j) => j.id === 'pr-specialist')!.lastAnalysisError).toContain(
      'NON_TECH_EXCLUDED',
    );
    expect(jobs.find((j) => j.id === 'stale-dead-linkedin')!.status).toBe(JobStatus.EXPIRED);
    expect(jobs.find((j) => j.id === 'active-backend')!.experienceLevel).toBe(ExperienceLevel.MID);
    expect(jobs.find((j) => j.id === 'active-backend')!.workType).toBe(WorkType.FULL_TIME);

    const saved = JSON.parse(readFileSync(reportPath, 'utf8'));
    expect(saved.steps.retag.after.workType.FULL_TIME).toBe(3);

    // 3. Second run over normalized data is a complete zero-change no-op
    executionLog.length = 0;
    const secondReport = await service.run({
      commit: true,
      commitToken: dryReport.dryRunToken,
      reportPath,
    });
    expect(executionLog).toEqual([]);
    expect(secondReport.steps.dedupe.changed).toBe(0);
    expect(secondReport.steps.reclassify.changed).toBe(0);
    expect(secondReport.steps.sweep.changed).toBe(0);
    expect(secondReport.steps.retag.changed).toBe(0);
    expect(commitReport.humanSummary.length).toBeGreaterThan(0);
  });

  it('exercises CLI flag parsing and runNormalizeCli dry-run -> commit wrapper', async () => {
    const parsedDry = parseNormalizeArgs(['--limit', '25', '--batch-size=50']);
    expect(parsedDry.dryRun).toBe(true);
    expect(parsedDry.commit).toBe(false);
    expect(parsedDry.limit).toBe(25);
    expect(parsedDry.batchSize).toBe(50);
    expect(parsedDry.deleteNonTech).toBe(false);

    const { repo } = createSeededFixtureRepo();
    const dir = mkdtempSync(path.join(tmpdir(), 'norm-cli-'));
    tempDirs.push(dir);
    const reportPath = path.join(dir, 'cli-report.json');
    const logs: string[] = [];

    const verifier = {
      verifyJobLinkLiveness: vi.fn(),
      verifyBatchLinks: vi.fn(async (batch: JobEntity[]) =>
        batch.map((job) => ({
          jobId: job.id,
          url: job.url,
          linkStatus: 'LIVE' as const,
          statusCode: 200,
          checkedAt: new Date(),
          backoffRecommended: false,
        })),
      ),
    };
    const checkPrereq = vi.fn(async (issueNumber: number) => ({ issueNumber, ok: true }));

    const dry = await runNormalizeCli(
      ['--dry-run', '--report', reportPath],
      { jobRepository: repo, linkVerifier: verifier, verifyPrerequisite: checkPrereq },
      { log: (line) => logs.push(line) },
    );
    expect(dry.mode).toBe('dry-run');
    expect(dry.dryRunToken).toBeTruthy();

    const committed = await runNormalizeCli(
      ['--commit', '--token', dry.dryRunToken!, '--report', reportPath],
      { jobRepository: repo, linkVerifier: verifier, verifyPrerequisite: checkPrereq },
      { log: (line) => logs.push(line) },
    );
    expect(committed.mode).toBe('commit');
    expect(logs.length).toBeGreaterThanOrEqual(2);
  });
});

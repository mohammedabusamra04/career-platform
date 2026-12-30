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
} from '../../../src/shared/types/domain.types.js';
import type {
  IJobRepository,
  JobEntity,
} from '../../../src/modules/jobs/repositories/job.repository.interface.js';
import {
  DataNormalizationService,
  NormalizationCeilingError,
  NormalizationPrerequisiteError,
  NormalizationTokenError,
} from '../../../src/modules/jobs/normalization/dataNormalization.service.js';
import { NORMALIZATION_PREREQUISITE_ISSUES } from '../../../src/modules/jobs/normalization/dataNormalization.types.js';

function makeEntity(overrides: Partial<JobEntity> = {}): JobEntity {
  const now = new Date('2026-12-01T12:00:00.000Z');
  const id = overrides.id ?? 'job-1';
  return {
    id,
    deduplicationKey: overrides.deduplicationKey ?? `legacy-dedup-${id}`,
    semanticKey: overrides.semanticKey ?? `legacy-sem-${id}`,
    title: 'Backend Software Engineer',
    company: 'Acme Corp',
    source: 'greenhouse',
    url: `https://boards.greenhouse.io/acme/jobs/${id}`,
    applicationUrl: `https://boards.greenhouse.io/acme/jobs/${id}`,
    location: 'Worldwide',
    country: null,
    remoteScope: RemoteScope.WORLDWIDE,
    primarySpecialization: Specialization.BACKEND,
    secondarySpecialization: null,
    experienceLevel: ExperienceLevel.UNKNOWN,
    workType: WorkType.UNKNOWN,
    description: 'Build TypeScript and Node.js backend services.',
    skills: ['Node.js', 'TypeScript'],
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
    ...overrides,
  };
}

function createMemoryRepo(initialRows: JobEntity[]) {
  const rows: JobEntity[] = initialRows.map((r) => ({ ...r }));
  const sentJobs = new Map<string, string[]>([
    ['dup-placeholder', ['user-1', 'user-2']],
    ['dup-real', ['user-2']],
  ]);

  const repo: IJobRepository = {
    upsertJob: vi.fn(),
    upsertJobWithResult: vi.fn(),
    findById: vi.fn(async (id) => rows.find((r) => r.id === id) ?? null),
    findByDeduplicationKey: vi.fn(async () => null),
    findBySemanticKey: vi.fn(async () => null),
    count: vi.fn(async (status) =>
      status ? rows.filter((r) => r.status === status).length : rows.length,
    ),
    findActiveJobs: vi.fn(async () => rows.filter((r) => r.status === JobStatus.ACTIVE)),
    findExplorerCandidates: vi.fn(async () => []),
    expireStaleJobs: vi.fn(async () => 0),
    markJobAsClosed: vi.fn(async (id) => rows.find((r) => r.id === id)!),
    updateStatus: vi.fn(async (id, status) => {
      const target = rows.find((r) => r.id === id)!;
      target.status = status;
      return target;
    }),
    findJobsPage: vi.fn(async ({ cursorId, limit, status }) => {
      const filtered = rows
        .filter((r) => (!status ? true : r.status === status))
        .sort((a, b) => a.id.localeCompare(b.id));
      const startIndex = cursorId ? filtered.findIndex((r) => r.id > cursorId) : 0;
      if (startIndex < 0) return [];
      return filtered.slice(startIndex, startIndex + limit).map((r) => ({ ...r }));
    }),
    reassignSentJobs: vi.fn(async (fromIds, toId) => {
      const targetUsers = new Set(sentJobs.get(toId) ?? []);
      let moved = 0;
      for (const fromId of fromIds) {
        const users = sentJobs.get(fromId) ?? [];
        for (const u of users) {
          if (!targetUsers.has(u)) {
            targetUsers.add(u);
            moved++;
          }
        }
        sentJobs.delete(fromId);
      }
      sentJobs.set(toId, [...targetUsers]);
      return moved;
    }),
    updateJobFingerprints: vi.fn(async (updates) => {
      for (const u of updates) {
        const target = rows.find((r) => r.id === u.id);
        if (target) {
          target.deduplicationKey = u.deduplicationKey;
          target.semanticKey = u.semanticKey;
        }
      }
      return updates.length;
    }),
    markJobsClosedWithReason: vi.fn(async (updates) => {
      for (const u of updates) {
        const target = rows.find((r) => r.id === u.id);
        if (target) {
          target.status = JobStatus.CLOSED;
          target.lastAnalysisError = u.reason;
          if (u.archivedDeduplicationKey) {
            target.deduplicationKey = u.archivedDeduplicationKey;
          }
        }
      }
      return updates.length;
    }),
    flagNonTechJobs: vi.fn(async (flags) => {
      for (const f of flags) {
        const target = rows.find((r) => r.id === f.id);
        if (target) {
          target.lastAnalysisError = f.reasonCode;
        }
      }
      return flags.length;
    }),
    deleteJobsByIds: vi.fn(async (ids) => {
      const idSet = new Set(ids);
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (idSet.has(rows[i]!.id)) {
          rows.splice(i, 1);
        }
      }
      return before - rows.length;
    }),
    recordLinkVerificationResults: vi.fn(async (verdicts) => {
      let expired = 0;
      for (const v of verdicts) {
        const target = rows.find((r) => r.id === v.jobId);
        if (target) {
          target.linkStatus = v.linkStatus;
          target.linkCheckedAt = v.checkedAt;
          if (v.linkStatus === 'DEAD') {
            target.status = JobStatus.EXPIRED;
            expired++;
          }
        }
      }
      return { updated: verdicts.length, expired };
    }),
    updateJobTagging: vi.fn(async (updates) => {
      for (const u of updates) {
        const target = rows.find((r) => r.id === u.id);
        if (target) {
          target.experienceLevel = u.experienceLevel;
          target.workType = u.workType;
        }
      }
      return updates.length;
    }),
  };

  return { repo, rows, sentJobs };
}

describe('TASK-75.3: DataNormalizationService Unit Tests', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempReportPath(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'norm-test-'));
    tempDirs.push(dir);
    return path.join(dir, 'report.json');
  }

  it('prerequisite check refuses to start when any required issue is not merged and green', async () => {
    const { repo } = createMemoryRepo([]);
    const service = new DataNormalizationService({
      jobRepository: repo,
      verifyPrerequisite: vi.fn(async (issueNumber) => ({
        issueNumber,
        ok: issueNumber !== 322,
        reason: issueNumber === 322 ? 'Issue #322 is still OPEN' : undefined,
      })),
    });

    await expect(
      service.run({ dryRun: true, reportPath: makeTempReportPath() }),
    ).rejects.toThrowError(NormalizationPrerequisiteError);

    await expect(service.run({ dryRun: true, reportPath: makeTempReportPath() })).rejects.toThrow(
      /322/,
    );
    expect(NORMALIZATION_PREREQUISITE_ISSUES).toEqual([
      321, 311, 312, 317, 318, 313, 314, 315, 322, 316, 323,
    ]);
  });

  it('dry-run writes zero rows and generates a token required for --commit; bare --commit is rejected', async () => {
    const { repo, rows } = createMemoryRepo([
      makeEntity({
        id: 'dup-placeholder',
        company: 'goto',
        title: 'Senior Product Designer @ Headway',
        url: 'https://jobs.lever.co/headway/123?utm_source=x',
        applicationUrl: 'https://jobs.lever.co/headway/123',
      }),
      makeEntity({
        id: 'dup-real',
        company: 'Headway',
        title: 'Senior Product Designer @ Headway',
        url: 'https://jobs.lever.co/headway/123',
        applicationUrl: 'https://jobs.lever.co/headway/123',
      }),
    ]);

    const service = new DataNormalizationService({
      jobRepository: repo,
      linkVerifier: {
        verifyJobLinkLiveness: vi.fn(async () => ({ isAlive: true, status: 'ALIVE' })),
        verifyBatchLinks: vi.fn(async (jobs) =>
          jobs.map((j) => ({
            jobId: j.id,
            url: j.url,
            linkStatus: 'LIVE' as const,
            checkedAt: new Date(),
            backoffRecommended: false,
          })),
        ),
      },
      verifyPrerequisite: vi.fn(async (issueNumber) => ({ issueNumber, ok: true })),
    });

    const reportPath = makeTempReportPath();
    const dryReport = await service.run({ commit: false, reportPath });

    expect(dryReport.mode).toBe('dry-run');
    expect(dryReport.dryRunToken).toBeTruthy();
    expect(repo.markJobsClosedWithReason).not.toHaveBeenCalled();
    expect(repo.reassignSentJobs).not.toHaveBeenCalled();
    expect(repo.updateJobFingerprints).not.toHaveBeenCalled();
    expect(repo.flagNonTechJobs).not.toHaveBeenCalled();
    expect(repo.recordLinkVerificationResults).not.toHaveBeenCalled();
    expect(repo.updateJobTagging).not.toHaveBeenCalled();
    expect(rows.every((r) => r.status === JobStatus.ACTIVE)).toBe(true);

    // Bare commit (missing or wrong token) is rejected without touching rows
    await expect(service.run({ commit: true, reportPath })).rejects.toThrowError(
      NormalizationTokenError,
    );
    await expect(
      service.run({ commit: true, commitToken: 'wrong-token', reportPath }),
    ).rejects.toThrowError(NormalizationTokenError);
    expect(repo.markJobsClosedWithReason).not.toHaveBeenCalled();

    // Valid token executes commit
    const commitReport = await service.run({
      commit: true,
      commitToken: dryReport.dryRunToken,
      reportPath,
    });
    expect(commitReport.mode).toBe('commit');
    expect(commitReport.steps.dedupe.groups).toHaveLength(1);
    expect(commitReport.steps.dedupe.groups[0]!.winnerId).toBe('dup-real');
    expect(commitReport.steps.dedupe.groups[0]!.loserIds).toEqual(['dup-placeholder']);
    expect(rows.find((r) => r.id === 'dup-placeholder')!.status).toBe(JobStatus.CLOSED);
    expect(rows.find((r) => r.id === 'dup-placeholder')!.lastAnalysisError).toBe('duplicate');

    const persisted = JSON.parse(readFileSync(reportPath, 'utf8'));
    expect(persisted.steps.dedupe.changed).toBeGreaterThan(0);

    // Second run over unchanged data produces zero changes
    const secondRun = await service.run({
      commit: true,
      commitToken: dryReport.dryRunToken,
      reportPath,
    });
    expect(secondRun.steps.dedupe.changed).toBe(0);
    expect(secondRun.steps.reclassify.changed).toBe(0);
    expect(secondRun.steps.sweep.changed).toBe(0);
    expect(secondRun.steps.retag.changed).toBe(0);
  });

  it('reclassifyActive flags non-tech rows with reason codes without mutating other fields, and deletes only on explicit flag', async () => {
    const { repo, rows } = createMemoryRepo([
      makeEntity({
        id: 'non-tech-1',
        title: 'Senior Mechanical Test Engineer',
        description: 'Thermal validation for hardware chassis.',
        skills: [],
        primarySpecialization: Specialization.QA,
      }),
      makeEntity({
        id: 'tech-1',
        title: 'Backend Software Engineer',
        description: 'Node.js APIs',
        skills: ['Node.js'],
        primarySpecialization: Specialization.BACKEND,
      }),
    ]);

    const service = new DataNormalizationService({
      jobRepository: repo,
      verifyPrerequisite: vi.fn(async (issueNumber) => ({ issueNumber, ok: true })),
    });

    const dryRes = await service.reclassifyActive({ commit: false });
    expect(dryRes.changed).toBe(1);
    expect(dryRes.flagged.map((f) => f.id)).toEqual(['non-tech-1']);
    expect(repo.flagNonTechJobs).not.toHaveBeenCalled();

    const commitFlag = await service.reclassifyActive({ commit: true });
    expect(commitFlag.changed).toBe(1);
    expect(repo.deleteJobsByIds).not.toHaveBeenCalled();
    const flaggedRow = rows.find((r) => r.id === 'non-tech-1')!;
    expect(flaggedRow.lastAnalysisError).toContain('NON_TECH_EXCLUDED');
    expect(flaggedRow.status).toBe(JobStatus.ACTIVE);
    expect(flaggedRow.primarySpecialization).toBe(Specialization.QA);
    expect(flaggedRow.analysisStatus).toBe(JobAnalysisStatus.READY);

    // Re-running flag mode yields 0 changes
    const secondFlag = await service.reclassifyActive({ commit: true });
    expect(secondFlag.changed).toBe(0);

    // Explicit opt-in deletion removes flagged rows when requested
    const deleteRes = await service.reclassifyActive({ commit: true, deleteNonTech: true });
    expect(deleteRes.deletedCount).toBe(1);
    expect(rows.find((r) => r.id === 'non-tech-1')).toBeUndefined();
  });

  it('sweepAllActiveLinks scans past 7d window, honours --limit, expires DEAD links, and keeps 403/429 UNVERIFIED', async () => {
    const oldDate = new Date(Date.now() - ms('45d'));
    const { repo, rows } = createMemoryRepo([
      makeEntity({
        id: 'old-dead',
        source: 'linkedin',
        publishedAt: oldDate,
        scrapedAt: oldDate,
        url: 'https://linkedin.com/jobs/view/dead',
        applicationUrl: 'https://linkedin.com/jobs/view/dead',
      }),
      makeEntity({
        id: 'old-429',
        source: 'remotive',
        publishedAt: oldDate,
        scrapedAt: oldDate,
        url: 'https://remotive.com/jobs/429',
        applicationUrl: 'https://remotive.com/jobs/429',
      }),
      makeEntity({
        id: 'old-live',
        source: 'greenhouse',
        publishedAt: oldDate,
        scrapedAt: oldDate,
        url: 'https://boards.greenhouse.io/acme/jobs/live',
        applicationUrl: 'https://boards.greenhouse.io/acme/jobs/live',
      }),
    ]);

    const service = new DataNormalizationService({
      jobRepository: repo,
      linkVerifier: {
        verifyJobLinkLiveness: vi.fn(),
        verifyBatchLinks: vi.fn(async (jobs) =>
          jobs.map((j) => {
            if (j.id === 'old-dead') {
              return {
                jobId: j.id,
                url: j.url,
                linkStatus: 'DEAD' as const,
                statusCode: 404,
                reason: 'HTTP 404',
                checkedAt: new Date(),
                backoffRecommended: false,
              };
            }
            if (j.id === 'old-429') {
              return {
                jobId: j.id,
                url: j.url,
                linkStatus: 'UNVERIFIED' as const,
                statusCode: 429,
                reason: 'HTTP 429',
                checkedAt: new Date(),
                backoffRecommended: true,
              };
            }
            return {
              jobId: j.id,
              url: j.url,
              linkStatus: 'LIVE' as const,
              statusCode: 200,
              checkedAt: new Date(),
              backoffRecommended: false,
            };
          }),
        ),
      },
    });

    const limited = await service.sweepAllActiveLinks({ commit: true, limit: 2 });
    expect(limited.scanned).toBe(2);
    expect(rows.find((r) => r.id === 'old-dead')!.status).toBe(JobStatus.EXPIRED);
    expect(rows.find((r) => r.id === 'old-429')!.status).toBe(JobStatus.ACTIVE);
    expect(rows.find((r) => r.id === 'old-429')!.linkStatus).toBe('UNVERIFIED');
    expect(limited.expiredBySource.linkedin).toBe(1);
  });

  it('aborts the entire run before any write when a step change count exceeds its ceiling', async () => {
    const { repo, rows } = createMemoryRepo([
      makeEntity({
        id: 'dup-placeholder',
        company: 'goto',
        title: 'Backend Software Engineer',
        url: 'https://example.com/jobs/1',
        applicationUrl: 'https://example.com/jobs/1',
        description: 'Requires 5+ years of full-time backend experience.',
      }),
      makeEntity({
        id: 'dup-real',
        company: 'Acme',
        title: 'Backend Software Engineer',
        url: 'https://example.com/jobs/1',
        applicationUrl: 'https://example.com/jobs/1',
        description: 'Requires 5+ years of full-time backend experience.',
      }),
      makeEntity({
        id: 'non-tech-over-ceiling',
        title: 'Senior Mechanical Design Engineer',
        description: 'Cooling hardware design',
        skills: [],
      }),
    ]);

    const service = new DataNormalizationService({
      jobRepository: repo,
      linkVerifier: {
        verifyJobLinkLiveness: vi.fn(),
        verifyBatchLinks: vi.fn(async (jobs) =>
          jobs.map((j) => ({
            jobId: j.id,
            url: j.url,
            linkStatus: 'LIVE' as const,
            checkedAt: new Date(),
            backoffRecommended: false,
          })),
        ),
      },
      verifyPrerequisite: vi.fn(async (issueNumber) => ({ issueNumber, ok: true })),
    });

    const reportPath = makeTempReportPath();
    const dry = await service.run({ dryRun: true, reportPath });

    await expect(
      service.run({
        commit: true,
        commitToken: dry.dryRunToken,
        reportPath,
        ceilings: { retag: 1 }, // Step 4 plans >= 2 retags, so entire run aborts before Step 1 writes
      }),
    ).rejects.toThrowError(NormalizationCeilingError);

    expect(repo.markJobsClosedWithReason).not.toHaveBeenCalled();
    expect(repo.flagNonTechJobs).not.toHaveBeenCalled();
    expect(repo.recordLinkVerificationResults).not.toHaveBeenCalled();
    expect(repo.updateJobTagging).not.toHaveBeenCalled();
    expect(rows.find((r) => r.id === 'dup-placeholder')!.status).toBe(JobStatus.ACTIVE);
  });
});

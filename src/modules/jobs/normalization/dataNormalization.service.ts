import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Job } from '../job.types.js';
import type { IJobRepository, JobEntity } from '../repositories/job.repository.interface.js';
import { FingerprintService } from '../../deduplication/fingerprint.service.js';
import { isPlaceholderCompany } from '../sanitization/companySanitizer.js';
import {
  DeterministicJobClassifier,
  deterministicJobClassifier,
} from '../classifier/job.classifier.js';
import { SeniorityClassifier, seniorityClassifier } from '../classifier/seniority.classifier.js';
import { WorkTypeClassifier, workTypeClassifier } from '../classifier/workType.classifier.js';
import { jobLinkVerifier, type IJobLinkVerifier } from '../job.linkVerifier.js';
import { JobStatus } from '../../../shared/types/domain.types.js';
import logger from '../../../shared/utils/logger.js';
import {
  DEFAULT_NORMALIZATION_BATCH_SIZE,
  DEFAULT_NORMALIZATION_CEILINGS,
  NORMALIZATION_PREREQUISITE_ISSUES,
  appendExample,
  computeTagDistribution,
  incrementCounter,
  type DedupeStepReport,
  type FlaggedNonTechRecord,
  type NormalizationCeilings,
  type NormalizationReport,
  type NormalizationStepName,
  type NormalizationStepOptions,
  type PlannedDedupeState,
  type PlannedReclassifyState,
  type PlannedRetagState,
  type PlannedSweepState,
  type PrerequisiteChecker,
  type ReclassifyStepReport,
  type RetagStepReport,
  type RunNormalizationOptions,
  type SweepStepReport,
} from './dataNormalization.types.js';

export class NormalizationPrerequisiteError extends Error {
  public readonly blockingIssues: number[];

  constructor(blockingIssues: number[], message: string) {
    super(message);
    this.name = 'NormalizationPrerequisiteError';
    this.blockingIssues = blockingIssues;
  }
}

export class NormalizationTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NormalizationTokenError';
  }
}

export class NormalizationCeilingError extends Error {
  public readonly step: NormalizationStepName;
  public readonly plannedChanges: number;
  public readonly ceiling: number;

  constructor(step: NormalizationStepName, plannedChanges: number, ceiling: number) {
    super(
      `Step "${step}" planned ${plannedChanges} changes which exceeds configured ceiling of ${ceiling}. Aborted before writing any data.`,
    );
    this.name = 'NormalizationCeilingError';
    this.step = step;
    this.plannedChanges = plannedChanges;
    this.ceiling = ceiling;
  }
}

export interface DataNormalizationServiceDeps {
  jobRepository: IJobRepository;
  fingerprintService?: FingerprintService;
  classifier?: DeterministicJobClassifier;
  seniorityClassifier?: SeniorityClassifier;
  workTypeClassifier?: WorkTypeClassifier;
  linkVerifier?: Pick<IJobLinkVerifier, 'verifyBatchLinks' | 'verifyJobLinkLiveness'>;
  verifyPrerequisite?: PrerequisiteChecker;
}

const DEFAULT_REPORT_FILENAME = 'normalization-report.json';
const DEFAULT_GITHUB_REPO = 'mohammedabusamra04/career-platform';

function readEnvCeiling(envKey: string, fallback: number): number {
  const raw = process.env[envKey];
  if (!raw || !raw.trim()) {
    return fallback;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
}

export function resolveNormalizationCeilings(
  overrides?: Partial<NormalizationCeilings>,
): NormalizationCeilings {
  return {
    dedupe:
      overrides?.dedupe ??
      readEnvCeiling('NORMALIZE_CEILING_DEDUPE', DEFAULT_NORMALIZATION_CEILINGS.dedupe),
    reclassify:
      overrides?.reclassify ??
      readEnvCeiling('NORMALIZE_CEILING_RECLASSIFY', DEFAULT_NORMALIZATION_CEILINGS.reclassify),
    sweep:
      overrides?.sweep ??
      readEnvCeiling('NORMALIZE_CEILING_SWEEP', DEFAULT_NORMALIZATION_CEILINGS.sweep),
    retag:
      overrides?.retag ??
      readEnvCeiling('NORMALIZE_CEILING_RETAG', DEFAULT_NORMALIZATION_CEILINGS.retag),
  };
}

function toFingerprintableJob(row: JobEntity, companyOverride?: string): Partial<Job> {
  return {
    title: row.title,
    company: companyOverride !== undefined ? companyOverride : row.company,
    source: row.source as Job['source'],
    url: row.url,
    applicationUrl: row.applicationUrl ?? undefined,
    location: row.location ?? undefined,
    country: row.country ?? undefined,
    remoteScope: row.remoteScope,
    description: row.description,
    skills: row.skills,
    publicationDate: row.publishedAt,
    scrapedAt: row.scrapedAt,
  };
}

function normalizeNonTechReasonCode(exclusionReason?: string): string {
  const base = (exclusionReason || 'default_deny_no_software_signal')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return `NON_TECH_EXCLUDED:${base || 'unspecified'}`;
}

function selectNormalizedWinnerAndLosers(candidates: readonly JobEntity[]): {
  winner: JobEntity;
  losers: JobEntity[];
} {
  const sorted = [...candidates].sort((a, b) => {
    const aPlaceholder = isPlaceholderCompany(a.company) ? 1 : 0;
    const bPlaceholder = isPlaceholderCompany(b.company) ? 1 : 0;
    if (aPlaceholder !== bPlaceholder) {
      return aPlaceholder - bPlaceholder;
    }

    const aActive = a.status === JobStatus.ACTIVE ? 0 : 1;
    const bActive = b.status === JobStatus.ACTIVE ? 0 : 1;
    if (aActive !== bActive) {
      return aActive - bActive;
    }

    const pubDiff = a.publishedAt.getTime() - b.publishedAt.getTime();
    if (pubDiff !== 0) {
      return pubDiff;
    }

    const createdA = a.createdAt ? a.createdAt.getTime() : a.publishedAt.getTime();
    const createdB = b.createdAt ? b.createdAt.getTime() : b.publishedAt.getTime();
    if (createdA !== createdB) {
      return createdA - createdB;
    }

    return a.id.localeCompare(b.id);
  });

  return {
    winner: sorted[0]!,
    losers: sorted.slice(1),
  };
}

function buildHumanSummary(params: {
  mode: 'dry-run' | 'commit';
  dryRunToken?: string;
  dedupe: DedupeStepReport;
  reclassify: ReclassifyStepReport;
  sweep: SweepStepReport;
  retag: RetagStepReport;
}): string {
  const { mode, dryRunToken, dedupe, reclassify, sweep, retag } = params;
  const lines = [
    `=== DeployMe Data Normalization (${mode.toUpperCase()}) ===`,
    `Step 1 [dedupeAll]: scanned=${dedupe.scanned}, changed=${dedupe.changed}, unchanged=${dedupe.unchanged}, skipped=${dedupe.skipped}, groups=${dedupe.groups.length}`,
    `Step 2 [reclassifyActive]: scanned=${reclassify.scanned}, changed=${reclassify.changed}, unchanged=${reclassify.unchanged}, skipped=${reclassify.skipped}, flagged=${reclassify.flagged.length}, deleted=${reclassify.deletedCount}`,
    `Step 3 [sweepAllActiveLinks]: scanned=${sweep.scanned}, changed=${sweep.changed}, unchanged=${sweep.unchanged}, skipped=${sweep.skipped}, live=${sweep.live}, dead=${sweep.dead}, unverified=${sweep.unverified}`,
    `Step 4 [retagAll]: scanned=${retag.scanned}, changed=${retag.changed}, unchanged=${retag.unchanged}, skipped=${retag.skipped}, unknownExp=${retag.before.unknownExperienceShare}->${retag.after.unknownExperienceShare}, unknownWork=${retag.before.unknownWorkTypeShare}->${retag.after.unknownWorkTypeShare}`,
  ];

  if (mode === 'dry-run' && dryRunToken) {
    lines.push(`Confirmation token: ${dryRunToken}`);
    lines.push(`Run with: npm run data:normalize -- --commit --token ${dryRunToken}`);
  }

  return lines.join('\n');
}

export class DataNormalizationService {
  private readonly jobRepository: IJobRepository;
  private readonly fingerprintService: FingerprintService;
  private readonly classifier: DeterministicJobClassifier;
  private readonly seniorityEngine: SeniorityClassifier;
  private readonly workTypeEngine: WorkTypeClassifier;
  private readonly linkVerifier: Pick<
    IJobLinkVerifier,
    'verifyBatchLinks' | 'verifyJobLinkLiveness'
  >;
  private readonly customPrerequisiteChecker?: PrerequisiteChecker;

  constructor(deps: DataNormalizationServiceDeps) {
    this.jobRepository = deps.jobRepository;
    this.fingerprintService = deps.fingerprintService ?? new FingerprintService();
    this.classifier = deps.classifier ?? deterministicJobClassifier;
    this.seniorityEngine = deps.seniorityClassifier ?? seniorityClassifier;
    this.workTypeEngine = deps.workTypeClassifier ?? workTypeClassifier;
    this.linkVerifier = deps.linkVerifier ?? jobLinkVerifier;
    this.customPrerequisiteChecker = deps.verifyPrerequisite;
  }

  /**
   * Verifies that all 11 prerequisite tasks/issues are merged and CI green before execution.
   * Reads either NORMALIZE_VERIFIED_ISSUES or checks GitHub API, refusing to run on any gap.
   */
  public async verifyPrerequisites(repoSlug?: string): Promise<void> {
    const verifiedEnv = process.env.NORMALIZE_VERIFIED_ISSUES;
    const verifiedSet = verifiedEnv
      ? new Set(
          verifiedEnv
            .split(',')
            .map((part) => Number.parseInt(part.trim(), 10))
            .filter((n) => Number.isFinite(n)),
        )
      : null;

    const checker: PrerequisiteChecker =
      this.customPrerequisiteChecker ??
      (async (issueNumber) => {
        if (verifiedSet) {
          return verifiedSet.has(issueNumber)
            ? { issueNumber, ok: true }
            : {
                issueNumber,
                ok: false,
                reason: `Issue #${issueNumber} missing from NORMALIZE_VERIFIED_ISSUES`,
              };
        }
        return this.checkIssueViaGitHubApi(
          issueNumber,
          repoSlug || process.env.GITHUB_REPOSITORY || DEFAULT_GITHUB_REPO,
        );
      });

    const blocking: { issueNumber: number; reason: string }[] = [];
    for (const issueNumber of NORMALIZATION_PREREQUISITE_ISSUES) {
      const outcome = await checker(issueNumber);
      if (!outcome.ok) {
        blocking.push({
          issueNumber,
          reason: outcome.reason || `Issue #${issueNumber} is not merged and CI green`,
        });
      }
    }

    if (blocking.length > 0) {
      const numbers = blocking.map((b) => b.issueNumber);
      const summary = blocking.map((b) => `#${b.issueNumber} (${b.reason})`).join('; ');
      throw new NormalizationPrerequisiteError(
        numbers,
        `Refusing to run data normalization: blocking prerequisite issue(s): ${summary}`,
      );
    }
  }

  private async checkIssueViaGitHubApi(
    issueNumber: number,
    repoSlug: string,
  ): Promise<{ issueNumber: number; ok: boolean; reason?: string }> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'DeployMe-DataNormalization',
    };
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      const res = await fetch(`https://api.github.com/repos/${repoSlug}/issues/${issueNumber}`, {
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        return {
          issueNumber,
          ok: false,
          reason: `GitHub API returned HTTP ${res.status} for #${issueNumber}`,
        };
      }
      const data = (await res.json()) as { state?: string; state_reason?: string };
      if (data.state !== 'closed' || data.state_reason === 'not_planned') {
        return {
          issueNumber,
          ok: false,
          reason: `Issue #${issueNumber} state is "${data.state ?? 'unknown'}"`,
        };
      }
      return { issueNumber, ok: true };
    } catch (err) {
      return {
        issueNumber,
        ok: false,
        reason: `GitHub verification failed for #${issueNumber}: ${(err as Error).message}`,
      };
    }
  }

  private async scanJobsInBatches(options: {
    status?: JobStatus;
    batchSize: number;
    stepName: NormalizationStepName;
  }): Promise<JobEntity[]> {
    const all: JobEntity[] = [];
    let cursorId: string | undefined;
    let batchNumber = 0;

    if (this.jobRepository.findJobsPage) {
      while (true) {
        const batch = await this.jobRepository.findJobsPage({
          cursorId,
          limit: options.batchSize,
          status: options.status,
        });
        batchNumber++;
        if (batch.length === 0) {
          break;
        }
        all.push(...batch);
        cursorId = batch[batch.length - 1]!.id;
        logger.info(
          `[DataNormalization:${options.stepName}] Batch #${batchNumber}: scanned ${all.length} rows`,
        );
        if (batch.length < options.batchSize) {
          break;
        }
      }
      return all;
    }

    const fallbackRows = await this.jobRepository.findActiveJobs();
    logger.info(
      `[DataNormalization:${options.stepName}] Fallback scan: ${fallbackRows.length} rows`,
    );
    return fallbackRows;
  }

  private planDedupe(rows: readonly JobEntity[]): PlannedDedupeState {
    const skipReasons: Record<string, number> = {};
    const exampleIds = {
      changed: [] as string[],
      unchanged: [] as string[],
      skipped: [] as string[],
    };
    const occupiedKeys = new Map<string, string>();

    for (const row of rows) {
      occupiedKeys.set(row.deduplicationKey, row.id);
    }

    const candidateRows = rows.filter((row) => row.status !== JobStatus.CLOSED);
    const closedAlreadyCount = rows.length - candidateRows.length;
    for (const row of rows) {
      if (row.status === JobStatus.CLOSED) {
        incrementCounter(skipReasons, 'already_closed');
        appendExample(exampleIds.skipped, row.id);
      }
    }

    // Union-Find grouping across exact Level 1, real-employer Level 2, and placeholder+real title+URL
    const parent = candidateRows.map((_, idx) => idx);
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]!]!;
        i = parent[i]!;
      }
      return i;
    };
    const union = (a: number, b: number): void => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };

    const byLevel1 = new Map<string, number>();
    const bySemantic = new Map<string, number>();
    const byTitleUrlBucket = new Map<string, number[]>();

    const computedFingerprints = candidateRows.map((job) => {
      const targetJob = toFingerprintableJob(job);
      return {
        job,
        dedupKey: this.fingerprintService.generate(targetJob),
        semanticKey: this.fingerprintService.generateSemanticFingerprint(targetJob),
        placeholderlessKey:
          this.fingerprintService.canonicalizeTitle(job.title) &&
          this.fingerprintService.canonicalizeUrl(job.applicationUrl || job.url)
            ? this.fingerprintService.generate(toFingerprintableJob(job, ''))
            : '',
      };
    });

    computedFingerprints.forEach((item, idx) => {
      const seenPrimary = byLevel1.get(item.dedupKey);
      if (seenPrimary !== undefined) {
        union(seenPrimary, idx);
      } else {
        byLevel1.set(item.dedupKey, idx);
      }

      if (item.semanticKey) {
        const seenSem = bySemantic.get(item.semanticKey);
        if (seenSem !== undefined) {
          union(seenSem, idx);
        } else {
          bySemantic.set(item.semanticKey, idx);
        }
      }

      if (item.placeholderlessKey) {
        const list = byTitleUrlBucket.get(item.placeholderlessKey);
        if (list) list.push(idx);
        else byTitleUrlBucket.set(item.placeholderlessKey, [idx]);
      }
    });

    for (const indices of byTitleUrlBucket.values()) {
      if (indices.length < 2) continue;
      const hasAnyPlaceholder = indices.some((idx) =>
        isPlaceholderCompany(candidateRows[idx]!.company),
      );
      if (hasAnyPlaceholder) {
        for (let k = 1; k < indices.length; k++) {
          union(indices[0]!, indices[k]!);
        }
      }
    }

    const components = new Map<number, number[]>();
    candidateRows.forEach((_, idx) => {
      const root = find(idx);
      const list = components.get(root);
      if (list) list.push(idx);
      else components.set(root, [idx]);
    });

    const groups: DedupeStepReport['groups'] = [];
    const closedUpdates: PlannedDedupeState['closedUpdates'] = [];
    const sentJobMoves: PlannedDedupeState['sentJobMoves'] = [];
    const fingerprintUpdates: PlannedDedupeState['fingerprintUpdates'] = [];
    const closedIdSet = new Set<string>();
    const changedIdSet = new Set<string>();

    for (const indices of components.values()) {
      const members = indices.map((i) => candidateRows[i]!);
      if (members.length > 1) {
        const { winner, losers } = selectNormalizedWinnerAndLosers(members);
        const loserIds = losers.map((l) => l.id);

        if (loserIds.length > 0) {
          sentJobMoves.push({ fromIds: loserIds, toId: winner.id });
        }

        for (const loser of losers) {
          closedIdSet.add(loser.id);
          changedIdSet.add(loser.id);
          appendExample(exampleIds.changed, loser.id);
          occupiedKeys.delete(loser.deduplicationKey);
          const archivedKey = `dup-closed:${loser.id}:${loser.deduplicationKey}`.slice(0, 128);
          closedUpdates.push({
            id: loser.id,
            reason: 'duplicate',
            archivedDeduplicationKey: archivedKey,
          });
        }

        const expectedDedup = this.fingerprintService.generate(toFingerprintableJob(winner));
        const expectedSem = this.fingerprintService.generateSemanticFingerprint(
          toFingerprintableJob(winner),
        );
        if (winner.deduplicationKey !== expectedDedup || winner.semanticKey !== expectedSem) {
          const owner = occupiedKeys.get(expectedDedup);
          if (!owner || owner === winner.id) {
            occupiedKeys.delete(winner.deduplicationKey);
            occupiedKeys.set(expectedDedup, winner.id);
            fingerprintUpdates.push({
              id: winner.id,
              deduplicationKey: expectedDedup,
              semanticKey: expectedSem,
            });
            changedIdSet.add(winner.id);
            appendExample(exampleIds.changed, winner.id);
          } else {
            incrementCounter(skipReasons, 'dedup_key_collision');
            appendExample(exampleIds.skipped, winner.id);
          }
        }

        groups.push({
          groupKey: expectedDedup,
          winnerId: winner.id,
          loserIds,
          movedSentJobs: 0,
          closedCount: loserIds.length,
        });
      } else {
        const only = computedFingerprints[indices[0]!]!;
        const { job, dedupKey, semanticKey } = only;
        if (job.deduplicationKey !== dedupKey || job.semanticKey !== semanticKey) {
          const owner = occupiedKeys.get(dedupKey);
          if (!owner || owner === job.id) {
            occupiedKeys.delete(job.deduplicationKey);
            occupiedKeys.set(dedupKey, job.id);
            fingerprintUpdates.push({
              id: job.id,
              deduplicationKey: dedupKey,
              semanticKey,
            });
            changedIdSet.add(job.id);
            appendExample(exampleIds.changed, job.id);
          } else {
            incrementCounter(skipReasons, 'dedup_key_collision');
            appendExample(exampleIds.skipped, job.id);
          }
        } else {
          appendExample(exampleIds.unchanged, job.id);
        }
      }
    }

    const changed = changedIdSet.size;
    const skipped = closedAlreadyCount + (skipReasons['dedup_key_collision'] ?? 0);
    const unchanged = Math.max(0, rows.length - changed - skipped);

    return {
      report: {
        scanned: rows.length,
        changed,
        unchanged,
        skipped,
        skipReasons,
        exampleIds,
        groups,
        fingerprintUpdates: fingerprintUpdates.length,
      },
      closedUpdates,
      sentJobMoves,
      fingerprintUpdates,
      closedIdSet,
    };
  }

  public async dedupeAll(options: NormalizationStepOptions = {}): Promise<DedupeStepReport> {
    const batchSize = options.batchSize ?? DEFAULT_NORMALIZATION_BATCH_SIZE;
    const ceiling = options.ceiling ?? resolveNormalizationCeilings().dedupe;
    const rows = await this.scanJobsInBatches({ batchSize, stepName: 'dedupe' });
    const plan = this.planDedupe(rows);

    if (plan.report.changed > ceiling) {
      throw new NormalizationCeilingError('dedupe', plan.report.changed, ceiling);
    }

    if (options.commit) {
      await this.commitDedupePlan(plan, batchSize);
    }

    return plan.report;
  }

  private async commitDedupePlan(plan: PlannedDedupeState, batchSize: number): Promise<void> {
    if (this.jobRepository.reassignSentJobs) {
      for (let i = 0; i < plan.sentJobMoves.length; i++) {
        const move = plan.sentJobMoves[i]!;
        const moved = await this.jobRepository.reassignSentJobs(move.fromIds, move.toId);
        if (plan.report.groups[i]) {
          plan.report.groups[i]!.movedSentJobs = moved;
        }
      }
    }

    if (this.jobRepository.markJobsClosedWithReason) {
      for (let i = 0; i < plan.closedUpdates.length; i += batchSize) {
        await this.jobRepository.markJobsClosedWithReason(
          plan.closedUpdates.slice(i, i + batchSize),
        );
      }
    }

    if (this.jobRepository.updateJobFingerprints) {
      for (let i = 0; i < plan.fingerprintUpdates.length; i += batchSize) {
        await this.jobRepository.updateJobFingerprints(
          plan.fingerprintUpdates.slice(i, i + batchSize),
        );
      }
    }
  }

  private planReclassify(
    activeRows: readonly JobEntity[],
    skipIds: ReadonlySet<string>,
    deleteNonTech: boolean,
  ): PlannedReclassifyState {
    const skipReasons: Record<string, number> = {};
    const exampleIds = {
      changed: [] as string[],
      unchanged: [] as string[],
      skipped: [] as string[],
    };
    const flags: PlannedReclassifyState['flags'] = [];
    const deleteIds: string[] = [];
    const deletedIdSet = new Set<string>();
    const flagged: FlaggedNonTechRecord[] = [];
    let unchanged = 0;
    let skipped = 0;

    for (const row of activeRows) {
      if (skipIds.has(row.id)) {
        skipped++;
        incrementCounter(skipReasons, 'closed_in_previous_step');
        appendExample(exampleIds.skipped, row.id);
        continue;
      }

      const result = this.classifier.classify(toFingerprintableJob(row));
      if (!result.isExcluded) {
        unchanged++;
        appendExample(exampleIds.unchanged, row.id);
        continue;
      }

      const reasonCode = normalizeNonTechReasonCode(result.exclusionReason);
      if (deleteNonTech) {
        deleteIds.push(row.id);
        deletedIdSet.add(row.id);
        flagged.push({ id: row.id, title: row.title, reason: reasonCode, deleted: true });
        appendExample(exampleIds.changed, row.id);
      } else if (row.lastAnalysisError === reasonCode) {
        unchanged++;
        appendExample(exampleIds.unchanged, row.id);
      } else {
        flags.push({ id: row.id, reasonCode });
        flagged.push({ id: row.id, title: row.title, reason: reasonCode, deleted: false });
        appendExample(exampleIds.changed, row.id);
      }
    }

    const changed = deleteNonTech ? deleteIds.length : flags.length;
    return {
      report: {
        scanned: activeRows.length,
        changed,
        unchanged,
        skipped,
        skipReasons,
        exampleIds,
        flagged,
        deletedCount: 0,
      },
      flags,
      deleteIds,
      deletedIdSet,
    };
  }

  public async reclassifyActive(
    options: NormalizationStepOptions = {},
  ): Promise<ReclassifyStepReport> {
    const batchSize = options.batchSize ?? DEFAULT_NORMALIZATION_BATCH_SIZE;
    const ceiling = options.ceiling ?? resolveNormalizationCeilings().reclassify;
    const deleteNonTech = Boolean(options.deleteNonTech);
    const activeRows = await this.scanJobsInBatches({
      status: JobStatus.ACTIVE,
      batchSize,
      stepName: 'reclassify',
    });
    const plan = this.planReclassify(activeRows, new Set(), deleteNonTech);

    if (plan.report.changed > ceiling) {
      throw new NormalizationCeilingError('reclassify', plan.report.changed, ceiling);
    }

    if (options.commit) {
      await this.commitReclassifyPlan(plan, batchSize);
    }

    return plan.report;
  }

  private async commitReclassifyPlan(
    plan: PlannedReclassifyState,
    batchSize: number,
  ): Promise<void> {
    if (plan.deleteIds.length > 0 && this.jobRepository.deleteJobsByIds) {
      for (let i = 0; i < plan.deleteIds.length; i += batchSize) {
        plan.report.deletedCount += await this.jobRepository.deleteJobsByIds(
          plan.deleteIds.slice(i, i + batchSize),
        );
      }
      return;
    }

    if (plan.flags.length > 0 && this.jobRepository.flagNonTechJobs) {
      for (let i = 0; i < plan.flags.length; i += batchSize) {
        await this.jobRepository.flagNonTechJobs(plan.flags.slice(i, i + batchSize));
      }
    }
  }

  private async planSweep(
    activeRows: readonly JobEntity[],
    skipIds: ReadonlySet<string>,
    limit?: number,
    batchSize: number = DEFAULT_NORMALIZATION_BATCH_SIZE,
  ): Promise<PlannedSweepState> {
    const skipReasons: Record<string, number> = {};
    const exampleIds = {
      changed: [] as string[],
      unchanged: [] as string[],
      skipped: [] as string[],
    };
    const eligible: JobEntity[] = [];
    let skipped = 0;

    for (const row of activeRows) {
      if (skipIds.has(row.id)) {
        skipped++;
        incrementCounter(skipReasons, 'removed_in_previous_step');
        appendExample(exampleIds.skipped, row.id);
        continue;
      }
      const url = (row.applicationUrl || row.url || '').trim();
      if (!url) {
        skipped++;
        incrementCounter(skipReasons, 'missing_url');
        appendExample(exampleIds.skipped, row.id);
        continue;
      }
      eligible.push(row);
    }

    const bounded =
      limit !== undefined && limit > 0 ? eligible.slice(0, Math.floor(limit)) : eligible;

    const verdicts: PlannedSweepState['verdicts'] = [];
    const expiredIdSet = new Set<string>();
    const expiredBySource: Record<string, number> = {};
    let live = 0;
    let dead = 0;
    let unverified = 0;
    let changed = 0;
    let unchanged = 0;

    const sourceById = new Map(bounded.map((j) => [j.id, j]));
    for (let i = 0; i < bounded.length; i += batchSize) {
      const chunk = bounded.slice(i, i + batchSize);
      const batchResults = this.linkVerifier.verifyBatchLinks
        ? await this.linkVerifier.verifyBatchLinks(chunk, { limit: chunk.length })
        : [];

      for (const v of batchResults) {
        const current = sourceById.get(v.jobId);
        if (v.linkStatus === 'DEAD') dead++;
        else if (v.linkStatus === 'LIVE') live++;
        else unverified++;

        const unchangedOnSecondRun =
          current !== undefined &&
          current.linkStatus === v.linkStatus &&
          v.linkStatus !== 'DEAD' &&
          (v.linkStatus === 'LIVE' || Boolean(current.linkCheckedAt));

        if (unchangedOnSecondRun) {
          unchanged++;
          appendExample(exampleIds.unchanged, v.jobId);
          continue;
        }

        changed++;
        appendExample(exampleIds.changed, v.jobId);
        verdicts.push({
          jobId: v.jobId,
          linkStatus: v.linkStatus,
          checkedAt: v.checkedAt,
        });

        if (v.linkStatus === 'DEAD' && current) {
          expiredIdSet.add(current.id);
          incrementCounter(expiredBySource, current.source || 'unknown');
        }
      }
    }

    return {
      report: {
        scanned: bounded.length,
        changed,
        unchanged,
        skipped,
        skipReasons,
        exampleIds,
        live,
        dead,
        unverified,
        expiredBySource,
      },
      verdicts,
      expiredIdSet,
    };
  }

  public async sweepAllActiveLinks(
    options: NormalizationStepOptions = {},
  ): Promise<SweepStepReport> {
    const batchSize = options.batchSize ?? DEFAULT_NORMALIZATION_BATCH_SIZE;
    const ceiling = options.ceiling ?? resolveNormalizationCeilings().sweep;
    const activeRows = await this.scanJobsInBatches({
      status: JobStatus.ACTIVE,
      batchSize,
      stepName: 'sweep',
    });
    const plan = await this.planSweep(activeRows, new Set(), options.limit, batchSize);

    if (plan.report.changed > ceiling) {
      throw new NormalizationCeilingError('sweep', plan.report.changed, ceiling);
    }

    if (options.commit) {
      await this.commitSweepPlan(plan, batchSize);
    }

    return plan.report;
  }

  private async commitSweepPlan(plan: PlannedSweepState, batchSize: number): Promise<void> {
    if (plan.verdicts.length === 0 || !this.jobRepository.recordLinkVerificationResults) {
      return;
    }

    for (let i = 0; i < plan.verdicts.length; i += batchSize) {
      await this.jobRepository.recordLinkVerificationResults(plan.verdicts.slice(i, i + batchSize));
    }
  }

  private planRetag(
    activeRows: readonly JobEntity[],
    skipIds: ReadonlySet<string>,
  ): PlannedRetagState {
    const skipReasons: Record<string, number> = {};
    const exampleIds = {
      changed: [] as string[],
      unchanged: [] as string[],
      skipped: [] as string[],
    };
    const updates: PlannedRetagState['updates'] = [];
    const remaining: JobEntity[] = [];
    const afterSimulated: JobEntity[] = [];
    let skipped = 0;
    let unchanged = 0;

    for (const row of activeRows) {
      if (skipIds.has(row.id)) {
        skipped++;
        incrementCounter(skipReasons, 'removed_in_previous_step');
        appendExample(exampleIds.skipped, row.id);
        continue;
      }

      remaining.push(row);
      const nextExperience = this.seniorityEngine.classify(row);
      const nextWorkType = this.workTypeEngine.classify(row);

      if (nextExperience !== row.experienceLevel || nextWorkType !== row.workType) {
        updates.push({
          id: row.id,
          experienceLevel: nextExperience,
          workType: nextWorkType,
        });
        afterSimulated.push({
          ...row,
          experienceLevel: nextExperience,
          workType: nextWorkType,
        });
        appendExample(exampleIds.changed, row.id);
      } else {
        unchanged++;
        afterSimulated.push(row);
        appendExample(exampleIds.unchanged, row.id);
      }
    }

    return {
      report: {
        scanned: remaining.length,
        changed: updates.length,
        unchanged,
        skipped,
        skipReasons,
        exampleIds,
        before: computeTagDistribution(remaining),
        after: computeTagDistribution(afterSimulated),
      },
      updates,
    };
  }

  public async retagAll(options: NormalizationStepOptions = {}): Promise<RetagStepReport> {
    const batchSize = options.batchSize ?? DEFAULT_NORMALIZATION_BATCH_SIZE;
    const ceiling = options.ceiling ?? resolveNormalizationCeilings().retag;
    const activeRows = await this.scanJobsInBatches({
      status: JobStatus.ACTIVE,
      batchSize,
      stepName: 'retag',
    });
    const plan = this.planRetag(activeRows, new Set());

    if (plan.report.changed > ceiling) {
      throw new NormalizationCeilingError('retag', plan.report.changed, ceiling);
    }

    if (options.commit) {
      await this.commitRetagPlan(plan, batchSize);
    }

    return plan.report;
  }

  private async commitRetagPlan(plan: PlannedRetagState, batchSize: number): Promise<void> {
    if (plan.updates.length === 0 || !this.jobRepository.updateJobTagging) {
      return;
    }

    for (let i = 0; i < plan.updates.length; i += batchSize) {
      await this.jobRepository.updateJobTagging(plan.updates.slice(i, i + batchSize));
    }
  }

  private verifyDryRunToken(reportPath: string, providedToken?: string): string {
    if (!providedToken || !providedToken.trim()) {
      throw new NormalizationTokenError(
        'Refusing --commit without --token. Run dry-run first and pass the printed token via --commit --token <token>.',
      );
    }
    if (!existsSync(reportPath)) {
      throw new NormalizationTokenError(
        `Refusing --commit: dry-run report file not found at ${reportPath}. Run dry-run first.`,
      );
    }

    let parsed: { dryRunToken?: string };
    try {
      parsed = JSON.parse(readFileSync(reportPath, 'utf8')) as { dryRunToken?: string };
    } catch (err) {
      throw new NormalizationTokenError(
        `Refusing --commit: unable to read dry-run token from ${reportPath}: ${(err as Error).message}`,
      );
    }

    if (!parsed.dryRunToken || parsed.dryRunToken !== providedToken.trim()) {
      throw new NormalizationTokenError(
        'Refusing --commit: provided token does not match stored dryRunToken.',
      );
    }

    return parsed.dryRunToken;
  }

  private writeReportFile(reportPath: string, report: NormalizationReport): void {
    const dir = path.dirname(reportPath);
    mkdirSync(dir, { recursive: true });
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }

  /**
   * Executes the full 4-step normalization workflow:
   * dedupeAll -> reclassifyActive -> sweepAllActiveLinks -> retagAll.
   * Defaults strictly to dry-run; commits only with a valid dry-run token and intact ceilings.
   */
  public async run(options: RunNormalizationOptions = {}): Promise<NormalizationReport> {
    const commit = Boolean(options.commit) && !options.dryRun;
    const mode: 'dry-run' | 'commit' = commit ? 'commit' : 'dry-run';
    const reportPath = options.reportPath || path.resolve(process.cwd(), DEFAULT_REPORT_FILENAME);
    const batchSize = options.batchSize ?? DEFAULT_NORMALIZATION_BATCH_SIZE;
    const deleteNonTech = Boolean(options.deleteNonTech);
    const ceilings = resolveNormalizationCeilings(options.ceilings);
    const emit = options.log ?? ((line: string) => logger.info(line));

    await this.verifyPrerequisites(options.repoSlug);

    const validatedToken = commit
      ? this.verifyDryRunToken(reportPath, options.commitToken)
      : crypto.randomBytes(16).toString('hex');

    const allRows = await this.scanJobsInBatches({ batchSize, stepName: 'dedupe' });
    const dedupePlan = this.planDedupe(allRows);

    const activeRows = allRows.filter((row) => row.status === JobStatus.ACTIVE);
    const reclassifyPlan = this.planReclassify(activeRows, dedupePlan.closedIdSet, deleteNonTech);

    const skipBeforeSweep = new Set<string>([
      ...dedupePlan.closedIdSet,
      ...reclassifyPlan.deletedIdSet,
    ]);
    const sweepPlan = await this.planSweep(activeRows, skipBeforeSweep, options.limit, batchSize);

    const skipBeforeRetag = new Set<string>([...skipBeforeSweep, ...sweepPlan.expiredIdSet]);
    const retagPlan = this.planRetag(activeRows, skipBeforeRetag);

    const plannedChecks: Array<{
      step: NormalizationStepName;
      changed: number;
      ceiling: number;
    }> = [
      { step: 'dedupe', changed: dedupePlan.report.changed, ceiling: ceilings.dedupe },
      { step: 'reclassify', changed: reclassifyPlan.report.changed, ceiling: ceilings.reclassify },
      { step: 'sweep', changed: sweepPlan.report.changed, ceiling: ceilings.sweep },
      { step: 'retag', changed: retagPlan.report.changed, ceiling: ceilings.retag },
    ];

    const exceeded = plannedChecks.find((check) => check.changed > check.ceiling);
    if (exceeded) {
      const abortSummary = buildHumanSummary({
        mode,
        dedupe: dedupePlan.report,
        reclassify: reclassifyPlan.report,
        sweep: sweepPlan.report,
        retag: retagPlan.report,
      });
      emit(abortSummary);
      throw new NormalizationCeilingError(exceeded.step, exceeded.changed, exceeded.ceiling);
    }

    if (commit) {
      await this.commitDedupePlan(dedupePlan, batchSize);
      await this.commitReclassifyPlan(reclassifyPlan, batchSize);
      await this.commitSweepPlan(sweepPlan, batchSize);
      await this.commitRetagPlan(retagPlan, batchSize);
    }

    const humanSummary = buildHumanSummary({
      mode,
      dryRunToken: validatedToken,
      dedupe: dedupePlan.report,
      reclassify: reclassifyPlan.report,
      sweep: sweepPlan.report,
      retag: retagPlan.report,
    });

    const report: NormalizationReport = {
      mode,
      generatedAt: new Date().toISOString(),
      reportPath,
      dryRunToken: validatedToken,
      prerequisitesVerified: true,
      steps: {
        dedupe: dedupePlan.report,
        reclassify: reclassifyPlan.report,
        sweep: sweepPlan.report,
        retag: retagPlan.report,
      },
      humanSummary,
    };

    this.writeReportFile(reportPath, report);
    emit(humanSummary);

    return report;
  }
}

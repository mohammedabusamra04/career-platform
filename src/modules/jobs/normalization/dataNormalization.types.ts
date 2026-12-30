import type { ExperienceLevel, WorkType } from '../../../shared/types/domain.types.js';
import type { JobEntity } from '../repositories/job.repository.interface.js';

/**
 * Documented list of all 11 prerequisite tasks/issues that must be merged and CI green
 * before whole-table normalization may execute.
 */
export const NORMALIZATION_PREREQUISITE_ISSUES = [
  321, // TASK-76: Public Surface Abuse Protection
  311, // TASK-73.1: Unhide Inventory & 30d Window
  312, // TASK-73.2: Re-queue and Recover Stuck Analyses
  317, // TASK-75.1: Nightly Link Liveness Sweep
  318, // TASK-75.2: MENA-First Default Feed & Working LOCAL Filter
  313, // TASK-73.3: Honest Published Dates
  314, // TASK-74.1: Dedupe on Title + URL & Drop Placeholder Companies
  315, // TASK-74.2: Default-Deny Classification for Non-Tech Roles
  322, // TASK-77: Reliable Deploys & Honest Health
  316, // TASK-74.3: Experience & Work-Type Tagging Quality
  323, // TASK-78: Code Safety Net
] as const;

export const MAX_REPORT_EXAMPLE_IDS = 20;
export const DEFAULT_NORMALIZATION_BATCH_SIZE = 200;

export const DEFAULT_NORMALIZATION_CEILINGS: NormalizationCeilings = {
  dedupe: 1000,
  reclassify: 500,
  sweep: 2000,
  retag: 2500,
};

export interface NormalizationCeilings {
  dedupe: number;
  reclassify: number;
  sweep: number;
  retag: number;
}

export type NormalizationStepName = 'dedupe' | 'reclassify' | 'sweep' | 'retag';

export interface StepExampleIds {
  changed: string[];
  unchanged: string[];
  skipped: string[];
}

export interface StepCountsReport {
  scanned: number;
  changed: number;
  unchanged: number;
  skipped: number;
  skipReasons: Record<string, number>;
  exampleIds: StepExampleIds;
}

export interface DedupeGroupReport {
  groupKey: string;
  winnerId: string;
  loserIds: string[];
  movedSentJobs: number;
  closedCount: number;
}

export interface DedupeStepReport extends StepCountsReport {
  groups: DedupeGroupReport[];
  fingerprintUpdates: number;
}

export interface FlaggedNonTechRecord {
  id: string;
  title: string;
  reason: string;
  deleted: boolean;
}

export interface ReclassifyStepReport extends StepCountsReport {
  flagged: FlaggedNonTechRecord[];
  deletedCount: number;
}

export interface SweepStepReport extends StepCountsReport {
  live: number;
  dead: number;
  unverified: number;
  expiredBySource: Record<string, number>;
}

export interface TagDistribution {
  total: number;
  experienceLevel: Record<string, number>;
  workType: Record<string, number>;
  unknownExperienceShare: number;
  unknownWorkTypeShare: number;
}

export interface RetagStepReport extends StepCountsReport {
  before: TagDistribution;
  after: TagDistribution;
}

export interface NormalizationReport {
  mode: 'dry-run' | 'commit';
  generatedAt: string;
  reportPath: string;
  dryRunToken?: string;
  prerequisitesVerified: boolean;
  steps: {
    dedupe: DedupeStepReport;
    reclassify: ReclassifyStepReport;
    sweep: SweepStepReport;
    retag: RetagStepReport;
  };
  humanSummary: string;
}

export interface PrerequisiteCheckResult {
  issueNumber: number;
  ok: boolean;
  reason?: string;
}

export type PrerequisiteChecker = (issueNumber: number) => Promise<PrerequisiteCheckResult>;

export interface NormalizationStepOptions {
  commit?: boolean;
  batchSize?: number;
  limit?: number;
  ceiling?: number;
  deleteNonTech?: boolean;
}

export interface RunNormalizationOptions {
  commit?: boolean;
  dryRun?: boolean;
  commitToken?: string;
  reportPath?: string;
  limit?: number;
  batchSize?: number;
  deleteNonTech?: boolean;
  ceilings?: Partial<NormalizationCeilings>;
  repoSlug?: string;
  log?: (line: string) => void;
}

export interface PlannedDedupeState {
  report: DedupeStepReport;
  closedUpdates: Array<{
    id: string;
    reason: string;
    archivedDeduplicationKey?: string;
  }>;
  sentJobMoves: Array<{ fromIds: string[]; toId: string }>;
  fingerprintUpdates: Array<{
    id: string;
    deduplicationKey: string;
    semanticKey: string;
  }>;
  closedIdSet: Set<string>;
}

export interface PlannedReclassifyState {
  report: ReclassifyStepReport;
  flags: Array<{ id: string; reasonCode: string }>;
  deleteIds: string[];
  deletedIdSet: Set<string>;
}

export interface PlannedSweepState {
  report: SweepStepReport;
  verdicts: Array<{ jobId: string; linkStatus: 'LIVE' | 'DEAD' | 'UNVERIFIED'; checkedAt: Date }>;
  expiredIdSet: Set<string>;
}

export interface PlannedRetagState {
  report: RetagStepReport;
  updates: Array<{ id: string; experienceLevel: ExperienceLevel; workType: WorkType }>;
}

export function appendExample(target: string[], id: string): void {
  if (target.length < MAX_REPORT_EXAMPLE_IDS && !target.includes(id)) {
    target.push(id);
  }
}

export function incrementCounter(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

export function computeTagDistribution(rows: readonly JobEntity[]): TagDistribution {
  const experienceLevel: Record<string, number> = {};
  const workType: Record<string, number> = {};

  for (const row of rows) {
    incrementCounter(experienceLevel, row.experienceLevel);
    incrementCounter(workType, row.workType);
  }

  const total = rows.length;
  const unknownExp = experienceLevel['UNKNOWN'] ?? 0;
  const unknownWork = workType['UNKNOWN'] ?? 0;

  return {
    total,
    experienceLevel,
    workType,
    unknownExperienceShare: total > 0 ? Number((unknownExp / total).toFixed(4)) : 0,
    unknownWorkTypeShare: total > 0 ? Number((unknownWork / total).toFixed(4)) : 0,
  };
}

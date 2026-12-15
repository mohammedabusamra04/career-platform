import type { PrismaClient } from '@prisma/client';
import ms from 'ms';
import { prisma as defaultPrisma } from './prisma.service.js';
import { verifyJobLinkLiveness } from '../../modules/jobs/job.linkVerifier.js';
import { isPaywalledOrMiddlemanUrl } from '../../modules/jobs/sanitization/urlSanitizer.js';
import { negativeExclusionMatcher } from '../../modules/jobs/classifier/negativeExclusion.matcher.js';
import {
  DeterministicJobClassifier,
  deterministicJobClassifier,
} from '../../modules/jobs/classifier/job.classifier.js';
import type { Cache } from '../../cache/cache.interface.js';
import logger from '../utils/logger.js';

export const RETENTION_POLICIES = {
  SENT_JOBS: ms('60d'),
  CLOSED_JOBS: ms('30d'),
  EXPIRED_JOBS: ms('21d'),
  DELIVERY_SLOTS: ms('30d'),
  ACTIVE_JOB_MAX_AGE_DAYS: 21,
  UNSEEN_JOB_EXPIRY_DAYS: 14,
} as const;

export interface PruningOptions {
  sentJobsRetentionMs?: number;
  closedJobsRetentionMs?: number;
  expiredJobsRetentionMs?: number;
  deliverySlotsRetentionMs?: number;
  activeJobMaxAgeDays?: number;
  unseenJobExpiryDays?: number;
  now?: Date;
  cache?: Cache | null;
  verifyAggregatorLinks?: boolean;
}
export interface PruningStats {
  lastRunAt: string | null;
  lastExpiredJobsDeleted: number;
  lastClosedJobsDeleted: number;
  lastTotalDeleted: number;
  totalExpiredDeletedSinceBoot: number;
}

const pruningStats: PruningStats = {
  lastRunAt: null,
  lastExpiredJobsDeleted: 0,
  lastClosedJobsDeleted: 0,
  lastTotalDeleted: 0,
  totalExpiredDeletedSinceBoot: 0,
};

export function getLastPruningStats(): PruningStats {
  return { ...pruningStats };
}

export interface PruningResult {
  sentJobsDeleted: number;
  closedJobsDeleted: number;
  expiredJobsDeleted?: number;
  deliverySlotsDeleted: number;
  staleJobsExpired: number;
  unseenJobsExpired?: number;
  deadLinksExpired: number;
  closedNonTechJobs?: number;
  correctedSources?: number;
  totalDeleted: number;
  durationMs: number;
}

export class PruningService {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  /**
   * Prunes SentJob records older than retention threshold (default: ms('60d')).
   */
  public async pruneSentJobs(
    retentionMs: number = RETENTION_POLICIES.SENT_JOBS,
    now: Date = new Date(),
  ): Promise<number> {
    const cutoff = new Date(now.getTime() - retentionMs);

    const result = await this.db.sentJob.deleteMany({
      where: {
        sentAt: {
          lt: cutoff,
        },
      },
    });

    return result.count;
  }

  /**
   * Prunes CLOSED Job records older than retention threshold (default: ms('30d')).
   * Note: Active and expired jobs are preserved.
   */
  public async pruneClosedJobs(
    retentionMs: number = RETENTION_POLICIES.CLOSED_JOBS,
    now: Date = new Date(),
  ): Promise<number> {
    const cutoff = new Date(now.getTime() - retentionMs);

    const result = await this.db.job.deleteMany({
      where: {
        status: 'CLOSED',
        lastSeenAt: {
          lt: cutoff,
        },
      },
    });

    return result.count;
  }

  /**
   * Prunes EXPIRED Job records older than retention threshold (default: ms('21d')).
   */
  public async pruneExpiredJobs(
    retentionMs: number = RETENTION_POLICIES.EXPIRED_JOBS,
    now: Date = new Date(),
  ): Promise<number> {
    const cutoff = new Date(now.getTime() - retentionMs);

    const result = await this.db.job.deleteMany({
      where: {
        status: 'EXPIRED',
        lastSeenAt: {
          lt: cutoff,
        },
      },
    });

    return result.count;
  }

  /**
   * Marks unseen ACTIVE jobs whose lastSeenAt is older than unseenDays (default: 14 days) as EXPIRED.
   */
  public async markUnseenActiveJobsAsExpired(
    unseenDays: number = RETENTION_POLICIES.UNSEEN_JOB_EXPIRY_DAYS,
    now: Date = new Date(),
  ): Promise<number> {
    const cutoff = new Date(now.getTime() - ms(`${unseenDays}d`));

    const result = await this.db.job.updateMany({
      where: {
        status: 'ACTIVE',
        lastSeenAt: { lt: cutoff },
      },
      data: {
        status: 'EXPIRED',
      },
    });

    return result.count;
  }

  /**
   * Prunes DeliverySlot (and cascading DigestDelivery) records older than retention threshold (default: ms('30d')).
   */
  public async pruneDeliverySlots(
    retentionMs: number = RETENTION_POLICIES.DELIVERY_SLOTS,
    now: Date = new Date(),
  ): Promise<number> {
    const cutoff = new Date(now.getTime() - retentionMs);

    const result = await this.db.deliverySlot.deleteMany({
      where: {
        scheduledTime: {
          lt: cutoff,
        },
      },
    });

    return result.count;
  }

  /**
   * Marks stored ACTIVE jobs older than retention threshold (default: 21 days) as EXPIRED.
   */
  public async markStaleActiveJobsAsExpired(
    retentionDays: number = RETENTION_POLICIES.ACTIVE_JOB_MAX_AGE_DAYS,
    now: Date = new Date(),
  ): Promise<number> {
    const cutoff = new Date(now.getTime() - ms(`${retentionDays}d`));

    const result = await this.db.job.updateMany({
      where: {
        status: 'ACTIVE',
        publishedAt: { lt: cutoff },
      },
      data: {
        status: 'EXPIRED',
      },
    });

    return result.count;
  }

  /**
   * Cleans invalid active jobs:
   * 1. Closes non-technical jobs matching negative exclusion patterns.
   * 2. Corrects fake LinkedIn source badges when URLs do not point to linkedin.com.
   */
  public async cleanInvalidAndNonTechnicalJobs(): Promise<{
    closedNonTechCount: number;
    correctedSourceCount: number;
  }> {
    const activeJobs = await this.db.job.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, title: true, source: true, url: true, applicationUrl: true },
    });

    let closedNonTechCount = 0;
    let correctedSourceCount = 0;

    for (const job of activeJobs) {
      if (isPaywalledOrMiddlemanUrl(job.applicationUrl || job.url)) {
        await this.db.job.update({
          where: { id: job.id },
          data: { status: 'CLOSED' },
        });
        logger.info(`[PruningService] Closed paywalled/middleman job: "${job.title}"`);
        closedNonTechCount++;
        continue;
      }

      const exclusion = negativeExclusionMatcher.evaluate(job.title);
      if (exclusion.isExcluded) {
        await this.db.job.update({
          where: { id: job.id },
          data: { status: 'CLOSED' },
        });
        logger.info(
          `[PruningService] Closed non-technical job: "${job.title}" (${exclusion.reason})`,
        );
        closedNonTechCount++;
        continue;
      }

      if (
        job.source.toLowerCase() === 'linkedin' &&
        !job.url.toLowerCase().includes('linkedin.com')
      ) {
        try {
          const parsed = new URL(job.url);
          const domain = parsed.hostname
            .toLowerCase()
            .replace(/^www\./, '')
            .split('.')[0];
          await this.db.job.update({
            where: { id: job.id },
            data: { source: domain || 'other' },
          });
          logger.info(
            `[PruningService] Corrected fake LinkedIn source for: "${job.title}" -> ${domain} (${job.url})`,
          );
          correctedSourceCount++;
        } catch (parseErr: unknown) {
          logger.debug(
            `[PruningService] Failed to parse URL for domain fix on job ${job.id}: ${
              parseErr instanceof Error ? parseErr.message : String(parseErr)
            }`,
          );
        }
      }
    }

    return { closedNonTechCount, correctedSourceCount };
  }

  /**
   * Reclassifies all stored ACTIVE jobs with the latest deterministic classifier.
   * Updates primarySpecialization, secondarySpecialization, remoteScope, experienceLevel, workType.
   * If a job is excluded by negative exclusion or has no primarySpecialization, marks it as CLOSED.
   */
  public async reclassifyActiveJobs(
    classifier: DeterministicJobClassifier = deterministicJobClassifier,
  ): Promise<{ updatedCount: number; closedOrExpiredCount: number }> {
    const activeJobs = await this.db.job.findMany({
      where: { status: 'ACTIVE' },
      select: {
        id: true,
        title: true,
        description: true,
        skills: true,
        country: true,
        location: true,
        primarySpecialization: true,
        secondarySpecialization: true,
        remoteScope: true,
        experienceLevel: true,
        workType: true,
      },
    });

    let updatedCount = 0;
    let closedOrExpiredCount = 0;

    for (const job of activeJobs) {
      const classification = classifier.classify({
        title: job.title,
        description: job.description || '',
        skills: job.skills,
        country: job.country ?? undefined,
        location: job.location ?? undefined,
      });

      if (classification.isExcluded || !classification.primarySpecialization) {
        await this.db.job.update({
          where: { id: job.id },
          data: { status: 'CLOSED' },
        });
        closedOrExpiredCount++;
        logger.info(
          `[PruningService] Reclassify: closed excluded or non-specialized job: "${job.title}" (${classification.exclusionReason || 'NO_SPEC'})`,
        );
        continue;
      }

      const hasChanged =
        job.primarySpecialization !== classification.primarySpecialization ||
        job.secondarySpecialization !== classification.secondarySpecialization ||
        job.remoteScope !== classification.remoteScope ||
        job.experienceLevel !== classification.experienceLevel ||
        job.workType !== classification.workType;

      if (hasChanged) {
        await this.db.job.update({
          where: { id: job.id },
          data: {
            primarySpecialization: classification.primarySpecialization,
            secondarySpecialization: classification.secondarySpecialization,
            remoteScope: classification.remoteScope,
            experienceLevel: classification.experienceLevel,
            workType: classification.workType,
          },
        });
        updatedCount++;
        logger.info(
          `[PruningService] Reclassified job "${job.title}": ${job.primarySpecialization} -> ${classification.primarySpecialization} (remote: ${job.remoteScope} -> ${classification.remoteScope})`,
        );
      }
    }

    return { updatedCount, closedOrExpiredCount };
  }

  /**
   * Verifies existing stored aggregator links (adzuna, jooble, linkedin, career, euremotejobs, dailyremote)
   * with verifyJobLinkLiveness, marking dead/expired ones as EXPIRED.
   */
  public async verifyAndExpireDeadAggregatorLinks(
    cache?: Cache | null,
    batchSize: number = 5,
  ): Promise<number> {
    const aggregatorJobs = await this.db.job.findMany({
      where: {
        status: 'ACTIVE',
        source: {
          in: ['adzuna', 'jooble', 'linkedin', 'career', 'euremotejobs', 'dailyremote', 'tanqeeb'],
        },
      },
      select: {
        id: true,
        title: true,
        url: true,
        applicationUrl: true,
        source: true,
      },
    });

    if (aggregatorJobs.length === 0) {
      return 0;
    }

    let expiredCount = 0;

    for (let i = 0; i < aggregatorJobs.length; i += batchSize) {
      const batch = aggregatorJobs.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (job) => {
          const targetUrl = job.applicationUrl || job.url;
          const liveness = await verifyJobLinkLiveness(targetUrl, cache);
          return { job, liveness };
        }),
      );

      for (const { job, liveness } of results) {
        if (!liveness.isAlive) {
          await this.db.job.update({
            where: { id: job.id },
            data: { status: 'EXPIRED' },
          });
          logger.info(
            `[PruningService] Marked dead/expired job as EXPIRED: "${job.title}" (${liveness.reason})`,
          );
          expiredCount++;
        }
      }
    }

    return expiredCount;
  }

  /**
   * Runs all automated pruning lifecycle routines and returns aggregated counts.
   */
  public async runAllPruning(options?: PruningOptions): Promise<PruningResult> {
    const startTime = Date.now();
    const now = options?.now ?? new Date();

    const sentRetention = options?.sentJobsRetentionMs ?? RETENTION_POLICIES.SENT_JOBS;
    const closedRetention = options?.closedJobsRetentionMs ?? RETENTION_POLICIES.CLOSED_JOBS;
    const expiredRetention = options?.expiredJobsRetentionMs ?? RETENTION_POLICIES.EXPIRED_JOBS;
    const slotRetention = options?.deliverySlotsRetentionMs ?? RETENTION_POLICIES.DELIVERY_SLOTS;
    const maxAgeDays = options?.activeJobMaxAgeDays ?? RETENTION_POLICIES.ACTIVE_JOB_MAX_AGE_DAYS;
    const unseenDays = options?.unseenJobExpiryDays ?? RETENTION_POLICIES.UNSEEN_JOB_EXPIRY_DAYS;

    logger.info(`Starting automated data retention pruning...`);

    const sentJobsDeleted = await this.pruneSentJobs(sentRetention, now);
    const closedJobsDeleted = await this.pruneClosedJobs(closedRetention, now);
    const expiredJobsDeleted = await this.pruneExpiredJobs(expiredRetention, now);
    const deliverySlotsDeleted = await this.pruneDeliverySlots(slotRetention, now);
    const staleJobsExpired = await this.markStaleActiveJobsAsExpired(maxAgeDays, now);
    const unseenJobsExpired = await this.markUnseenActiveJobsAsExpired(unseenDays, now);
    const { closedNonTechCount, correctedSourceCount } =
      await this.cleanInvalidAndNonTechnicalJobs();

    let deadLinksExpired = 0;
    if (options?.verifyAggregatorLinks !== false) {
      deadLinksExpired = await this.verifyAndExpireDeadAggregatorLinks(options?.cache);
    }

    const totalDeleted =
      sentJobsDeleted + closedJobsDeleted + expiredJobsDeleted + deliverySlotsDeleted;
    const durationMs = Date.now() - startTime;

    logger.info(
      `Pruning completed in ${durationMs}ms: ${sentJobsDeleted} sent jobs deleted, ${closedJobsDeleted} closed jobs deleted, ${expiredJobsDeleted} expired jobs deleted, ${deliverySlotsDeleted} delivery slots deleted, ${staleJobsExpired} stale jobs marked EXPIRED, ${unseenJobsExpired} unseen jobs marked EXPIRED, ${deadLinksExpired} dead links marked EXPIRED, ${closedNonTechCount} non-tech closed, ${correctedSourceCount} sources corrected (Total deleted: ${totalDeleted}).`,
    );

    const summary: PruningResult = {
      sentJobsDeleted,
      closedJobsDeleted,
      expiredJobsDeleted,
      deliverySlotsDeleted,
      staleJobsExpired,
      unseenJobsExpired,
      deadLinksExpired,
      closedNonTechJobs: closedNonTechCount,
      correctedSources: correctedSourceCount,
      totalDeleted,
      durationMs,
    };

    pruningStats.lastRunAt = new Date().toISOString();
    pruningStats.lastExpiredJobsDeleted = expiredJobsDeleted;
    pruningStats.lastClosedJobsDeleted = closedJobsDeleted;
    pruningStats.lastTotalDeleted = totalDeleted;
    pruningStats.totalExpiredDeletedSinceBoot += expiredJobsDeleted;

    return summary;
  }
}

export const pruningService = new PruningService();

import crypto from 'node:crypto';
import type { ICache } from '../../cache/cache.interface.js';
import { cacheKeys } from '../../cache/cache.keys.js';
import { CACHE_TTL } from '../../cache/cache.ttl.js';
import env from '../../config/env.js';
import { AppError } from '../../shared/errors/AppError.js';
import { JobStatus } from '../../shared/types/domain.types.js';
import logger from '../../shared/utils/logger.js';
import {
  KeyedTokenBucketRateLimiter,
  type IKeyedRateLimiter,
} from '../delivery/tokenBucket.rateLimiter.js';
import type { IJobLinkVerifier } from '../jobs/job.linkVerifier.js';
import type { IJobRepository } from '../jobs/repositories/job.repository.interface.js';
import { sanitizeCompanyName } from '../jobs/sanitization/companySanitizer.js';
import type { ReportBrokenLinkResponse } from './publicWeb.types.js';

export interface PublicJobReportServiceDeps {
  jobRepository: IJobRepository;
  cache?: ICache;
  linkVerifier: IJobLinkVerifier;
  notifyAdmin?: (chatId: string, message: string) => Promise<void>;
  adminChatId?: string;
  autoVerifyThreshold?: number;
  maxReportsPerJob?: number;
  reportJobWindowMs?: number;
}

interface JobReportWindowRecord {
  count: number;
  windowStart: number;
}

export class PublicJobReportService {
  private readonly jobRepository: IJobRepository;
  private readonly cache?: ICache;
  private readonly linkVerifier: IJobLinkVerifier;
  private readonly notifyAdmin?: (chatId: string, message: string) => Promise<void>;
  private readonly adminChatId: string;
  private readonly autoVerifyThreshold: number;
  private readonly maxReportsPerJob: number;
  private readonly reportJobWindowMs: number;
  private readonly perJobCeilingLimiter: IKeyedRateLimiter;

  constructor(deps: PublicJobReportServiceDeps) {
    this.jobRepository = deps.jobRepository;
    this.cache = deps.cache;
    this.linkVerifier = deps.linkVerifier;
    this.notifyAdmin = deps.notifyAdmin;
    this.adminChatId = (deps.adminChatId || '').trim();
    this.autoVerifyThreshold = deps.autoVerifyThreshold ?? 2;
    this.maxReportsPerJob = deps.maxReportsPerJob ?? env.publicReportMaxPerJob;
    this.reportJobWindowMs = deps.reportJobWindowMs ?? env.publicReportJobWindowMs;
    this.perJobCeilingLimiter = new KeyedTokenBucketRateLimiter({
      capacity: this.maxReportsPerJob,
      windowMs: this.reportJobWindowMs,
    });
  }

  private async enforceAndRecordJobCeiling(jobId: string): Promise<void> {
    const windowKey = `${cacheKeys.publicJobReportReporters(jobId)}:window`;
    const now = Date.now();

    if (this.cache) {
      try {
        const record = await this.cache.get<JobReportWindowRecord>(windowKey);
        if (record && now - record.windowStart < this.reportJobWindowMs) {
          if (record.count >= this.maxReportsPerJob) {
            throw new AppError('Report limit reached for this job. Please try again later.', 429);
          }
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.warn(`[PublicJobReportService] Ceiling check failed: ${(err as Error).message}`);
      }
    }

    const decision = this.perJobCeilingLimiter.consume(jobId);
    if (!decision.allowed) {
      throw new AppError('Report limit reached for this job. Please try again later.', 429);
    }

    if (this.cache) {
      try {
        const existing = await this.cache.get<JobReportWindowRecord>(windowKey);
        const withinWindow = existing && now - existing.windowStart < this.reportJobWindowMs;
        const nextRecord: JobReportWindowRecord = withinWindow
          ? { count: existing.count + 1, windowStart: existing.windowStart }
          : { count: 1, windowStart: now };
        const remainingTtlSeconds = Math.max(
          1,
          Math.ceil((nextRecord.windowStart + this.reportJobWindowMs - now) / 1000),
        );
        await this.cache.set(windowKey, nextRecord, remainingTtlSeconds);
      } catch (err) {
        logger.warn(
          `[PublicJobReportService] Ceiling counter update failed: ${(err as Error).message}`,
        );
      }
    }
  }

  public async reportBrokenLink(
    jobId: string,
    reporterIp: string,
    reason?: string,
  ): Promise<ReportBrokenLinkResponse> {
    const job = await this.jobRepository.findById(jobId);
    if (!job) {
      throw new AppError('Job not found', 404);
    }

    const ipHash = crypto
      .createHash('sha256')
      .update(`${jobId}:${reporterIp || 'unknown'}`)
      .digest('hex')
      .slice(0, 24);

    const dedupKey = cacheKeys.publicJobReportDedup(jobId, ipHash);
    const reportersKey = cacheKeys.publicJobReportReporters(jobId);

    if (this.cache) {
      try {
        const alreadyReported = await this.cache.get<boolean>(dedupKey);
        const existingIps = (await this.cache.get<string[]>(reportersKey)) ?? [];
        if (alreadyReported) {
          return {
            accepted: true,
            duplicate: true,
            reportCount: existingIps.length,
            verifiedExpired: false,
          };
        }
      } catch (err) {
        logger.warn(`[PublicJobReportService] Dedup check failed: ${(err as Error).message}`);
      }
    }

    await this.enforceAndRecordJobCeiling(jobId);

    let reportCount = 1;
    if (this.cache) {
      try {
        await this.cache.set(dedupKey, true, CACHE_TTL.PUBLIC_REPORT);
        const existingIps = (await this.cache.get<string[]>(reportersKey)) ?? [];
        if (!existingIps.includes(ipHash)) {
          existingIps.push(ipHash);
        }
        await this.cache.set(reportersKey, existingIps, CACHE_TTL.JOB_ANALYSIS);
        reportCount = existingIps.length;
      } catch (err) {
        logger.warn(
          `[PublicJobReportService] Report counter update failed: ${(err as Error).message}`,
        );
      }
    }

    const targetUrl = (job.applicationUrl || job.url || '').trim();
    const company = sanitizeCompanyName(job.company);

    if (this.notifyAdmin && this.adminChatId) {
      const alertLines = [
        `🚨 *Broken Link Report* (#${reportCount})`,
        `• *Job:* ${job.title}`,
        `• *Company:* ${company}`,
        `• *ID:* \`${job.id}\``,
        ...(reason ? [`• *Reason:* ${reason}`] : []),
        ...(targetUrl ? [`• *URL:* ${targetUrl}`] : []),
      ];
      try {
        await this.notifyAdmin(this.adminChatId, alertLines.join('\n'));
      } catch (err) {
        logger.warn(
          `[PublicJobReportService] Admin Telegram notify failed: ${(err as Error).message}`,
        );
      }
    }

    let verifiedExpired = false;
    if (reportCount >= this.autoVerifyThreshold && targetUrl) {
      try {
        const liveness = await this.linkVerifier.verifyJobLinkLiveness(targetUrl, this.cache);
        if (!liveness.isAlive) {
          await this.jobRepository.updateStatus(job.id, JobStatus.EXPIRED);
          verifiedExpired = true;
          logger.info(
            `[PublicJobReportService] Marked job ${job.id} EXPIRED after ${reportCount} reports (${liveness.reason || 'dead link'})`,
          );
        }
      } catch (err) {
        logger.warn(
          `[PublicJobReportService] Link verifier failed for ${job.id}: ${(err as Error).message}`,
        );
      }
    }

    return {
      accepted: true,
      duplicate: false,
      reportCount,
      verifiedExpired,
    };
  }
}

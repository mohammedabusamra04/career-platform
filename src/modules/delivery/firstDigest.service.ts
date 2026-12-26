import { InlineKeyboard } from 'grammy';
import ms from 'ms';
import { transparentExplanationBuilder } from '../matching/scoreReason.builder.js';
import { evaluateFrameworkMatch } from '../matching/frameworkFilter.evaluator.js';
import type { ScorableJob, ScoringResult } from '../matching/scoring.calculator.js';
import type {
  FrameworkFilterMode,
  MarketScope,
  RegionPreference,
  Specialization,
} from '../preferences/preference.taxonomy.js';
import {
  type DigestCardJob,
  escapeTelegramMarkdown,
  cleanAndEscapeTitle,
} from '../notifications/telegram/digestCard.formatter.js';
import { jobLinkVerifier, type IJobLinkVerifier } from '../jobs/job.linkVerifier.js';
import {
  JobExplorerService,
  type IJobExplorerService,
  type ExplorerJobItem,
} from '../jobs/jobExplorer.service.js';
import { mapToScorableJob, type RawDatabaseJob } from '../jobs/explorer/jobExplorer.matcher.js';
import type { ISentJobRepository } from '../notifications/repositories/sentJob.repository.interface.js';
import { PrismaSentJobRepository } from '../notifications/repositories/prismaSentJob.repository.js';
import { JobSourceRegistry } from '../jobs/sources/jobSource.registry.js';
import { sanitizeCompanyName } from '../jobs/sanitization/companySanitizer.js';
import logger from '../../shared/utils/logger.js';

export const HISTORICAL_SENT_WINDOW = ms('4h');

export { mapToScorableJob, type RawDatabaseJob };

export type OnDemandJobCollector = (query: {
  jobTitle: string;
  experienceLevel?: string;
}) => Promise<unknown>;

let defaultOnDemandCollector: OnDemandJobCollector | null = null;

export function registerDefaultOnDemandCollector(collector: OnDemandJobCollector): void {
  defaultOnDemandCollector = collector;
}

export interface FirstDigestCandidate {
  jobId: string;
  title: string;
  company: string;
  source?: string | null;
  url: string;
  applicationUrl?: string | null;
  location?: string | null;
  country?: string | null;
  remoteScope?: string | null;
  score: number;
  explanationAr: string;
  explanationEn: string;
}

export interface FirstDigestResult {
  hasMatches: boolean;
  totalMatches: number;
  page: number;
  totalPages: number;
  jobs: FirstDigestCandidate[];
  deliveredJobIds: string[];
}

export interface FirstDigestServiceDependencies {
  sentJobRepository?: ISentJobRepository;
  jobExplorer?: IJobExplorerService;
  linkVerifier?: IJobLinkVerifier;
  onDemandCollector?: OnDemandJobCollector;
}

export class FirstDigestService {
  private readonly sentJobRepo: ISentJobRepository;
  private readonly linkVerifier: IJobLinkVerifier;
  private readonly onDemandCollector?: OnDemandJobCollector;
  private jobExplorer?: IJobExplorerService;

  constructor(deps: FirstDigestServiceDependencies = {}) {
    this.sentJobRepo = deps.sentJobRepository ?? new PrismaSentJobRepository();
    this.linkVerifier = deps.linkVerifier ?? jobLinkVerifier;
    this.onDemandCollector = deps.onDemandCollector;
    if (deps.jobExplorer) {
      this.jobExplorer = deps.jobExplorer;
    }
  }

  private getJobExplorer(): IJobExplorerService {
    if (!this.jobExplorer) {
      this.jobExplorer = new JobExplorerService();
    }
    return this.jobExplorer;
  }

  /**
   * Queries active jobs, matches them against the new user's preferences,
   * records the delivered jobs in SentJob, and returns Page 1 of the digest.
   *
   * @param userId Platform user UUID
   * @param preferences User's selected specializations and region
   * @param pageSize Number of jobs per page (default: 5, max 20 across pages)
   */
  public async generateAndDeliverFirstDigest(
    userId: string,
    preferences: {
      specializations: Specialization[];
      regionPreference: RegionPreference;
      targetMarkets?: MarketScope[];
      targetCountry?: string | null;
      frameworks?: string[];
      frameworkFilterMode?: FrameworkFilterMode;
      experienceLevel?: string | null;
      workType?: string | null;
      preferenceHash?: string;
    },
    pageSize: number = 5,
  ): Promise<FirstDigestResult> {
    const startTime = Date.now();

    // 1. Fetch candidate jobs via JobExplorerService (single source of truth for querying & DB-level regional/cutoff filters)
    // Pass excludeSentJobs: false so sent-job filtering happens once below without a duplicate DB round-trip.
    let explorerResult = await this.getJobExplorer().getJobsForUser(userId, {
      pageSize: 50,
      sort: 'BEST_MATCH',
      excludeSentJobs: false,
      preferences,
    });

    // If shared pool currently has 0 active jobs for this stack (e.g. fresh environment or first subscriber),
    // trigger an on-demand collection from configured sources so user receives matches immediately!
    if (
      (!explorerResult.jobs || explorerResult.jobs.length === 0) &&
      process.env.NODE_ENV !== 'test'
    ) {
      try {
        const collector = this.onDemandCollector ?? defaultOnDemandCollector;
        if (collector) {
          logger.info(
            `[FirstDigestService] Database pool has 0 active jobs for [${preferences.specializations.join(', ')}]. Triggering immediate on-demand collection...`,
          );
          let timeoutId: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([
              collector({
                jobTitle: preferences.specializations[0] || '',
                experienceLevel: (preferences.experienceLevel as any) || undefined,
              }),
              new Promise<never>((_, reject) => {
                timeoutId = setTimeout(
                  () => reject(new Error('On-demand collection timed out after 15000ms')),
                  15000,
                );
              }),
            ]);
          } finally {
            if (timeoutId !== undefined) {
              clearTimeout(timeoutId);
            }
          }

          // Re-query via JobExplorerService after collection
          explorerResult = await this.getJobExplorer().getJobsForUser(userId, {
            pageSize: 50,
            sort: 'BEST_MATCH',
            bypassCache: true,
            excludeSentJobs: false,
            preferences,
          });
        }
      } catch (err: unknown) {
        logger.warn(
          `[FirstDigestService] On-demand fallback collection failed: ${(err as Error).message}`,
        );
      }
    }

    if (!explorerResult.jobs || explorerResult.jobs.length === 0) {
      return {
        hasMatches: false,
        totalMatches: 0,
        page: 1,
        totalPages: 0,
        jobs: [],
        deliveredJobIds: [],
      };
    }

    // 2. Fetch user's existing sent jobs (if any)
    const sentJobIds = await this.sentJobRepo.getSentJobIdsForUser(userId);
    const freshJobs = explorerResult.jobs.filter((j) => !sentJobIds.has(j.id));

    if (freshJobs.length === 0) {
      return {
        hasMatches: false,
        totalMatches: 0,
        page: 1,
        totalPages: 0,
        jobs: [],
        deliveredJobIds: [],
      };
    }

    // 3. Filter live links so new users never receive 504 / dead links
    // Iteratively verify candidates in batches until reaching pageSize (5) live jobs or candidates exhausted
    const liveJobs: ExplorerJobItem[] = [];
    const batchChunkSize = 5;
    for (let i = 0; i < freshJobs.length && liveJobs.length < pageSize; i += batchChunkSize) {
      const chunk = freshJobs.slice(i, i + batchChunkSize);
      const verifiedChunk = await this.linkVerifier.filterLiveJobs(
        chunk.map((m) => ({
          ...m,
          job: m,
          url: m.url || m.applicationUrl || '',
          applicationUrl: m.applicationUrl,
          title: m.title,
        })),
      );

      for (const verified of verifiedChunk) {
        const originalJob =
          'id' in verified && verified.id ? (verified as ExplorerJobItem) : (verified as any).job;
        liveJobs.push(originalJob);
        if (liveJobs.length >= pageSize) {
          break;
        }
      }
    }

    const validPageJobs = (liveJobs.length > 0 ? liveJobs : freshJobs).slice(0, pageSize);
    const deliveredJobIds = validPageJobs
      .map((p) => ('id' in p ? p.id : (p as any).job?.id) as string)
      .filter((id) => typeof id === 'string' && id.length > 0);

    const durationMs = Date.now() - startTime;
    logger.info(
      `[FirstDigestService] Prepared ${deliveredJobIds.length} candidate jobs for user ${userId} in ${durationMs}ms`,
    );

    const candidates: FirstDigestCandidate[] = validPageJobs.map((item) => {
      const rawJob: ExplorerJobItem =
        'id' in item && item.id ? (item as ExplorerJobItem) : (item as any).job;
      const fwMatch =
        preferences.frameworks && preferences.frameworks.length > 0
          ? evaluateFrameworkMatch(rawJob as ScorableJob, {
              frameworks: preferences.frameworks,
              frameworkFilterMode: preferences.frameworkFilterMode,
            })
          : null;
      const explanationContext = {
        job: rawJob as ScorableJob,
        preferences: {
          specializations: preferences.specializations,
          regionPreference: preferences.regionPreference,
          frameworks: preferences.frameworks,
          frameworkFilterMode: preferences.frameworkFilterMode,
          experienceLevel: preferences.experienceLevel,
        },
      };

      const scoreVal = rawJob.score ?? 70;
      const scoreObj: ScoringResult = {
        score: scoreVal,
        isEligibleForDigest: true,
        breakdown: {
          specializationScore: 50,
          levelScore: 10,
          regionScore: 10,
          freshnessScore: 0,
          atsScore: 0,
          ...(fwMatch?.matched && fwMatch.scoreBoost > 0
            ? { frameworkScore: fwMatch.scoreBoost }
            : {}),
          rawTotal: scoreVal,
          totalScore: scoreVal,
        },
      };

      const explanationAr = transparentExplanationBuilder.formatScoreReport(
        scoreObj,
        explanationContext,
        'ar',
      );

      const explanationEn = transparentExplanationBuilder.formatScoreReport(
        scoreObj,
        explanationContext,
        'en',
      );

      const rawCompany =
        'company' in rawJob ? String((rawJob as { company?: unknown }).company || '') : '';

      return {
        jobId: rawJob.id,
        title: rawJob.title || 'Untitled',
        company: sanitizeCompanyName(rawCompany),
        source: rawJob.source || null,
        url: rawJob.url || rawJob.applicationUrl || '',
        applicationUrl: rawJob.applicationUrl,
        location: rawJob.location,
        country: rawJob.country,
        remoteScope: rawJob.remoteScope,
        score: rawJob.score ?? 70,
        explanationAr,
        explanationEn,
      };
    });

    const totalPages = validPageJobs.length > 0 ? 1 : 0;

    return {
      hasMatches: true,
      totalMatches: freshJobs.length,
      page: 1,
      totalPages,
      jobs: candidates,
      deliveredJobIds,
    };
  }

  /**
   * Persists delivered jobs to SentJob records only after successful message dispatch.
   */
  public async recordDeliveredJobs(userId: string, jobIds: string[]): Promise<void> {
    if (jobIds.length === 0) return;

    await this.sentJobRepo.recordBatchSent(
      jobIds.map((jobId) => ({
        userId,
        jobId,
      })),
    );
  }

  /**
   * Retrieves up to 20 candidate jobs personalized for a user's preferences,
   * used for in-place pagination across digest pages.
   */
  public async getPersonalizedDigestJobs(userId: string): Promise<DigestCardJob[]> {
    const explorerResult = await this.getJobExplorer().getJobsForUser(userId, {
      pageSize: 20,
      sort: 'BEST_MATCH',
      excludeSentJobs: false,
    });

    if (!explorerResult.jobs || explorerResult.jobs.length === 0) {
      return [];
    }

    // Exclude jobs sent in previous cycles while retaining current session jobs
    const cutoffDate = new Date(Date.now() - HISTORICAL_SENT_WINDOW);
    const historicalSentIds = await this.sentJobRepo.getSentJobIdsForUser(userId, {
      sentBefore: cutoffDate,
    });

    const personalized = explorerResult.jobs
      .filter((j) => !historicalSentIds.has(j.id))
      .slice(0, 20);

    return personalized.map((item) => {
      const rawCompany =
        'company' in item ? String((item as { company?: unknown }).company || '') : '';

      return {
        id: item.id,
        title: item.title || 'Untitled Role',
        company: sanitizeCompanyName(rawCompany),
        source: item.source || null,
        url: item.url || item.applicationUrl || '',
        applicationUrl: item.applicationUrl,
        location: item.location,
        country: item.country,
        remoteScope: item.remoteScope,
        experienceLevel: item.experienceLevel,
        score: item.score ?? 70,
      };
    });
  }

  /**
   * Formats candidate job cards into an elegant bilingual Telegram message.
   */
  public formatDigestMessage(
    digest: FirstDigestResult,
    options?: { singleDailyRunTime?: string; language?: 'ar' | 'en' },
  ): string {
    const lang = options?.language || 'ar';

    if (!digest.hasMatches || digest.jobs.length === 0) {
      if (lang === 'en') {
        return (
          `🔍 **No jobs currently match your criteria**\n\n` +
          `Your preferences have been saved successfully! You will automatically receive your personalized digest in the upcoming evening digest as soon as matching opportunities are collected.\n\n` +
          `💡 You can broaden your search or adjust your settings anytime via /settings`
        );
      }

      return (
        `🔍 **لا توجد وظائف مطابقة تماماً لتخصصك حالياً**\n\n` +
        `لقد تم حفظ تفضيلاتك بنجاح! سيقوم البوت بإشعارك تلقائياً في الملخص المسائي فور رصد فرص جديدة تناسب مجالك.\n\n` +
        `💡 يمكنك توسيع نطاق البحث أو مراجعة إعداداتك عبر الأمر /settings`
      );
    }

    if (lang === 'en') {
      const header =
        `🎉 **Your First Personalized Job Digest!**\n` +
        `We hand-picked the top ${digest.jobs.length} matching opportunities for you:\n` +
        `────────────────────\n\n`;

      const jobCards = digest.jobs
        .map((item, idx) => {
          const safeTitle = cleanAndEscapeTitle(item.title);

          const remoteInfo =
            item.remoteScope === 'WORLDWIDE'
              ? 'Worldwide Remote'
              : item.remoteScope === 'REGION'
                ? 'Regional Remote'
                : item.country
                  ? `Remote (${escapeTelegramMarkdown(item.country)})`
                  : 'Flexible';

          const platformBadge = JobSourceRegistry.formatSourceBadge(
            item.source,
            'en',
            item.applicationUrl || item.url,
          );
          const platformLine = `🌐 ${escapeTelegramMarkdown(platformBadge)}`;
          const workTypeLine = `🌍 *Work Type:* ${remoteInfo}`;

          const titleLine = item.url
            ? `*${idx + 1}.* 💻 [${safeTitle}](${item.url})`
            : `*${idx + 1}.* 💻 *${safeTitle}*`;

          return [
            titleLine,
            platformLine,
            workTypeLine,
            item.explanationEn,
            item.url ? `🔗 [Apply Here](${item.url})` : '',
          ]
            .filter(Boolean)
            .join('\n');
        })
        .join('\n\n────────────────────\n\n');

      const footer =
        `\n\n────────────────────\n` +
        `📬 **Note:** You will receive your daily updated digest once every evening at your leisure time.\n\n` +
        `⚡️ To browse all available opportunities and filter by match, tap /jobs`;

      return `${header}${jobCards}${footer}`;
    }

    const header =
      `🎉 **أول ملخص مخصص لك فور انضمامك!**\n` +
      `اخترنا لك أفضل ${digest.jobs.length} فرصة مطابقة لملفك حالياً:\n` +
      `────────────────────\n\n`;

    const jobCards = digest.jobs
      .map((item, idx) => {
        const safeTitle = cleanAndEscapeTitle(item.title);

        const remoteInfo =
          item.remoteScope === 'WORLDWIDE'
            ? 'عن بُعد (عالمياً)'
            : item.remoteScope === 'REGION'
              ? 'عن بُعد (إقليمياً)'
              : item.country
                ? `عن بُعد (${escapeTelegramMarkdown(item.country)})`
                : 'عن بُعد / مرن';

        const platformBadge = JobSourceRegistry.formatSourceBadge(
          item.source,
          'ar',
          item.applicationUrl || item.url,
        );
        const platformLine = `🌐 ${escapeTelegramMarkdown(platformBadge)}`;
        const workTypeLine = `🌍 *نوع العمل:* ${remoteInfo}`;

        const titleLine = item.url
          ? `*${idx + 1}.* 💻 [${safeTitle}](${item.url})`
          : `*${idx + 1}.* 💻 *${safeTitle}*`;

        return [
          titleLine,
          platformLine,
          workTypeLine,
          item.explanationAr,
          item.url ? `🔗 [اضغط هنا للتقديم المباشر](${item.url})` : '',
        ]
          .filter(Boolean)
          .join('\n');
      })
      .join('\n\n────────────────────\n\n');

    const footer =
      `\n\n────────────────────\n` +
      `📬 **ملاحظة:** سنرسل لك ملخصك المحدث تلقائياً مرة واحدة يومياً في المساء.\n\n` +
      `⚡️ لتصفح كل الفرص المتاحة والفرز حسب الأنسب اضغط /jobs`;

    return `${header}${jobCards}${footer}`;
  }
  /**
   * Builds quick-action buttons for empty state guidance (e.g. edit specs or expand region).
   */
  public buildEmptyStateKeyboard(lang: 'ar' | 'en' = 'ar'): InlineKeyboard {
    const keyboard = new InlineKeyboard();

    const editSpecsLabel = lang === 'ar' ? 'تعديل التخصصات 🛠️' : 'Edit Specializations 🛠️';
    const expandRegionLabel = lang === 'ar' ? 'توسيع نطاق السوق 🌍' : 'Expand Target Region 🌍';

    keyboard.text(editSpecsLabel, 'settings_edit_specs').row();
    keyboard.text(expandRegionLabel, 'settings_edit_region');

    return keyboard;
  }
}

export const firstDigestService = new FirstDigestService();

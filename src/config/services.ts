import logger from '../shared/utils/logger.js';
import redisClient from './redis.js';

import { RedisAdapter } from '../cache/redis.adapter.js';

import { JobCollectionService } from '../modules/jobs/job.collection.service.js';

import { JobPipelineService } from '../modules/jobs/job.pipeline.service.js';

import env from './env.js';

import {
  JobSourceCoordinator,
  ArbeitnowJobSource,
  AdzunaJobSource,
  JoobleJobSource,
  TanqeebJobSource,
  RemotiveJobSource,
  WeWorkRemotelyJobSource,
  MostaqlJobSource,
  BaytJobSource,
  WuzzufJobSource,
  ForasnaJobSource,
  BaeedJobSource,
  NaukrigulfJobSource,
  For9aJobSource,
  AkhtabootJobSource,
  GulfTalentJobSource,
  JobMatchPalestineJobSource,
  GreenhouseJobSource,
  LeverJobSource,
  AshbyJobSource,
  HimalayasJobSource,
  JobicyJobSource,
  RemoteOkJobSource,
  RealWorkFromAnywhereJobSource,
  FourDayWeekJobSource,
  WorkingNomadsJobSource,
  DailyRemoteJobSource,
  JobgetherJobSource,
  BrightGazaJobSource,
  GGatewayJobSource,
  TabbyJobSource,
  YabneeJobSource,
  UnifonicJobSource,
  WorkableJobSource,
  TeamtailorJobSource,
  RecruiteeJobSource,
  BreezyHrJobSource,
  SmartRecruitersJobSource,
  RemoteFirstJobsJobSource,
  DjinniJobSource,
  RemoteYeahJobSource,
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
  GoogleBooleanJobSource,
} from '../modules/jobs/sources/index.js';
import type { JobSource } from '../modules/jobs/sources/core/jobSource.interface.js';

import { DeduplicationService } from '../modules/deduplication/deduplication.service.js';

import { FingerprintService } from '../modules/deduplication/fingerprint.service.js';

import { GeminiProvider } from '../modules/matching/ai/gemini.provider.js';

import { MatchingService } from '../modules/matching/matching.service.js';

import { JobNotificationScheduler } from '../modules/notifications/jobNotification.scheduler.js';

import { NotificationScheduleService } from '../modules/notifications/notification.schedule.js';

import { TelegramNotificationService } from '../modules/notifications/telegram/telegramNotification.service.js';

import { preferenceService } from '../modules/preferences/preference.service.js';

import { subscriptionService } from '../modules/subscriptions/subscription.service.js';

import { bot } from '../bot/botInstance.js';
import { advisoryLockService } from '../shared/database/advisoryLock.service.js';
import { databaseHealthService } from '../shared/database/databaseHealth.service.js';
import { pruningService } from '../shared/database/pruning.service.js';
import {
  deterministicJobClassifier,
  geminiAmbiguityResolver,
} from '../modules/jobs/classifier/job.classifier.js';
import { ScheduledDigestRunner } from '../modules/delivery/scheduledDigest.runner.js';
import { MissedSlotWatchdogService } from '../modules/delivery/missedSlotWatchdog.service.js';
import {
  FirstDigestService,
  registerDefaultOnDemandCollector,
} from '../modules/delivery/firstDigest.service.js';
import { JobExplorerService } from '../modules/jobs/jobExplorer.service.js';
import {
  formatDigestPageMessage,
  getTelegramDigestSendOptions,
} from '../modules/notifications/telegram/digestCard.formatter.js';

import { PrismaUserRepository } from '../modules/users/repositories/prismaUser.repository.js';
import { PrismaUserPreferenceRepository } from '../modules/preferences/repositories/prismaUserPreference.repository.js';
import { CachedUserPreferenceRepository } from '../modules/preferences/repositories/cachedUserPreference.repository.js';
import { PrismaSentJobRepository } from '../modules/notifications/repositories/prismaSentJob.repository.js';
import { PrismaDeliverySlotRepository } from '../modules/notifications/repositories/prismaDeliverySlot.repository.js';

import {
  ChunkedCursorDispatcher,
  parseTelegramError,
  type DigestSendHandler,
} from '../modules/delivery/chunkedCursor.dispatcher.js';

import { equivalenceMatchingService } from '../modules/matching/equivalenceMatching.service.js';
import { JobEnrichmentQueue } from '../modules/jobs/enrichment/jobEnrichmentQueue.js';
import { JobEnrichmentWorker } from '../modules/jobs/enrichment/jobEnrichmentWorker.js';
import { jobLinkVerifier } from '../modules/jobs/job.linkVerifier.js';
import { PublicJobsService } from '../modules/publicWeb/publicJobs.service.js';
import { PublicStatsService } from '../modules/publicWeb/publicStats.service.js';
import { PublicJobReportService } from '../modules/publicWeb/publicJobReport.service.js';
import { sanitizeCompanyName } from '../modules/jobs/sanitization/companySanitizer.js';
export const cache = new RedisAdapter(redisClient);

export const activeJobSources: JobSource[] = [
  new ArbeitnowJobSource(),
  new RemotiveJobSource(),
  new WeWorkRemotelyJobSource(),
  new MostaqlJobSource(),
  new TanqeebJobSource(),
  new BaytJobSource(),
  new WuzzufJobSource(),
  new ForasnaJobSource(),
  new BaeedJobSource(),
  new NaukrigulfJobSource(),
  new For9aJobSource(),
  new AkhtabootJobSource(),
  new GulfTalentJobSource(),
  new JobMatchPalestineJobSource(),
  new GreenhouseJobSource(env.greenhouseBoards.length > 0 ? env.greenhouseBoards : undefined),
  new LeverJobSource(env.leverBoards.length > 0 ? env.leverBoards : undefined),
  new AshbyJobSource(env.ashbyBoards.length > 0 ? env.ashbyBoards : undefined),
  new HimalayasJobSource(),
  new JobicyJobSource(),
  new RemoteOkJobSource(),
  new RealWorkFromAnywhereJobSource(),
  new FourDayWeekJobSource(),
  new WorkingNomadsJobSource(),
  new DailyRemoteJobSource(),
  new JobgetherJobSource(),
  new BrightGazaJobSource(),
  new GGatewayJobSource(),
  new TabbyJobSource(),
  new YabneeJobSource(),
  new UnifonicJobSource(),
  new WorkableJobSource(env.workableBoards.length > 0 ? env.workableBoards : undefined),
  new TeamtailorJobSource(env.teamtailorBoards.length > 0 ? env.teamtailorBoards : undefined),
  new RecruiteeJobSource(env.recruiteeBoards.length > 0 ? env.recruiteeBoards : undefined),
  new BreezyHrJobSource(env.breezyBoards.length > 0 ? env.breezyBoards : undefined),
  new SmartRecruitersJobSource(
    env.smartRecruitersBoards.length > 0 ? env.smartRecruitersBoards : undefined,
  ),
  new RemoteFirstJobsJobSource(),
  new DjinniJobSource(),
  new RemoteYeahJobSource(),
  new OnlyFrontendJobsJobSource(),
  new RemotelyScaledJobSource(),
  new CodingJobBoardJobSource(),
  new JobspressoJobSource(),
  new RemoteOnlyJobSource(),
  new DeelCareersJobSource(),
  new DynamiteJobsJobSource(),
  new OpenTrainAiJobSource(),
  new CareerSpotlightJobSource(),
  new MawahebnaJobSource(),
  new NeptuneCareersJobSource(),
  new BuildSaudiJobSource(),
  ...(env.adzunaAppId && env.adzunaAppKey
    ? [new AdzunaJobSource(env.adzunaAppId, env.adzunaAppKey)]
    : []),
  ...(env.joobleApiKey ? [new JoobleJobSource(env.joobleApiKey, { maxAgeDays: 3 })] : []),
  ...(env.serperApiKey || (env.googleCseApiKey && env.googleCseCx)
    ? [new GoogleBooleanJobSource()]
    : []),
];

import { PrismaJobRepository } from '../modules/jobs/repositories/prismaJob.repository.js';

export const jobSourceManager = new JobSourceCoordinator(activeJobSources);

export const fingerprintService = new FingerprintService();

export const deduplicationService = new DeduplicationService(fingerprintService, cache);

export const prismaJobRepository = new PrismaJobRepository();
export const userRepository = new PrismaUserRepository();
export const userPreferenceRepository = new PrismaUserPreferenceRepository();
export const cachedUserPreferenceRepository = new CachedUserPreferenceRepository(
  userPreferenceRepository,
  cache,
);
export const sentJobRepository = new PrismaSentJobRepository();
export const deliverySlotRepository = new PrismaDeliverySlotRepository();
export const databaseHealth = databaseHealthService;

export const jobEnrichmentQueue = new JobEnrichmentQueue(redisClient);
export const jobEnrichmentWorker = new JobEnrichmentWorker({
  jobRepository: prismaJobRepository,
  enrichmentQueue: jobEnrichmentQueue,
  classifier: deterministicJobClassifier,
  ambiguityResolver: geminiAmbiguityResolver,
});

export const jobExplorerService = new JobExplorerService({
  jobRepository: prismaJobRepository,
  preferenceRepository: cachedUserPreferenceRepository,
  sentJobRepository,
  cache,
});

export const publicJobsService = new PublicJobsService({
  jobRepository: prismaJobRepository,
  cache,
});

export const publicStatsService = new PublicStatsService({
  jobRepository: prismaJobRepository,
  cache,
});

export const publicJobReportService = new PublicJobReportService({
  jobRepository: prismaJobRepository,
  cache,
  linkVerifier: jobLinkVerifier,
  adminChatId: env.adminChatId,
  notifyAdmin: async (chatId, message) => {
    await bot.api.sendMessage(chatId, message, { parse_mode: 'Markdown' });
  },
});

export const jobCollectionService = new JobCollectionService(
  jobSourceManager,
  prismaJobRepository,
  deduplicationService,
  fingerprintService,
  deterministicJobClassifier,
  advisoryLockService,
  geminiAmbiguityResolver,
  undefined,
  pruningService,
  jobEnrichmentQueue,
  jobEnrichmentWorker,
);

const runOnDemandCollection = (query: { jobTitle: string; experienceLevel?: string }) =>
  jobCollectionService.collectJobs({
    jobTitle: query.jobTitle,
    ...(query.experienceLevel ? { experienceLevel: query.experienceLevel as any } : {}),
  });

registerDefaultOnDemandCollector(runOnDemandCollection);

export const firstDigestService = new FirstDigestService({
  sentJobRepository,
  jobExplorer: jobExplorerService,
  onDemandCollector: runOnDemandCollection,
});

const aiProvider = new GeminiProvider();

const matchingService = new MatchingService(aiProvider, cache, fingerprintService);

const telegramNotificationService = new TelegramNotificationService(bot.api);

export const jobPipelineService = new JobPipelineService(
  jobCollectionService,
  deduplicationService,
  fingerprintService,
  cache,
  subscriptionService,
  preferenceService,
  matchingService,
  telegramNotificationService,
  advisoryLockService,
);

const notificationScheduleService = new NotificationScheduleService();

export const jobNotificationScheduler = new JobNotificationScheduler(
  jobPipelineService,
  notificationScheduleService,
  subscriptionService,
  preferenceService,
);
const EMPTY_DIGEST_MESSAGES = {
  ar: [
    '🌙 مساء الخير!\nفحصنا كل المصادر اليوم، وما ظهرت وظائف جديدة تطابق تخصصك ولم تصلك من قبل.\n\nالفرص الصح بتاخد وقتها، استمر في تطوير مشاريعك وبكرة بنفحص السوق من جديد.\n\n💼 تقدر تراجع الفرص المتاحة بـ /jobs أو توسّع فلاترك من /settings.',
    '✨ أهلاً بك!\nالسوق اليوم هادي بالنسبة لتخصصك وما نزلت فرص جديدة مطابقة لإعداداتك.\n\nاستغل هذا الهدوء لتحديث الـ CV أو إضافة لمسة على مشاريعك في GitHub للدفعة الجاية.\n\n💡 تقدر تشوف الفرص السابقة بـ /jobs أو تعدل فلاترك من /settings.',
    '🌟 مساء النور!\nعملنا جولة على كل المصادر اليوم، لكن ما في وظائف جديدة مطابقة لاهتماماتك غير اللي وصلك قبل.\n\nلا تشيل هم، هدوء السوق مؤقت وبكرة ممكن تلاقي الفرصة اللي بتستناها.\n\n🔍 تقدر تتصفح الموجود بـ /jobs أو توسّع البحث من /settings.',
    '🌱 يا هلا!\nاليوم كان هادي شوي في سوق الوظائف لتخصصك وما توفرت فرص جديدة لم تصلك سابقاً.\n\nخطوة صغيرة كل يوم في مهاراتك بتفرق وقت الجد، وبكرة بنرجع نفحصلك السوق بدفعة جديدة.\n\n📋 راجع الفرص السابقة بـ /jobs أو عدل تفضيلاتك من /settings.',
    '👋 مرحباً!\nفحصنا السوق اليوم وما لقينا وظائف جديدة تطابق فلاترك الحالية.\n\nأحياناً هدوء اليوم بيكون فرصة ذهبية ترتب فيها ملفاتك وتكون جاهز لأقوى إعلان بكرة.\n\n💼 شوف الفرص المحفوظة بـ /jobs أو جرّب توسيع خياراتك من /settings.',
  ],
  en: [
    "🌙 Good evening!\nWe checked all sources today, and no new jobs matched your specialization that you haven't already received.\n\nThe right opportunities take time, so keep building your projects and we'll scan the market again tomorrow.\n\n💼 You can review available roles with /jobs or widen your filters in /settings.",
    '✨ Hey there!\nThe market is quiet for your stack today, with no new listings matching your preferences.\n\nUse this calm moment to polish your CV or add a touch to your GitHub projects for the next wave.\n\n💡 Check past roles with /jobs or adjust your filters in /settings.',
    "🌟 Good evening!\nWe ran a sweep across all sources today, but no new roles matched your interests beyond what you've already seen.\n\nDon't worry, a quiet market is temporary, and tomorrow could bring the opportunity you've been waiting for.\n\n🔍 Browse existing listings with /jobs or broaden your search in /settings.",
    "🌱 Hi there!\nToday was a bit quiet in the job market for your specialization, with no new unseen roles coming through.\n\nA small step every day in your skills makes a difference when it counts, and we'll scan the market with a fresh batch tomorrow.\n\n📋 Review past roles with /jobs or update your preferences in /settings.",
    "👋 Hello!\nWe checked the market today and didn't find new roles matching your current filters.\n\nSometimes a quiet day is a golden chance to organize your portfolio and be ready for tomorrow's strongest openings.\n\n💼 View saved roles with /jobs or try expanding your options in /settings.",
  ],
} as const;

async function sendEmptyDigestEncouragement(
  telegramId: string | number,
  language?: string,
): Promise<void> {
  const pool = language === 'en' ? EMPTY_DIGEST_MESSAGES.en : EMPTY_DIGEST_MESSAGES.ar;
  const msg = pool[Math.floor(Math.random() * pool.length)] ?? pool[0];
  try {
    await bot.api.sendMessage(telegramId, msg);
  } catch (err) {
    logger.warn(
      `[Digest] Failed sending empty-digest encouragement to ${telegramId}: ${(err as Error).message}`,
    );
  }
}

const digestSendHandler: DigestSendHandler = async (userId: string) => {
  try {
    const user = await userRepository.findById(userId);
    const pref = user ? await cachedUserPreferenceRepository.findByUserId(userId) : null;
    const specs = pref?.specializations ?? [];
    if (!user || !pref || specs.length === 0) {
      return { success: true };
    }

    const sentSet = await sentJobRepository.getSentJobIdsForUser(userId);
    const hasFrameworks = Array.isArray(pref.frameworks) && pref.frameworks.length > 0;
    const activeJobs = await prismaJobRepository.findActiveJobsForSpecializations(
      specs,
      250,
      hasFrameworks ? { includeFrameworkFields: true } : undefined,
    );

    const unsentJobs = activeJobs.filter(
      (j) => !sentSet.has(j.id) && (!j.analysisStatus || j.analysisStatus === 'READY'),
    );
    if (unsentJobs.length === 0) {
      await sendEmptyDigestEncouragement(user.telegramId, (user as { language?: string }).language);
      return { success: true };
    }

    const matched = equivalenceMatchingService.matchGroup(
      {
        preferenceHash: pref.preferenceHash,
        specializations: specs,
        regionPreference: pref.regionPreference,
        targetMarkets: pref.targetMarkets,
        targetCountry: pref.targetCountry,
        ...(hasFrameworks
          ? { frameworks: pref.frameworks, frameworkFilterMode: pref.frameworkFilterMode }
          : {}),
        experienceLevel: pref.experienceLevel,
        workType: pref.workType,
        userIds: [userId],
      },
      unsentJobs,
    );

    const filtered =
      pref.workType === 'REMOTE'
        ? matched.filter(
            (m) => m.job.workType !== 'ONSITE' && !/\bon[-\s]?site\b/i.test(m.job.location ?? ''),
          )
        : matched;

    const likedRows = await sentJobRepository.findRecentLikedJobSignals(userId, 25);

    const skillWeights = new Map<string, number>();
    const workTypeWeights = new Map<string, number>();
    for (const row of likedRows) {
      for (const skill of row.skills) {
        const key = skill.trim().toLowerCase();
        if (key) skillWeights.set(key, (skillWeights.get(key) ?? 0) + 1);
      }
      if (row.workType) {
        workTypeWeights.set(row.workType, (workTypeWeights.get(row.workType) ?? 0) + 1);
      }
    }

    const ranked = [...filtered].sort((a, b) => {
      const boostFor = (item: (typeof filtered)[number]): number => {
        let boost = 0;
        for (const s of (item.job as { skills?: string[] }).skills ?? []) {
          boost += Math.min(3, skillWeights.get(s.trim().toLowerCase()) ?? 0) * 2;
        }
        if (item.job.workType && workTypeWeights.has(item.job.workType)) {
          boost += 4;
        }
        return Math.min(20, boost);
      };
      return b.scoring.score + boostFor(b) - (a.scoring.score + boostFor(a));
    });

    const publicBaseUrl = (
      process.env.RENDER_EXTERNAL_URL ||
      process.env.APP_URL ||
      'https://career-platform-6p7y.onrender.com'
    ).replace(/\/+$/, '');

    const jobsToSend = ranked.slice(0, 15).map((m) => ({
      ...m.job,
      id: m.job.id,
      title: m.job.title ?? 'Untitled Role',
      company: sanitizeCompanyName((m.job as { company?: string }).company),
      applicationUrl: m.job.id
        ? `${publicBaseUrl}/go/${m.job.id}?u=${encodeURIComponent(userId)}`
        : m.job.applicationUrl,
      score: m.scoring.score,
    }));

    if (jobsToSend.length === 0) {
      await sendEmptyDigestEncouragement(user.telegramId, (user as { language?: string }).language);
      return { success: true };
    }

    const pageSize = 5;
    const totalPages = Math.ceil(jobsToSend.length / pageSize);

    for (let page = 1; page <= totalPages; page++) {
      if (page > 1) {
        await new Promise((resolve) => setTimeout(resolve, 45));
      }

      const message = formatDigestPageMessage(jobsToSend, {
        language: 'ar',
        pageNumber: page,
        pageSize,
        maxJobs: 15,
        totalAvailableMatches: filtered.length,
      });

      await bot.api.sendMessage(String(user.telegramId), message, getTelegramDigestSendOptions());
    }

    await sentJobRepository.recordBatchSent(
      jobsToSend
        .filter((job): job is typeof job & { id: string } => Boolean(job.id))
        .map((job) => ({
          userId,
          jobId: job.id,
        })),
    );

    return { success: true };
  } catch (err: unknown) {
    const parsed = parseTelegramError(err);
    return {
      success: false,
      error: parsed.message,
      isBlocked: parsed.isBlocked,
      retryAfterSeconds: parsed.retryAfterSeconds,
      errorCode: parsed.errorCode,
    };
  }
};

const chunkedDispatcher = new ChunkedCursorDispatcher({
  deliverySlotRepository,
  userRepository,
  sender: digestSendHandler,
});

export const scheduledDigestRunner = new ScheduledDigestRunner({
  deliverySlotRepository,
  userRepository,
  advisoryLockService,
  dispatcher: chunkedDispatcher,
});

export const missedSlotWatchdogService = new MissedSlotWatchdogService({
  deliverySlotRepository,
  scheduledRunner: scheduledDigestRunner,
  advisoryLockService,
});

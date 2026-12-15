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
} from '../modules/jobs/sources/index.js';
import type { JobSource } from '../modules/jobs/sources/jobSource.interface.js';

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
  ...(env.adzunaAppId && env.adzunaAppKey
    ? [new AdzunaJobSource(env.adzunaAppId, env.adzunaAppKey)]
    : []),
  ...(env.joobleApiKey ? [new JoobleJobSource(env.joobleApiKey, { maxAgeDays: 3 })] : []),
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

const digestSendHandler: DigestSendHandler = async (userId: string) => {
  try {
    const user = await userRepository.findById(userId);
    const pref = user ? await cachedUserPreferenceRepository.findByUserId(userId) : null;
    const specs = pref?.specializations ?? [];
    if (!user || !pref || specs.length === 0) {
      return { success: true };
    }

    const sentSet = await sentJobRepository.getSentJobIdsForUser(userId);
    const activeJobs = await prismaJobRepository.findActiveJobsForSpecializations(specs, 250);

    const unsentJobs = activeJobs.filter(
      (j) => !sentSet.has(j.id) && (!j.analysisStatus || j.analysisStatus === 'READY'),
    );
    if (unsentJobs.length === 0) {
      return { success: true };
    }

    const matched = equivalenceMatchingService.matchGroup(
      {
        preferenceHash: pref.preferenceHash,
        specializations: specs,
        regionPreference: pref.regionPreference,
        targetMarkets: pref.targetMarkets,
        targetCountry: pref.targetCountry,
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

    const jobsToSend = filtered.slice(0, 15).map((m) => ({
      ...m.job,
      id: m.job.id,
      title: m.job.title ?? 'Untitled Role',
      company: (m.job as { company?: string }).company ?? 'Company',
      score: m.scoring.score,
    }));

    if (jobsToSend.length === 0) {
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

import redisClient from './redis.js';

import { RedisAdapter } from '../cache/redis.adapter.js';

import { JobCollectionService } from '../modules/jobs/job.collection.service.js';

import { JobPipelineService } from '../modules/jobs/job.pipeline.service.js';

import env from './env.js';

import {
  JobSourceManager,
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

import { bot } from '../bot/bot.js';
import { advisoryLockService } from '../shared/database/advisoryLock.service.js';
import { ScheduledDigestRunner } from '../modules/delivery/scheduledDigest.runner.js';
import { MissedSlotWatchdogService } from '../modules/delivery/missedSlotWatchdog.service.js';
import {
  formatDigestPageMessage,
  getTelegramDigestSendOptions,
} from '../modules/notifications/telegram/digestCard.formatter.js';

import { prisma } from '../shared/database/prisma.service.js';

import {
  ChunkedCursorDispatcher,
  parseTelegramError,
  type DigestSendHandler,
} from '../modules/delivery/chunkedCursor.dispatcher.js';

import { equivalenceMatchingService } from '../modules/matching/equivalenceMatching.service.js';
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
  ...(env.adzunaAppId && env.adzunaAppKey
    ? [new AdzunaJobSource(env.adzunaAppId, env.adzunaAppKey)]
    : []),
  ...(env.joobleApiKey ? [new JoobleJobSource(env.joobleApiKey, { maxAgeDays: 3 })] : []),
];

import { PrismaJobRepository } from '../modules/jobs/repositories/prismaJob.repository.js';

export const jobSourceManager = new JobSourceManager(activeJobSources);

export const fingerprintService = new FingerprintService();

export const deduplicationService = new DeduplicationService(fingerprintService, cache);

export const prismaJobRepository = new PrismaJobRepository();

export const jobCollectionService = new JobCollectionService(
  jobSourceManager,
  prismaJobRepository,
  deduplicationService,
  fingerprintService,
);

const aiProvider = new GeminiProvider();

const matchingService = new MatchingService(
  aiProvider,
  cache,
  fingerprintService,
)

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
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { preference: true },
    });

    const pref = user?.preference;
    const specs = pref?.specializations ?? [];
    if (!user || !pref || specs.length === 0) {
      return { success: true };
    }

    const sentRows = await prisma.sentJob.findMany({
      where: { userId },
      select: { jobId: true },
    });
    const sentSet = new Set(sentRows.map((r) => r.jobId));

    const activeJobs = await prisma.job.findMany({
      where: {
        status: 'ACTIVE',
        OR: [
          { primarySpecialization: { in: specs } },
          { secondarySpecialization: { in: specs } },
        ],
      },
      orderBy: { publishedAt: 'desc' },
      take: 250,
    });

    const unsentJobs = activeJobs.filter((j) => !sentSet.has(j.id));
    if (unsentJobs.length === 0) {
      return { success: true };
    }

    const matched = equivalenceMatchingService.matchGroup(
      {
        preferenceHash: pref.preferenceHash,
        specializations: specs,
        regionPreference: pref.regionPreference,
        experienceLevel: pref.experienceLevel,
        workType: pref.workType,
        userIds: [userId],
      },
      unsentJobs,
    );

    const filtered =
      pref.workType === 'REMOTE'
        ? matched.filter(
            (m) =>
              m.job.workType !== 'ONSITE' &&
              !/\bon[-\s]?site\b/i.test(m.job.location ?? ''),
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

      await bot.api.sendMessage(
        String(user.telegramId),
        message,
        getTelegramDigestSendOptions(),
      );
    }

    await prisma.sentJob.createMany({
      data: jobsToSend
        .filter((job): job is typeof job & { id: string } => Boolean(job.id))
        .map((job) => ({
          userId,
          jobId: job.id,
        })),
      skipDuplicates: true,
    });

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
  sender: digestSendHandler,
});

export const scheduledDigestRunner = new ScheduledDigestRunner({
  dispatcher: chunkedDispatcher,
});

export const missedSlotWatchdogService = new MissedSlotWatchdogService({
  scheduledRunner: scheduledDigestRunner,
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import ms from 'ms';
import type { Bot } from 'grammy';
import { InMemoryCache } from '../../src/cache/inMemory.cache.js';
import { JobExplorerService } from '../../src/modules/jobs/jobExplorer.service.js';
import { FirstDigestService } from '../../src/modules/delivery/firstDigest.service.js';
import { registerFrameworkSettingsHandler } from '../../src/bot/handlers/frameworkSettings.handler.js';
import { buildFrameworkKeyboard } from '../../src/bot/keyboards/framework.keyboard.js';
import { ALL_FRAMEWORK_OPTIONS } from '../../src/modules/preferences/framework.taxonomy.js';
import {
  ExperienceLevel,
  FrameworkFilterMode,
  JobAnalysisStatus,
  JobStatus,
  RegionPreference,
  RemoteScope,
  Specialization,
  WorkType,
} from '../../src/shared/types/domain.types.js';
import type { JobEntity } from '../../src/modules/jobs/repositories/job.repository.interface.js';
import type { BotContext } from '../../src/bot/context.js';
import { UserStatus } from '../../src/modules/users/user.types.js';

function makeJob(overrides: Partial<JobEntity>): JobEntity {
  const now = new Date();
  return {
    id: overrides.id ?? 'job-1',
    deduplicationKey: overrides.deduplicationKey ?? `d-${overrides.id ?? '1'}`,
    semanticKey: overrides.semanticKey ?? `s-${overrides.id ?? '1'}`,
    title: 'Backend Engineer',
    company: 'Acme',
    source: 'greenhouse',
    url: 'https://example.com/jobs/1',
    applicationUrl: 'https://example.com/apply/1',
    location: 'Worldwide',
    country: null,
    remoteScope: RemoteScope.WORLDWIDE,
    primarySpecialization: Specialization.BACKEND,
    secondarySpecialization: null,
    experienceLevel: ExperienceLevel.MID,
    workType: WorkType.FULL_TIME,
    description: 'Build backend APIs.',
    skills: [],
    salaryMin: null,
    salaryMax: null,
    currency: null,
    publishedAt: new Date(now.getTime() - ms('2h')),
    scrapedAt: now,
    lastSeenAt: now,
    status: JobStatus.ACTIVE,
    analysisStatus: JobAnalysisStatus.READY,
    ...overrides,
  };
}

describe('TASK-70.3: Telegram Bot Shared Stack Integration (BOOST/STRICT, Empty Safety, Back, <= 64B)', () => {
  const sampleJobs: JobEntity[] = [
    makeJob({
      id: 'job-node-title',
      title: 'Senior Node.js Backend Engineer',
      company: 'goto',
      skills: ['TypeScript'],
      description: 'Core platform APIs.',
    }),
    makeJob({
      id: 'job-node-skills',
      title: 'Backend Software Engineer',
      company: 'Onrender',
      skills: ['nodejs', 'PostgreSQL'],
      description: 'Microservices team.',
    }),
    makeJob({
      id: 'job-node-casual-desc',
      title: 'Backend Software Engineer',
      company: 'LegacyCo',
      skills: ['Python', 'Django'],
      description: 'Build Django APIs. Nice to have: familiarity with Node.js tooling.',
    }),
    makeJob({
      id: 'job-laravel',
      title: 'Laravel Backend Developer',
      company: 'PhpCo',
      skills: ['PHP', 'Laravel'],
      description: 'Laravel SaaS.',
    }),
  ];

  const makeExplorer = (userPref: Record<string, unknown>) => {
    const jobRepo = {
      findExplorerCandidates: vi.fn().mockResolvedValue(sampleJobs),
    } as any;
    const prefRepo = {
      findByUserId: vi.fn().mockResolvedValue(userPref),
    } as any;
    const sentJobRepo = {
      getSentJobIdsForUser: vi.fn().mockResolvedValue(new Set<string>()),
    } as any;
    return {
      explorer: new JobExplorerService({
        jobRepository: jobRepo,
        preferenceRepository: prefRepo,
        sentJobRepository: sentJobRepo,
        cache: new InMemoryCache(),
      }),
      jobRepo,
    };
  };

  it('BOOST mode uses shared 70.1 alias + weighted precedence (TITLE > SKILLS > DESCRIPTION) without dropping non-matches and sanitizes placeholders', async () => {
    const { explorer } = makeExplorer({
      userId: 'u-boost',
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.BOTH,
      frameworks: ['NODEJS_TS'],
      frameworkFilterMode: FrameworkFilterMode.BOOST,
      experienceLevel: null,
      workType: null,
    });

    const result = await explorer.getJobsForUser('u-boost', { sort: 'BEST_MATCH', pageSize: 10 });
    expect(result.jobs.map((j) => j.id)).toEqual([
      'job-node-title',
      'job-node-skills',
      'job-node-casual-desc',
      'job-laravel',
    ]);
    expect(result.jobs[0].score!).toBeGreaterThanOrEqual(result.jobs[1].score!);
    expect(result.jobs[0].frameworkScore!).toBeGreaterThan(result.jobs[1].frameworkScore!);
    expect(result.jobs[1].frameworkScore!).toBeGreaterThan(result.jobs[2].frameworkScore!);
    expect(result.jobs[2].score!).toBeGreaterThan(result.jobs[3].score!);
    expect(result.jobs[0].company.toLowerCase()).not.toBe('goto');
    expect(result.jobs[1].company.toLowerCase()).not.toBe('onrender');
  });

  it('STRICT mode excludes mismatched jobs AND casual single description-only mentions via shared 70.1 evaluator', async () => {
    const { explorer } = makeExplorer({
      userId: 'u-strict',
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.BOTH,
      frameworks: ['NODEJS_TS'],
      frameworkFilterMode: FrameworkFilterMode.STRICT,
      experienceLevel: null,
      workType: null,
    });

    const result = await explorer.getJobsForUser('u-strict', { sort: 'BEST_MATCH', pageSize: 10 });
    expect(result.jobs.map((j) => j.id)).toEqual(['job-node-title', 'job-node-skills']);
  });

  it('Empty-preference safety: passes all jobs unchanged even when frameworkFilterMode is STRICT and keeps lean projection', async () => {
    const { explorer, jobRepo } = makeExplorer({
      userId: 'u-empty',
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.BOTH,
      frameworks: [],
      frameworkFilterMode: FrameworkFilterMode.STRICT,
      experienceLevel: null,
      workType: null,
    });

    const result = await explorer.getJobsForUser('u-empty', { sort: 'BEST_MATCH', pageSize: 10 });
    expect(result.jobs).toHaveLength(4);
    expect(jobRepo.findExplorerCandidates).toHaveBeenCalledWith(
      expect.not.objectContaining({ includeFrameworkFields: true }),
    );
  });

  it('FirstDigestService works with shared stack preferences and sanitizes placeholder company names', async () => {
    const { explorer } = makeExplorer({
      userId: 'u-first',
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.BOTH,
      frameworks: ['NODEJS_TS'],
      frameworkFilterMode: FrameworkFilterMode.STRICT,
      experienceLevel: null,
      workType: null,
    });
    const firstDigest = new FirstDigestService({
      jobExplorer: explorer,
      sentJobRepository: { getSentJobIdsForUser: vi.fn().mockResolvedValue(new Set()) } as any,
      linkVerifier: {
        filterLiveJobs: vi.fn().mockImplementation(async (jobs) => jobs),
        verifyJobLinkLiveness: vi.fn(),
      },
    });

    const digest = await firstDigest.generateAndDeliverFirstDigest('u-first', {
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.BOTH,
      frameworks: ['NODEJS_TS'],
      frameworkFilterMode: FrameworkFilterMode.STRICT,
    });

    expect(digest.hasMatches).toBe(true);
    expect(digest.jobs.map((j) => j.jobId)).toEqual(['job-node-title', 'job-node-skills']);
    for (const item of digest.jobs) {
      expect(['goto', 'company', 'onrender']).not.toContain(item.company.toLowerCase());
    }
  });

  describe('/settings Framework Handler, Back Navigation & Callback Data <= 64 Bytes', () => {
    const callbacks: Array<{
      pattern: RegExp | string;
      handler: (ctx: BotContext) => Promise<void>;
    }> = [];
    const mockUserRepo = {
      findByTelegramId: vi.fn(),
      create: vi.fn(),
      findById: vi.fn(),
      updateStatus: vi.fn(),
      markAsDeleted: vi.fn(),
      findActiveRecipients: vi.fn(),
    };
    const mockPrefRepo = {
      savePreferences: vi.fn(),
      findByUserId: vi.fn(),
      findByPreferenceHash: vi.fn(),
      findEquivalenceGroups: vi.fn(),
      deleteByUserId: vi.fn(),
    };

    beforeEach(() => {
      vi.clearAllMocks();
      callbacks.length = 0;
      const mockBot = {
        callbackQuery: vi.fn(
          (pattern: RegExp | string, handler: (ctx: BotContext) => Promise<void>) => {
            callbacks.push({ pattern, handler });
          },
        ),
      };
      registerFrameworkSettingsHandler(mockBot as unknown as Bot<BotContext>, {
        userRepository: mockUserRepo,
        preferenceRepository: mockPrefRepo,
      });
    });

    it('normalizes legacy/alias frameworks on settings_edit_fw and fw:save using shared taxonomy without duplicates', async () => {
      mockUserRepo.findByTelegramId.mockResolvedValue({
        id: 'usr-1',
        telegramId: 555,
        status: UserStatus.ACTIVE,
      });
      mockPrefRepo.findByUserId.mockResolvedValue({
        id: 'pref-1',
        userId: 'usr-1',
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        frameworks: ['nodejs', 'node.js'],
        frameworkFilterMode: FrameworkFilterMode.BOOST,
      });

      const editEntry = callbacks.find((c) => c.pattern === 'settings_edit_fw');
      expect(editEntry).toBeDefined();

      const ctx = {
        from: { id: 555 },
        session: { language: 'en' },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        editMessageText: vi.fn().mockResolvedValue(undefined),
      } as unknown as BotContext;

      await editEntry!.handler(ctx);
      expect(ctx.session.selectedFrameworks).toEqual(['NODEJS_TS']);
    });

    it('keeps every generated framework keyboard callback_data <= 64 bytes and includes settings_back', () => {
      const kb = buildFrameworkKeyboard({
        specializations: Object.values(Specialization),
        selectedFrameworks: ['NODEJS_TS'],
        mode: FrameworkFilterMode.BOOST,
        lang: 'ar',
        context: 'settings',
      });

      const buttons = kb.inline_keyboard.flat();
      expect(buttons.some((b) => b.callback_data === 'settings_back')).toBe(true);
      for (const btn of buttons) {
        if (btn.callback_data) {
          expect(Buffer.byteLength(btn.callback_data, 'utf8')).toBeLessThanOrEqual(64);
        }
      }
      for (const fw of ALL_FRAMEWORK_OPTIONS) {
        expect(Buffer.byteLength(`fw:t:${fw.id}`, 'utf8')).toBeLessThanOrEqual(64);
      }
    });
  });
});

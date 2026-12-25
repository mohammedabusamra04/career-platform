import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Bot } from 'grammy';
import { registerStartHandler } from '../../src/bot/handlers/start.handler.js';
import { registerSpecializationHandler } from '../../src/bot/handlers/specialization.handler.js';
import { registerSettingsHandler } from '../../src/bot/handlers/settings.handler.js';
import { registerRegionHandler } from '../../src/bot/handlers/region.handler.js';
import { registerExperienceStepHandler } from '../../src/bot/handlers/experienceStep.handler.js';
import { registerConfirmationHandler } from '../../src/bot/handlers/confirmation.handler.js';
import { buildFrameworkKeyboard } from '../../src/bot/keyboards/framework.keyboard.js';
import {
  isValidCallbackData,
  telegramCallbackSchema,
} from '../../src/bot/middleware/callbackValidation.middleware.js';
import {
  FrameworkFilterMode,
  MarketScope,
  RegionPreference,
  Specialization,
} from '../../src/shared/types/domain.types.js';
import type { FirstDigestService } from '../../src/modules/delivery/firstDigest.service.js';
import type { BotContext } from '../../src/bot/context.js';

describe('TASK-68: Framework Step in /start Onboarding Flow', () => {
  type CommandHandler = (ctx: BotContext) => Promise<void>;
  type CallbackHandler = (ctx: BotContext) => Promise<void>;

  const callbackHandlers: Array<{ pattern: RegExp | string; handler: CallbackHandler }> = [];
  let startCommandHandler: CommandHandler | undefined;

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

  const mockDigestService = {
    generateAndDeliverFirstDigest: vi.fn().mockResolvedValue({
      hasMatches: false,
      totalMatches: 0,
      page: 1,
      totalPages: 0,
      jobs: [],
      deliveredJobIds: [],
    }),
    formatDigestMessage: vi.fn().mockReturnValue(''),
    buildEmptyStateKeyboard: vi.fn(),
    recordDeliveredJobs: vi.fn().mockResolvedValue(undefined),
  } as unknown as FirstDigestService;

  beforeEach(() => {
    vi.clearAllMocks();
    callbackHandlers.length = 0;
    startCommandHandler = undefined;

    const mockBot = {
      command: vi.fn((cmd: string, handler: CommandHandler) => {
        if (cmd === 'start') startCommandHandler = handler;
      }),
      callbackQuery: vi.fn((pattern: RegExp | string, handler: CallbackHandler) => {
        callbackHandlers.push({ pattern, handler });
      }),
      hears: vi.fn(),
      on: vi.fn(),
    };

    registerStartHandler(mockBot as unknown as Bot<BotContext>, {
      userRepository: mockUserRepo,
      preferenceRepository: mockPrefRepo,
    });
    registerSpecializationHandler(mockBot as unknown as Bot<BotContext>, {
      userRepository: mockUserRepo,
      preferenceRepository: mockPrefRepo,
    });
    registerSettingsHandler(mockBot as unknown as Bot<BotContext>, {
      userRepository: mockUserRepo,
      preferenceRepository: mockPrefRepo,
    });
    registerRegionHandler(mockBot as unknown as Bot<BotContext>, {
      userRepository: mockUserRepo,
      preferenceRepository: mockPrefRepo,
    });
    registerExperienceStepHandler(mockBot as unknown as Bot<BotContext>, {
      userRepository: mockUserRepo,
      preferenceRepository: mockPrefRepo,
    });
    registerConfirmationHandler(mockBot as unknown as Bot<BotContext>, {
      userRepository: mockUserRepo,
      preferenceRepository: mockPrefRepo,
      firstDigestService: mockDigestService,
    });
  });

  const getHandlerFor = (data: string) => {
    for (const entry of callbackHandlers) {
      if (typeof entry.pattern === 'string' && entry.pattern === data) {
        return { handler: entry.handler, match: null };
      }
      if (entry.pattern instanceof RegExp) {
        const match = data.match(entry.pattern);
        if (match) {
          return { handler: entry.handler, match };
        }
      }
    }
    return null;
  };

  it('whitelists fw:back and fw:next callbacks within 64-byte Telegram limit', () => {
    for (const cb of ['fw:back', 'fw:next']) {
      expect(Buffer.byteLength(cb, 'utf8')).toBeLessThanOrEqual(64);
      expect(isValidCallbackData(cb)).toBe(true);
      expect(telegramCallbackSchema.safeParse(cb).success).toBe(true);
    }
  });

  it('builds onboarding framework keyboard with Back (fw:back) and Next/Skip (fw:next) instead of Save', () => {
    const kb = buildFrameworkKeyboard({
      specializations: [Specialization.BACKEND],
      selectedFrameworks: [],
      mode: FrameworkFilterMode.BOOST,
      lang: 'ar',
      context: 'onboarding',
    });

    const buttons = kb.inline_keyboard.flat();
    expect(buttons.some((b) => b.callback_data === 'fw:back')).toBe(true);
    expect(buttons.some((b) => b.callback_data === 'fw:next')).toBe(true);
    expect(buttons.some((b) => b.callback_data === 'fw:save')).toBe(false);
    expect(buttons.some((b) => b.callback_data === 'settings_back')).toBe(false);
  });

  it('loads existing frameworks on /start and runs full onboarding flow Specializations -> Frameworks -> Market -> Experience -> Summary -> Confirm', async () => {
    mockUserRepo.findByTelegramId.mockResolvedValue({
      id: 'usr-onboard-1',
      telegramId: 555666,
    });
    mockPrefRepo.findByUserId.mockResolvedValue({
      id: 'pref-1',
      userId: 'usr-onboard-1',
      specializations: [Specialization.BACKEND],
      regionPreference: RegionPreference.BOTH,
      frameworks: ['LARAVEL'],
      frameworkFilterMode: FrameworkFilterMode.BOOST,
    });
    mockPrefRepo.savePreferences.mockResolvedValue({});

    const ctx = {
      from: { id: 555666, first_name: 'Omar' },
      chat: { id: 555666 },
      session: { language: 'ar', step: 'specializations', preferences: {} },
      answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
      reply: vi.fn().mockResolvedValue({ message_id: 201 }),
      editMessageText: vi.fn().mockResolvedValue(undefined),
      editMessageReplyMarkup: vi.fn().mockResolvedValue(undefined),
      api: { editMessageText: vi.fn().mockResolvedValue(undefined) },
    } as unknown as BotContext;

    await startCommandHandler!(ctx);
    expect(ctx.session.specEditContext).not.toBe('settings');
    expect(ctx.session.selectedFrameworks).toEqual(['LARAVEL']);

    // Step 1 -> Step 2 (Frameworks)
    const specSubmit = getHandlerFor('spec_submit');
    await specSubmit!.handler(ctx);
    expect(ctx.session.step).toBe('frameworks');
    expect(ctx.session.fwEditContext).toBe('onboarding');

    // Toggle NODEJS_TS and switch to STRICT
    const fwToggle = getHandlerFor('fw:t:NODEJS_TS');
    await fwToggle!.handler({ ...ctx, match: fwToggle!.match } as unknown as BotContext);
    expect(ctx.session.selectedFrameworks).toEqual(['LARAVEL', 'NODEJS_TS']);

    const fwMode = getHandlerFor('fw:m:STRICT');
    await fwMode!.handler({ ...ctx, match: fwMode!.match } as unknown as BotContext);
    expect(ctx.session.selectedFrameworkMode).toBe(FrameworkFilterMode.STRICT);

    // Step 2 -> Step 3 (Market Scope)
    const fwNext = getHandlerFor('fw:next');
    expect(fwNext).not.toBeNull();
    await fwNext!.handler(ctx);
    expect(ctx.session.step).toBe('region');
    expect(ctx.session.selectedMarkets).toEqual([
      MarketScope.ARAB_REMOTE,
      MarketScope.GLOBAL_REMOTE,
    ]);

    // Step 3 -> Step 4 (Experience)
    const regionSubmit = getHandlerFor('region_submit');
    await regionSubmit!.handler(ctx);
    expect(ctx.session.step).toBe('experience-level');

    // Step 4 -> Summary Confirmation (includes frameworks)
    const expSubmit = getHandlerFor('exp_step_submit');
    await expSubmit!.handler(ctx);
    expect(ctx.session.step).toBe('confirmation');
    expect(ctx.editMessageText).toHaveBeenLastCalledWith(
      expect.stringContaining('Node.js / TS'),
      expect.anything(),
    );

    // Confirm -> persists frameworks + passes to firstDigestService
    const prefConfirm = getHandlerFor('pref_confirm');
    await prefConfirm!.handler(ctx);
    expect(mockPrefRepo.savePreferences).toHaveBeenCalledWith(
      'usr-onboard-1',
      expect.objectContaining({
        specializations: [Specialization.BACKEND],
        frameworks: ['LARAVEL', 'NODEJS_TS'],
        frameworkFilterMode: FrameworkFilterMode.STRICT,
      }),
    );
    expect(mockDigestService.generateAndDeliverFirstDigest).toHaveBeenCalledWith(
      'usr-onboard-1',
      expect.objectContaining({
        frameworks: ['LARAVEL', 'NODEJS_TS'],
        frameworkFilterMode: FrameworkFilterMode.STRICT,
      }),
    );
  });

  it('supports Back navigation fw:back -> specializations and region_back -> frameworks during onboarding', async () => {
    const ctx = {
      from: { first_name: 'Omar' },
      session: {
        step: 'region',
        language: 'en',
        specEditContext: 'onboarding',
        fwEditContext: 'onboarding',
        regionEditContext: 'onboarding',
        selectedSpecializations: [Specialization.FRONTEND],
        selectedFrameworks: ['REACT'],
        selectedFrameworkMode: FrameworkFilterMode.BOOST,
        preferences: {},
      },
      answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
      editMessageText: vi.fn().mockResolvedValue(undefined),
    } as unknown as BotContext;

    const regionBack = getHandlerFor('region_back');
    await regionBack!.handler(ctx);
    expect(ctx.session.step).toBe('frameworks');

    const fwBack = getHandlerFor('fw:back');
    expect(fwBack).not.toBeNull();
    await fwBack!.handler(ctx);
    expect(ctx.session.step).toBe('specializations');
  });
});


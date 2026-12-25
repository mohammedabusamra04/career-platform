import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Bot } from 'grammy';
import { registerSettingsHandler } from '../../src/bot/handlers/settings.handler.js';
import { registerSpecializationHandler } from '../../src/bot/handlers/specialization.handler.js';
import { registerRegionHandler } from '../../src/bot/handlers/region.handler.js';
import { buildSettingsKeyboard } from '../../src/bot/keyboards/settings.keyboard.js';
import { buildFrameworkKeyboard } from '../../src/bot/keyboards/framework.keyboard.js';
import { buildSpecializationKeyboard } from '../../src/bot/keyboards/specialization.keyboard.js';
import { buildExperienceSettingsKeyboard } from '../../src/bot/handlers/settingsDashboard.formatter.js';
import { buildRegionKeyboard } from '../../src/bot/keyboards/region.keyboard.js';
import { buildCountryKeyboard } from '../../src/bot/keyboards/country.keyboard.js';
import {
  isValidCallbackData,
  telegramCallbackSchema,
} from '../../src/bot/middleware/callbackValidation.middleware.js';
import { ALL_FRAMEWORK_OPTIONS } from '../../src/modules/preferences/framework.taxonomy.js';
import {
  FrameworkFilterMode,
  MarketScope,
  RegionPreference,
  Specialization,
} from '../../src/shared/types/domain.types.js';
import { UserStatus } from '../../src/modules/users/user.types.js';
import type { BotContext } from '../../src/bot/context.js';

describe('TASK-68: /settings Framework Selector & Back Navigation Across All Steps', () => {
  type CommandHandler = (ctx: BotContext) => Promise<void>;
  type CallbackHandler = (ctx: BotContext) => Promise<void>;

  const callbackQueryHandlers: Array<{ pattern: RegExp | string; handler: CallbackHandler }> = [];
  let settingsCommandHandler: CommandHandler | undefined;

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
    callbackQueryHandlers.length = 0;
    settingsCommandHandler = undefined;

    const mockBot = {
      command: vi.fn((cmd: string, handler: CommandHandler) => {
        if (cmd === 'settings') {
          settingsCommandHandler = handler;
        }
      }),
      callbackQuery: vi.fn((pattern: RegExp | string, handler: CallbackHandler) => {
        callbackQueryHandlers.push({ pattern, handler });
      }),
      on: vi.fn(),
    };

    registerSettingsHandler(mockBot as unknown as Bot<BotContext>, {
      userRepository: mockUserRepo,
      preferenceRepository: mockPrefRepo,
    });
    registerSpecializationHandler(mockBot as unknown as Bot<BotContext>, {
      userRepository: mockUserRepo,
      preferenceRepository: mockPrefRepo,
    });
    registerRegionHandler(mockBot as unknown as Bot<BotContext>, {
      userRepository: mockUserRepo,
      preferenceRepository: mockPrefRepo,
    });
  });

  const getHandlerFor = (data: string) => {
    for (const entry of callbackQueryHandlers) {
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

  describe('Telegram Callback Data <= 64 Bytes & Whitelist Compliance', () => {
    it('keeps every framework, mode, pagination, and back callback strictly <= 64 bytes and whitelisted', () => {
      const staticCallbacks = [
        'settings_edit_fw',
        'fw:m:BOOST',
        'fw:m:STRICT',
        'fw:p:1',
        'fw:p:2',
        'fw:clear',
        'fw:save',
        'settings_back',
        'region_back',
        'country_back',
      ];

      for (const cb of staticCallbacks) {
        expect(Buffer.byteLength(cb, 'utf8')).toBeLessThanOrEqual(64);
        expect(isValidCallbackData(cb)).toBe(true);
        expect(telegramCallbackSchema.safeParse(cb).success).toBe(true);
      }

      for (const fw of ALL_FRAMEWORK_OPTIONS) {
        const cb = `fw:t:${fw.id}`;
        expect(Buffer.byteLength(cb, 'utf8'), `${cb} exceeds 64 bytes`).toBeLessThanOrEqual(64);
        expect(isValidCallbackData(cb), `${cb} rejected by callbackValidation`).toBe(true);
      }
    });
  });

  describe('Framework Selector Flow in /settings', () => {
    it('renders Frameworks & Stack button on /settings dashboard', () => {
      const kb = buildSettingsKeyboard('ar');
      const buttons = kb.inline_keyboard.flat();
      expect(buttons.some((b) => b.callback_data === 'settings_edit_fw')).toBe(true);
    });

    it('opens framework keyboard filtered to user selected specializations', async () => {
      mockUserRepo.findByTelegramId.mockResolvedValue({
        id: 'usr-1',
        telegramId: 12345,
        status: UserStatus.ACTIVE,
      });
      mockPrefRepo.findByUserId.mockResolvedValue({
        id: 'pref-1',
        userId: 'usr-1',
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        frameworks: ['LARAVEL'],
        frameworkFilterMode: FrameworkFilterMode.BOOST,
      });

      const route = getHandlerFor('settings_edit_fw');
      expect(route).not.toBeNull();

      const mockCtx = {
        from: { id: 12345 },
        session: {
          language: 'en',
          selectedSpecializations: [Specialization.BACKEND],
        },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        editMessageText: vi.fn().mockResolvedValue(undefined),
      } as unknown as BotContext;

      await route!.handler(mockCtx);

      expect(mockCtx.session.step).toBe('frameworks');
      expect(mockCtx.session.selectedFrameworks).toEqual(['LARAVEL']);
      expect(mockCtx.editMessageText).toHaveBeenCalledTimes(1);

      const editCall = (mockCtx.editMessageText as ReturnType<typeof vi.fn>).mock.calls[0];
      const markup = editCall[1].reply_markup;
      const buttons = markup.inline_keyboard.flat();
      const fwCallbacks = buttons
        .map((b: { callback_data?: string }) => b.callback_data)
        .filter((d?: string): d is string => Boolean(d?.startsWith('fw:t:')));

      expect(fwCallbacks).toContain('fw:t:LARAVEL');
      expect(fwCallbacks).not.toContain('fw:t:FIGMA');
      expect(
        buttons.some((b: { callback_data?: string }) => b.callback_data === 'settings_back'),
      ).toBe(true);
    });

    it('toggles frameworks, switches BOOST/STRICT mode, and saves to preferenceRepository', async () => {
      mockUserRepo.findByTelegramId.mockResolvedValue({
        id: 'usr-1',
        telegramId: 12345,
        status: UserStatus.ACTIVE,
      });
      mockPrefRepo.findByUserId.mockResolvedValue({
        id: 'pref-1',
        userId: 'usr-1',
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.ARAB,
        targetMarkets: [MarketScope.ARAB_REMOTE],
        targetCountry: null,
        experienceLevel: 'MID',
        workType: null,
        frameworks: [],
        frameworkFilterMode: FrameworkFilterMode.BOOST,
      });
      mockPrefRepo.savePreferences.mockResolvedValue({});

      const session: BotContext['session'] = {
        step: 'frameworks',
        language: 'ar',
        selectedSpecializations: [Specialization.BACKEND],
        selectedFrameworks: [],
        selectedFrameworkMode: FrameworkFilterMode.BOOST,
        preferences: {},
      };

      const toggleRoute = getHandlerFor('fw:t:NODEJS_TS');
      expect(toggleRoute).not.toBeNull();
      await toggleRoute!.handler({
        match: toggleRoute!.match,
        session,
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        editMessageReplyMarkup: vi.fn().mockResolvedValue(undefined),
      } as unknown as BotContext);
      expect(session.selectedFrameworks).toEqual(['NODEJS_TS']);

      const modeRoute = getHandlerFor('fw:m:STRICT');
      expect(modeRoute).not.toBeNull();
      await modeRoute!.handler({
        match: modeRoute!.match,
        session,
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        editMessageText: vi.fn().mockResolvedValue(undefined),
      } as unknown as BotContext);
      expect(session.selectedFrameworkMode).toBe(FrameworkFilterMode.STRICT);

      const saveRoute = getHandlerFor('fw:save');
      expect(saveRoute).not.toBeNull();
      await saveRoute!.handler({
        from: { id: 12345 },
        session,
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        editMessageText: vi.fn().mockResolvedValue(undefined),
      } as unknown as BotContext);

      expect(mockPrefRepo.savePreferences).toHaveBeenCalledWith(
        'usr-1',
        expect.objectContaining({
          specializations: [Specialization.BACKEND],
          targetMarkets: [MarketScope.ARAB_REMOTE],
          experienceLevel: 'MID',
          frameworks: ['NODEJS_TS'],
          frameworkFilterMode: FrameworkFilterMode.STRICT,
        }),
      );
    });
  });

  describe('Back / رجوع Button on Every /settings Sub-Screen', () => {
    it('renders Back button on every /settings sub-screen keyboard', () => {
      const specKb = buildSpecializationKeyboard([Specialization.BACKEND], 'ar', {
        showBackButton: true,
      });
      const fwKb = buildFrameworkKeyboard({
        specializations: [Specialization.BACKEND],
        selectedFrameworks: [],
        mode: FrameworkFilterMode.BOOST,
        lang: 'ar',
      });
      const regionKb = buildRegionKeyboard([MarketScope.ARAB_REMOTE], 'ar');
      const countryKb = buildCountryKeyboard('EG', 'ar', 1);
      const expKb = buildExperienceSettingsKeyboard('MID', 'ar');

      for (const kb of [specKb, fwKb, regionKb, countryKb, expKb]) {
        const flat = kb.inline_keyboard.flat();
        const backBtn = flat.find(
          (b) =>
            b.callback_data === 'settings_back' ||
            b.callback_data === 'region_back' ||
            b.callback_data === 'country_back',
        );
        expect(backBtn).toBeDefined();
        expect(backBtn?.text).toMatch(/رجوع|السابق|Back/i);
      }
    });

    it('returns from settings_edit_specs back to /settings dashboard without mutating saved DB preferences', async () => {
      mockUserRepo.findByTelegramId.mockResolvedValue({
        id: 'usr-1',
        telegramId: 100,
        status: UserStatus.ACTIVE,
      });
      mockPrefRepo.findByUserId.mockResolvedValue({
        id: 'pref-1',
        userId: 'usr-1',
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
        frameworks: ['LARAVEL'],
        frameworkFilterMode: FrameworkFilterMode.BOOST,
      });

      const editSpecs = getHandlerFor('settings_edit_specs');
      const backRoute = getHandlerFor('settings_back');
      expect(editSpecs).not.toBeNull();
      expect(backRoute).not.toBeNull();

      const ctx = {
        from: { id: 100, first_name: 'Ali' },
        session: {
          language: 'ar',
          selectedSpecializations: [Specialization.BACKEND],
        },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        editMessageText: vi.fn().mockResolvedValue(undefined),
      } as unknown as BotContext;

      await editSpecs!.handler(ctx);
      expect(ctx.session.specEditContext).toBe('settings');

      // Simulate unsaved toggle in session
      ctx.session.selectedSpecializations = [Specialization.BACKEND, Specialization.FRONTEND];

      await backRoute!.handler(ctx);
      // Saved preferences not mutated; session restored from saved DB preferences
      expect(mockPrefRepo.savePreferences).not.toHaveBeenCalled();
      expect(ctx.session.selectedSpecializations).toEqual([Specialization.BACKEND]);
      expect(ctx.editMessageText).toHaveBeenLastCalledWith(
        expect.stringContaining('DeployMe'),
        expect.objectContaining({ reply_markup: expect.anything() }),
      );
    });

    it('returns from settings_edit_region (region_back) directly to /settings dashboard when opened from /settings', async () => {
      mockUserRepo.findByTelegramId.mockResolvedValue({
        id: 'usr-1',
        telegramId: 100,
        status: UserStatus.ACTIVE,
      });
      mockPrefRepo.findByUserId.mockResolvedValue({
        id: 'pref-1',
        userId: 'usr-1',
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.ARAB,
        targetMarkets: [MarketScope.ARAB_REMOTE],
      });

      const regionBack = getHandlerFor('region_back');
      expect(regionBack).not.toBeNull();

      const ctx = {
        from: { id: 100 },
        session: {
          step: 'region',
          regionEditContext: 'settings',
          language: 'en',
          selectedSpecializations: [Specialization.BACKEND],
          selectedMarkets: [MarketScope.GLOBAL_REMOTE], // unsaved change
        },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        editMessageText: vi.fn().mockResolvedValue(undefined),
      } as unknown as BotContext;

      await regionBack!.handler(ctx);

      expect(mockPrefRepo.savePreferences).not.toHaveBeenCalled();
      expect(ctx.session.regionEditContext).toBeUndefined();
      expect(ctx.editMessageText).toHaveBeenCalledWith(
        expect.stringContaining('DeployMe Pipeline Settings'),
        expect.anything(),
      );
    });

    it('handles repeated clicks on settings_back gracefully when editMessageText throws message not modified', async () => {
      mockUserRepo.findByTelegramId.mockResolvedValue({
        id: 'usr-1',
        telegramId: 100,
        status: UserStatus.ACTIVE,
      });
      mockPrefRepo.findByUserId.mockResolvedValue({
        id: 'pref-1',
        userId: 'usr-1',
        specializations: [Specialization.BACKEND],
        regionPreference: RegionPreference.BOTH,
      });

      const backRoute = getHandlerFor('settings_back');
      const ctx = {
        from: { id: 100 },
        session: { language: 'ar' },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        editMessageText: vi
          .fn()
          .mockRejectedValue(new Error('Bad Request: message is not modified')),
      } as unknown as BotContext;

      await expect(backRoute!.handler(ctx)).resolves.not.toThrow();
      await expect(backRoute!.handler(ctx)).resolves.not.toThrow();
    });
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Bot } from 'grammy';
import { registerRegionHandler } from '../../src/bot/handlers/region.handler.js';
import { buildRegionKeyboard } from '../../src/bot/keyboards/region.keyboard.js';
import type { BotContext } from '../../src/bot/context.js';
import {
  MarketScope,
  RegionPreference,
  Specialization,
} from '../../src/shared/types/domain.types.js';
import { isValidCallbackData } from '../../src/bot/middleware/callbackValidation.middleware.js';

describe('TASK-60 Pillar 1: Multi-Select Market & Conditional Country Selection', () => {
  type CallbackHandler = (ctx: BotContext) => Promise<void>;
  type TextHandler = (ctx: BotContext) => Promise<void>;
  const callbackQueryHandlers: Array<{ pattern: RegExp | string; handler: CallbackHandler }> = [];
  const textHandlers: TextHandler[] = [];

  let mockBot: {
    callbackQuery: ReturnType<typeof vi.fn>;
    on: ReturnType<typeof vi.fn>;
  };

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
    textHandlers.length = 0;
    mockBot = {
      callbackQuery: vi.fn((pattern: RegExp | string, handler: CallbackHandler) => {
        callbackQueryHandlers.push({ pattern, handler });
      }),
      on: vi.fn((_event: string, handler: TextHandler) => {
        textHandlers.push(handler);
      }),
    };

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

  it('builds a multi-select toggle keyboard with Arab Remote, Global Remote, Local, and Confirm', () => {
    const keyboard = buildRegionKeyboard([MarketScope.ARAB_REMOTE, MarketScope.LOCAL], 'en');
    const buttons = keyboard.inline_keyboard.flat();

    const arabBtn = buttons.find((b) => b.callback_data === 'market_toggle:ARAB_REMOTE');
    const globalBtn = buttons.find((b) => b.callback_data === 'market_toggle:GLOBAL_REMOTE');
    const localBtn = buttons.find((b) => b.callback_data === 'market_toggle:LOCAL');
    const confirmBtn = buttons.find((b) => b.callback_data === 'region_submit');

    expect(arabBtn?.text).toContain('✅');
    expect(globalBtn?.text).not.toContain('✅');
    expect(localBtn?.text).toContain('✅');
    expect(confirmBtn).toBeDefined();
  });

  it('authorizes multi-select market and country callbacks in callbackValidationMiddleware', () => {
    expect(isValidCallbackData('market_toggle:ARAB_REMOTE')).toBe(true);
    expect(isValidCallbackData('market_toggle:GLOBAL_REMOTE')).toBe(true);
    expect(isValidCallbackData('market_toggle:LOCAL')).toBe(true);
    expect(isValidCallbackData('country_select:EG')).toBe(true);
    expect(isValidCallbackData('country_select:DE')).toBe(true);
    expect(isValidCallbackData('country_page:1')).toBe(true);
    expect(isValidCallbackData('country_back')).toBe(true);
  });

  it('toggles MarketScope choices in session without erasing other active markets', async () => {
    const route = getHandlerFor('market_toggle:LOCAL');
    expect(route).not.toBeNull();

    const mockCtx = {
      match: route!.match,
      session: {
        step: 'region',
        language: 'en',
        selectedSpecializations: [Specialization.BACKEND],
        selectedMarkets: [MarketScope.ARAB_REMOTE],
        preferences: {},
      },
      answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
      editMessageReplyMarkup: vi.fn().mockResolvedValue(undefined),
    } as unknown as BotContext;

    await route!.handler(mockCtx);

    expect(mockCtx.session.selectedMarkets).toEqual([MarketScope.ARAB_REMOTE, MarketScope.LOCAL]);
    expect(mockCtx.editMessageReplyMarkup).toHaveBeenCalled();

    // Toggle off
    await route!.handler(mockCtx);
    expect(mockCtx.session.selectedMarkets).toEqual([MarketScope.ARAB_REMOTE]);
  });

  it('skips country prompt and advances directly to experience-level when LOCAL is NOT selected', async () => {
    const route = getHandlerFor('region_submit');
    expect(route).not.toBeNull();

    const mockCtx = {
      session: {
        step: 'region',
        language: 'en',
        selectedSpecializations: [Specialization.BACKEND],
        selectedMarkets: [MarketScope.GLOBAL_REMOTE],
        selectedCountry: 'EG',
        preferences: {},
      },
      answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
      editMessageText: vi.fn().mockResolvedValue(undefined),
      reply: vi.fn().mockResolvedValue(undefined),
    } as unknown as BotContext;

    await route!.handler(mockCtx);

    expect(mockCtx.session.step).toBe('experience-level');
    expect(mockCtx.session.selectedCountry).toBeNull();
    expect(mockCtx.session.selectedRegion).toBe(RegionPreference.INTERNATIONAL);
  });

  it('prompts for Arab & international country selection ONLY when LOCAL is toggled on', async () => {
    const route = getHandlerFor('region_submit');
    expect(route).not.toBeNull();

    const mockCtx = {
      session: {
        step: 'region',
        language: 'en',
        selectedSpecializations: [Specialization.BACKEND],
        selectedMarkets: [MarketScope.ARAB_REMOTE, MarketScope.LOCAL],
        preferences: {},
      },
      answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
      editMessageText: vi.fn().mockResolvedValue(undefined),
      reply: vi.fn().mockResolvedValue(undefined),
    } as unknown as BotContext;

    await route!.handler(mockCtx);

    expect(mockCtx.session.step).toBe('country');
    expect(mockCtx.editMessageText).toHaveBeenCalledWith(
      expect.stringMatching(/country|دولة|بلد/i),
      expect.objectContaining({
        reply_markup: expect.anything(),
      }),
    );
  });

  it('saves targetCountry and advances to experience-level when country_select is clicked', async () => {
    const route = getHandlerFor('country_select:DE');
    expect(route).not.toBeNull();

    const mockCtx = {
      match: route!.match,
      session: {
        step: 'country',
        language: 'en',
        selectedSpecializations: [Specialization.BACKEND],
        selectedMarkets: [MarketScope.LOCAL],
        preferences: {},
      },
      answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
      editMessageText: vi.fn().mockResolvedValue(undefined),
      reply: vi.fn().mockResolvedValue(undefined),
    } as unknown as BotContext;

    await route!.handler(mockCtx);

    expect(mockCtx.session.selectedCountry).toBe('DE');
    expect(mockCtx.session.step).toBe('experience-level');
  });
});

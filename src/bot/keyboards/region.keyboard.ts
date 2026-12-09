import { InlineKeyboard } from 'grammy';
import {
  MarketScope,
  RegionPreference,
  deriveMarketsFromRegionPreference,
} from '../../modules/preferences/preference.taxonomy.js';
import type { SupportedLanguage } from '../session.js';

export interface MarketOption {
  key: MarketScope;
  icon: string;
  labelAr: string;
  labelEn: string;
}

export const MARKET_OPTIONS: MarketOption[] = [
  {
    key: MarketScope.ARAB_REMOTE,
    icon: '🏢',
    labelAr: 'عمل عن بُعد (السوق العربي)',
    labelEn: 'Arab Remote',
  },
  {
    key: MarketScope.GLOBAL_REMOTE,
    icon: '🌐',
    labelAr: 'عمل عن بُعد (دولي / عالمي)',
    labelEn: 'Global Remote (Worldwide / EMEA)',
  },
  {
    key: MarketScope.LOCAL,
    icon: '📍',
    labelAr: 'محلي / داخل بلدي (حضوري / هجين)',
    labelEn: 'Local / Inside My Country (On-site / Hybrid)',
  },
];

/**
 * Builds the multi-select inline keyboard for selecting target work markets.
 * Supports toggling Arab Remote, Global Remote, and Local / Inside My Country,
 * plus Confirm and Back navigation.
 */
export function buildRegionKeyboard(
  selected: MarketScope[] | RegionPreference = [MarketScope.ARAB_REMOTE, MarketScope.GLOBAL_REMOTE],
  lang: SupportedLanguage = 'ar',
): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  const activeMarkets = Array.isArray(selected)
    ? selected
    : deriveMarketsFromRegionPreference(selected);
  const selectedSet = new Set<MarketScope>(activeMarkets);

  for (const option of MARKET_OPTIONS) {
    const isSelected = selectedSet.has(option.key);
    const baseLabel = lang === 'ar' ? option.labelAr : option.labelEn;
    const prefix = isSelected ? '✅' : option.icon;
    keyboard.text(`${prefix} ${baseLabel}`, `market_toggle:${option.key}`).row();
  }

  const backLabel = lang === 'ar' ? 'السابق ↩️' : 'Back ↩️';
  const confirmLabel = lang === 'ar' ? 'تأكيد النطاق ✅' : 'Confirm ✅';

  keyboard.text(backLabel, 'region_back').text(confirmLabel, 'region_submit');

  return keyboard;
}

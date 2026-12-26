import { Search, RotateCcw } from 'lucide-react';
import {
  COUNTRY_OPTIONS,
  EXPERIENCE_LABELS,
  MARKET_LABELS,
  SPEC_LABELS,
  WORK_TYPE_LABELS,
  getLocalizedText,
  getUiCopy,
  type UiLang,
} from '../i18n/copy.js';
import {
  resolveFrameworkSelectOptions,
  resolveSelectedFrameworkSlug,
  type QuickStackChip,
} from '../utils/quickStackChips.js';
import type { JobFiltersState } from '../utils/urlSync.js';

interface FiltersBarProps {
  filters: JobFiltersState;
  chips: QuickStackChip[];
  lang: UiLang;
  onUpdate: (patch: Partial<JobFiltersState>) => void;
  onReset: () => void;
}

export function FiltersBar({ filters, chips, lang, onUpdate, onReset }: FiltersBarProps) {
  const t = getUiCopy(lang);
  const frameworkOptions = resolveFrameworkSelectOptions(filters.spec);
  const selectedFrameworkSlug = resolveSelectedFrameworkSlug(filters.q, frameworkOptions);

  return (
    <section className="filters-panel" aria-label="Job search filters">
      <div className="search-row">
        <div className="search-input-wrap">
          <Search size={17} />
          <input
            type="search"
            className="search-input"
            value={filters.q}
            onChange={(e) => {
              onUpdate({ q: e.target.value, page: 1 });
            }}
            placeholder={t.searchPlaceholder}
            aria-label={t.searchPlaceholder}
          />
        </div>
        <button type="button" className="icon-btn" onClick={onReset}>
          <RotateCcw size={14} />
          <span>{t.resetFilters}</span>
        </button>
      </div>

      <div className="chips-row">
        <span className="filter-label">{t.quickChipsLabel}</span>
        {chips.map((chip) => {
          const isActive = filters.q.trim().toLowerCase() === chip.slug.toLowerCase();
          return (
            <button
              key={chip.id}
              type="button"
              className={`chip-btn mono-ltr ${isActive ? 'active' : ''}`}
              onClick={() => {
                onUpdate({ q: isActive ? '' : chip.slug, page: 1 });
              }}
            >
              {lang === 'ar' ? chip.labelAr : chip.labelEn}
            </button>
          );
        })}
      </div>

      <div className="selects-grid">
        <label className="filter-field">
          <span className="filter-label">{t.specLabel}</span>
          <select
            className="filter-select"
            value={filters.spec}
            onChange={(e) => {
              onUpdate({ spec: e.target.value, page: 1 });
            }}
          >
            <option value="">{t.allSpecs}</option>
            {Object.entries(SPEC_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {getLocalizedText(label, lang)}
              </option>
            ))}
          </select>
        </label>

        <label className="filter-field">
          <span className="filter-label">{t.frameworkLabel}</span>
          <select
            className="filter-select"
            value={selectedFrameworkSlug}
            onChange={(e) => {
              onUpdate({ q: e.target.value, page: 1 });
            }}
          >
            <option value="">{t.allFrameworks}</option>
            {frameworkOptions.map((fw) => (
              <option key={fw.id} value={fw.slug}>
                {lang === 'ar' ? fw.labelAr : fw.labelEn}
              </option>
            ))}
          </select>
        </label>

        <label className="filter-field">
          <span className="filter-label">{t.marketLabel}</span>
          <select
            className="filter-select"
            value={filters.market}
            onChange={(e) => {
              onUpdate({ market: e.target.value, page: 1 });
            }}
          >
            {Object.entries(MARKET_LABELS).map(([key, label]) => (
              <option key={key || 'ALL'} value={key}>
                {getLocalizedText(label, lang)}
              </option>
            ))}
          </select>
        </label>

        {filters.market === 'LOCAL' && (
          <label className="filter-field">
            <span className="filter-label">{t.countryLabel}</span>
            <select
              className="filter-select"
              value={filters.country}
              onChange={(e) => {
                onUpdate({ country: e.target.value, page: 1 });
              }}
            >
              <option value="">{t.anyCountry}</option>
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c.code} value={c.code}>
                  {getLocalizedText(c, lang)}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="filter-field">
          <span className="filter-label">{t.expLabel}</span>
          <select
            className="filter-select"
            value={filters.exp}
            onChange={(e) => {
              onUpdate({ exp: e.target.value, page: 1 });
            }}
          >
            {Object.entries(EXPERIENCE_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {getLocalizedText(label, lang)}
              </option>
            ))}
          </select>
        </label>

        <label className="filter-field">
          <span className="filter-label">{t.workLabel}</span>
          <select
            className="filter-select"
            value={filters.work}
            onChange={(e) => {
              onUpdate({ work: e.target.value, page: 1 });
            }}
          >
            {Object.entries(WORK_TYPE_LABELS).map(([key, label]) => (
              <option key={key || 'ALL'} value={key}>
                {getLocalizedText(label, lang)}
              </option>
            ))}
          </select>
        </label>

        <label className="filter-field">
          <span className="filter-label">{t.windowLabel}</span>
          <select
            className="filter-select"
            value={filters.window}
            onChange={(e) => {
              onUpdate({ window: e.target.value as JobFiltersState['window'], page: 1 });
            }}
          >
            <option value="24h">24h</option>
            <option value="3d">3d</option>
            <option value="7d">7d</option>
          </select>
        </label>
      </div>
    </section>
  );
}

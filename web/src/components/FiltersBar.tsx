import { RotateCcw, Search, X } from 'lucide-react';
import {
  COUNTRY_OPTIONS,
  EXPERIENCE_LABELS,
  MARKET_LABELS,
  SPEC_LABELS,
  WINDOW_LABELS,
  WORK_TYPE_LABELS,
  getExperienceLabel,
  getLocalizedText,
  getMarketLabel,
  getSpecLabel,
  getUiCopy,
  getWindowLabel,
  getWorkTypeLabel,
  type UiLang,
} from '../i18n/copy.js';
import {
  resolveFrameworkSelectOptions,
  resolveGroupedFrameworkOptions,
  resolveSelectedFrameworkSlug,
  type QuickStackChip,
} from '../utils/quickStackChips.js';
import { DEFAULT_LOCAL_COUNTRY, type JobFiltersState } from '../utils/urlSync.js';

interface FiltersBarProps {
  filters: JobFiltersState;
  chips: QuickStackChip[];
  lang: UiLang;
  onUpdate: (patch: Partial<JobFiltersState>) => void;
  onReset: () => void;
}

interface ActiveFilterChip {
  key: string;
  label: string;
  onRemove: () => void;
}

export function FiltersBar({ filters, chips, lang, onUpdate, onReset }: FiltersBarProps) {
  const t = getUiCopy(lang);
  const hasSelectedSpec = Boolean(filters.spec);
  const frameworkOptions = resolveFrameworkSelectOptions(filters.spec);
  const groupedFrameworkOptions = hasSelectedSpec ? [] : resolveGroupedFrameworkOptions();
  const selectedFrameworkSlug = resolveSelectedFrameworkSlug(filters.q, frameworkOptions);

  const activeFilterChips: ActiveFilterChip[] = [];

  if (filters.q.trim()) {
    activeFilterChips.push({
      key: 'q',
      label: filters.q.trim(),
      onRemove: () => {
        onUpdate({ q: '', page: 1 });
      },
    });
  }

  if (filters.spec) {
    activeFilterChips.push({
      key: 'spec',
      label: `${t.specLabel}: ${getSpecLabel(filters.spec, lang)}`,
      onRemove: () => {
        onUpdate({ spec: '', page: 1 });
      },
    });
  }

  if (filters.market) {
    activeFilterChips.push({
      key: 'market',
      label: `${t.marketLabel}: ${getMarketLabel(filters.market, lang)}`,
      onRemove: () => {
        onUpdate({ market: '', country: '', page: 1 });
      },
    });
  }

  if (filters.market === 'LOCAL' && filters.country) {
    const countryOption = COUNTRY_OPTIONS.find((c) => c.code === filters.country);
    activeFilterChips.push({
      key: 'country',
      label: `${t.countryLabel}: ${countryOption ? getLocalizedText(countryOption, lang) : filters.country}`,
      onRemove: () => {
        onUpdate({ country: '', page: 1 });
      },
    });
  }

  if (filters.exp && filters.exp !== 'ALL') {
    activeFilterChips.push({
      key: 'exp',
      label: `${t.expLabel}: ${getExperienceLabel(filters.exp, lang)}`,
      onRemove: () => {
        onUpdate({ exp: 'ALL', page: 1 });
      },
    });
  }

  if (filters.work) {
    activeFilterChips.push({
      key: 'work',
      label: `${t.workLabel}: ${getWorkTypeLabel(filters.work, lang)}`,
      onRemove: () => {
        onUpdate({ work: '', page: 1 });
      },
    });
  }

  if (filters.window !== '7d') {
    activeFilterChips.push({
      key: 'window',
      label: `${t.windowLabel}: ${getWindowLabel(filters.window, lang)}`,
      onRemove: () => {
        onUpdate({ window: '7d', page: 1 });
      },
    });
  }

  if (filters.sort !== 'latest') {
    activeFilterChips.push({
      key: 'sort',
      label: `${t.sortLabel}: ${t.sortBestMatch}`,
      onRemove: () => {
        onUpdate({ sort: 'latest', page: 1 });
      },
    });
  }

  return (
    <section className="filters-panel" aria-label="Job search filters">
      <div className="search-row">
        <div className="search-input-wrap">
          <Search size={17} className="search-leading-icon" />
          <input
            type="search"
            dir="auto"
            className="search-input"
            value={filters.q}
            onChange={(e) => {
              onUpdate({ q: e.target.value, page: 1 });
            }}
            placeholder={t.searchPlaceholder}
            aria-label={t.searchPlaceholder}
          />
          {filters.q.trim().length > 0 && (
            <button
              type="button"
              className="search-clear-btn"
              aria-label={t.clearSearch}
              onClick={() => {
                onUpdate({ q: '', page: 1 });
              }}
            >
              <X size={15} />
            </button>
          )}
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
              {chip.labelEn}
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

        <label className="filter-field filter-field-framework">
          <span className="filter-label">{t.frameworkLabel}</span>
          <select
            className="filter-select filter-select-framework"
            dir="ltr"
            value={selectedFrameworkSlug}
            onChange={(e) => {
              onUpdate({ q: e.target.value, page: 1 });
            }}
          >
            <option value="" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
              {t.allFrameworks}
            </option>
            {hasSelectedSpec
              ? frameworkOptions.map((fw) => (
                  <option key={fw.id} value={fw.slug} dir="ltr">
                    {fw.labelEn}
                  </option>
                ))
              : groupedFrameworkOptions.map((group) => (
                  <optgroup key={group.specialization} label={group.label} dir="ltr">
                    {group.options.map((fw) => (
                      <option key={fw.id} value={fw.slug} dir="ltr">
                        {fw.labelEn}
                      </option>
                    ))}
                  </optgroup>
                ))}
          </select>
        </label>

        <label className="filter-field">
          <span className="filter-label">{t.marketLabel}</span>
          <select
            className="filter-select"
            value={filters.market}
            onChange={(e) => {
              const nextMarket = e.target.value;
              onUpdate({
                market: nextMarket,
                country: nextMarket === 'LOCAL' ? filters.country || DEFAULT_LOCAL_COUNTRY : '',
                page: 1,
              });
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
              value={filters.country || DEFAULT_LOCAL_COUNTRY}
              onChange={(e) => {
                onUpdate({ country: e.target.value, page: 1 });
              }}
            >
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
            {Object.entries(WINDOW_LABELS).map(([winKey, label]) => (
              <option key={winKey} value={winKey}>
                {getLocalizedText(label, lang)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div
        className="chips-row"
        style={{ marginTop: '12px', marginBottom: 0 }}
        role="group"
        aria-label={t.sortLabel}
      >
        <span className="filter-label">{t.sortLabel}</span>
        <button
          type="button"
          className={`chip-btn ${filters.sort === 'latest' ? 'active' : ''}`}
          aria-pressed={filters.sort === 'latest'}
          onClick={() => {
            onUpdate({ sort: 'latest', page: 1 });
          }}
        >
          {t.sortLatest}
        </button>
        <button
          type="button"
          className={`chip-btn ${filters.sort === 'best_match' ? 'active' : ''}`}
          aria-pressed={filters.sort === 'best_match'}
          onClick={() => {
            onUpdate({ sort: 'best_match', page: 1 });
          }}
        >
          {t.sortBestMatch}
        </button>
        {filters.sort === 'best_match' && !filters.q.trim() && (
          <span className="filter-label" role="status">
            {t.sortBestMatchNeedsQuery}
          </span>
        )}
      </div>

      <div className="active-filters-bar" role="status" aria-label={t.activeMarketLabel}>
        <span className="filter-label">{t.activeMarketLabel}</span>
        <span className="filter-label" style={{ fontWeight: 600 }}>
          {!filters.market
            ? t.activeMarketDefault
            : filters.market === 'LOCAL'
              ? (() => {
                  const selectedCode = filters.country || DEFAULT_LOCAL_COUNTRY;
                  const match = COUNTRY_OPTIONS.find((c) => c.code === selectedCode);
                  const countryName = match ? getLocalizedText(match, lang) : selectedCode;
                  return `${getMarketLabel('LOCAL', lang)} (${countryName})`;
                })()
              : getMarketLabel(filters.market, lang)}
        </span>
      </div>

      {activeFilterChips.length > 0 && (
        <div className="active-filters-bar" aria-label={t.activeFiltersLabel}>
          <span className="filter-label">{t.activeFiltersLabel}</span>
          {activeFilterChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className="active-filter-chip"
              onClick={chip.onRemove}
            >
              <span dir="auto">{chip.label}</span>
              <X size={13} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

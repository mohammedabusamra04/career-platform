import { useEffect, useState } from 'react';
import { getUiCopy, type UiLang } from '../i18n/copy.js';
import type { PublicStatsData } from '../types/publicApi.js';

export const MOBILE_TICKER_MIN_WIDTH_PX = 480;

export function isMobileTickerHidden(viewportWidth?: number): boolean {
  if (typeof viewportWidth === 'number') {
    return viewportWidth < MOBILE_TICKER_MIN_WIDTH_PX;
  }
  if (typeof window !== 'undefined' && typeof window.innerWidth === 'number') {
    return window.innerWidth < MOBILE_TICKER_MIN_WIDTH_PX;
  }
  return false;
}

interface StatsTickerProps {
  stats: PublicStatsData | null;
  lang: UiLang;
}

export function StatsTicker({ stats, lang }: StatsTickerProps) {
  const [hiddenBelow480, setHiddenBelow480] = useState<boolean>(() => isMobileTickerHidden());

  useEffect(() => {
    const updateVisibility = () => {
      setHiddenBelow480(isMobileTickerHidden());
    };
    updateVisibility();
    window.addEventListener('resize', updateVisibility);
    return () => {
      window.removeEventListener('resize', updateVisibility);
    };
  }, []);

  if (hiddenBelow480) {
    return null;
  }

  if (!stats) {
    return <div className="stats-ticker-wrap stats-ticker-placeholder" aria-hidden="true" />;
  }

  const t = getUiCopy(lang);
  const topStackNames = stats.trendingStacks
    .slice(0, 4)
    .map((s) => s.labelEn)
    .join(' · ');

  const renderGroup = (key: string, hidden: boolean) => (
    <div key={key} className="stats-ticker-group" aria-hidden={hidden}>
      <span className="ticker-pill">
        <span className="ticker-dot" />
        <strong className="mono-ltr">{stats.totalActive}</strong>
        <span>{t.tickerActive}</span>
      </span>
      <span className="ticker-pill">
        <span className="ticker-dot" />
        <strong className="mono-ltr">+{stats.added24h}</strong>
        <span>{t.ticker24h}</span>
      </span>
      <span className="ticker-pill">
        <span className="ticker-dot" />
        <span>{t.tickerRemote}:</span>
        <strong className="mono-ltr">{stats.byWorkMode.remote}</strong>
        <span>·</span>
        <span>{t.tickerHybrid}:</span>
        <strong className="mono-ltr">{stats.byWorkMode.hybrid}</strong>
        <span>·</span>
        <span>{t.tickerOnsite}:</span>
        <strong className="mono-ltr">{stats.byWorkMode.onsite}</strong>
      </span>
      {topStackNames && (
        <span className="ticker-pill">
          <span className="ticker-dot" />
          <span>{t.tickerTrending}</span>
          <strong className="mono-ltr ticker-highlight">{topStackNames}</strong>
        </span>
      )}
    </div>
  );

  return (
    <div className="stats-ticker-wrap" role="region" aria-label="Live market statistics">
      <div className="stats-ticker-track">
        {renderGroup('primary', false)}
        {renderGroup('clone', true)}
      </div>
    </div>
  );
}

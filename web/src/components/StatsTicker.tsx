import { getUiCopy, type UiLang } from '../i18n/copy.js';
import type { PublicStatsData } from '../types/publicApi.js';

interface StatsTickerProps {
  stats: PublicStatsData | null;
  lang: UiLang;
}

export function StatsTicker({ stats, lang }: StatsTickerProps) {
  if (!stats) {
    return null;
  }

  const t = getUiCopy(lang);
  const topStackNames = stats.trendingStacks
    .slice(0, 4)
    .map((s) => (lang === 'ar' ? s.labelAr : s.labelEn))
    .join(' · ');

  const renderGroup = (key: string, hidden: boolean) => (
    <div key={key} className="stats-ticker-group" aria-hidden={hidden}>
      <span className="ticker-pill">
        <span className="ticker-dot" />
        <strong className="mono-ltr">{stats.totalActive}</strong>
        <span>{t.tickerActive}</span>
      </span>
      <span className="ticker-sep" aria-hidden="true">
        |
      </span>
      <span className="ticker-pill">
        <strong className="mono-ltr">+{stats.added24h}</strong>
        <span>{t.ticker24h}</span>
      </span>
      <span className="ticker-sep" aria-hidden="true">
        |
      </span>
      <span className="ticker-pill">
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
        <>
          <span className="ticker-sep" aria-hidden="true">
            |
          </span>
          <span className="ticker-pill">
            <span>{t.tickerTrending}</span>
            <strong className="mono-ltr">{topStackNames}</strong>
          </span>
        </>
      )}
      <span className="ticker-sep" aria-hidden="true">
        |
      </span>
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

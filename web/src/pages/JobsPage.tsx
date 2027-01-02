import { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { getUiCopy, type UiLang } from '../i18n/copy.js';
import type { PublicJobItem, PublicJobsData, PublicStatsData } from '../types/publicApi.js';
import { resolveResultsScrollTargetY } from '../utils/jobDisplay.js';
import { resolveQuickStackChips } from '../utils/quickStackChips.js';
import {
  DEFAULT_FILTERS,
  readFiltersFromUrl,
  writeFiltersToUrl,
  type JobFiltersState,
} from '../utils/urlSync.js';
import { FiltersBar } from '../components/FiltersBar.js';
import { JobCard } from '../components/JobCard.js';
import { SkeletonCard } from '../components/SkeletonCard.js';
import { JobPreviewModal } from '../components/JobPreviewModal.js';
import { PaginationBar } from '../components/PaginationBar.js';

interface JobsPageProps {
  lang: UiLang;
  stats: PublicStatsData | null;
  onNavigateJob?: (jobPath: string, job: PublicJobItem) => void;
}

export function JobsPage({ lang, stats, onNavigateJob }: JobsPageProps) {
  const t = getUiCopy(lang);
  const resultsHeaderRef = useRef<HTMLDivElement | null>(null);
  const [filters, setFilters] = useState<JobFiltersState>(() =>
    readFiltersFromUrl(window.location.search),
  );
  const [data, setData] = useState<PublicJobsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedJob, setSelectedJob] = useState<PublicJobItem | null>(null);
  const [visitedIds, setVisitedIds] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem('deployme_visited_jobs');
      const arr = raw ? (JSON.parse(raw) as string[]) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  });

  const handlePreviewJob = (job: PublicJobItem) => {
    setSelectedJob(job);
    setVisitedIds((prev) => {
      if (prev.has(job.id)) return prev;
      const next = new Set(prev);
      next.add(job.id);
      try {
        window.localStorage.setItem(
          'deployme_visited_jobs',
          JSON.stringify(Array.from(next).slice(-200)),
        );
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const hasActiveFilter = Boolean(
    filters.q.trim() ||
    filters.spec ||
    filters.market ||
    filters.country ||
    filters.work ||
    (filters.exp && filters.exp !== 'ALL') ||
    filters.window !== '7d',
  );

  const chips = useMemo(
    () =>
      resolveQuickStackChips({
        trendingStacks: stats?.trendingStacks ?? [],
        specialization: filters.spec,
        query: filters.q,
      }),
    [stats?.trendingStacks, filters.spec, filters.q],
  );

  useEffect(() => {
    writeFiltersToUrl(filters);
    const controller = new AbortController();
    const fetchJobs = async (): Promise<void> => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          window: filters.window,
          experience: filters.exp,
          sort: filters.sort,
          page: String(filters.page),
          pageSize: '12',
        });
        if (filters.q.trim()) params.set('q', filters.q.trim());
        if (filters.spec) params.set('specialization', filters.spec);
        if (filters.market) params.set('marketScope', filters.market);
        if (filters.market === 'LOCAL' && filters.country) params.set('country', filters.country);
        if (filters.work) params.set('workType', filters.work);

        const res = await fetch(`/api/public/jobs?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Failed fetching jobs');
        const json = (await res.json()) as { data?: PublicJobsData };
        setData(json.data ?? null);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setData({
            jobs: [],
            total: 0,
            page: 1,
            pageSize: 12,
            totalPages: 0,
            window: filters.window,
            canonicalQuery: '',
          });
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    const timer = window.setTimeout(() => {
      void fetchJobs();
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [filters]);

  const updateFilters = (patch: Partial<JobFiltersState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  };

  return (
    <main className="container">
      <style>{`@media (max-width: 640px) {
        .hero-banner { max-height: 220px; padding: 12px 14px; margin-bottom: 12px; overflow: hidden; }
        .hero-top { gap: 8px; }
        .hero-title { font-size: 1.35rem; line-height: 1.25; margin-bottom: 4px; }
        .hero-subtitle { font-size: 0.84rem; line-height: 1.4; }
        .evening-pill { padding: 6px 10px; font-size: 0.78rem; }
      }`}</style>
      <section className="hero-banner">
        <div className="hero-top">
          <div className="hero-copy">
            <h1 className="hero-title">
              {t.headlineLead} <span className="accent">{t.headlineAccent}</span>
            </h1>
            <p className="hero-subtitle">{t.subtitle}</p>
          </div>
          <a
            href="https://t.me/DeployMeRadarBot?start=web"
            target="_blank"
            rel="noopener noreferrer"
            className="evening-pill"
          >
            <Sparkles size={16} color="var(--brand-green)" />
            <span>{t.eveningBadge}</span>
          </a>
        </div>
      </section>

      <FiltersBar
        filters={filters}
        chips={chips}
        lang={lang}
        onUpdate={updateFilters}
        onReset={() => {
          setFilters(DEFAULT_FILTERS);
        }}
      />

      <div ref={resultsHeaderRef} className={`jobs-meta-bar ${loading ? 'is-loading' : ''}`}>
        {loading ? (
          <span className="meta-loading-text">{t.loadingResults}</span>
        ) : (
          <>
            <span>{t.resultsCount(data?.total ?? 0)}</span>
            {data && data.totalPages > 1 && (
              <span className="page-counter-badge">
                {t.pageCounter(data.page, data.totalPages)}
              </span>
            )}
          </>
        )}
      </div>

      <div
        className={`status-legend ${loading || !data || data.jobs.length === 0 ? 'is-hidden' : ''}`}
        aria-hidden="true"
      >
        <span className="legend-item">
          <span className="legend-bar fresh" />
          <span>{lang === 'ar' ? 'آخر 24 ساعة' : 'Last 24h'}</span>
        </span>
        <span className="legend-item">
          <span className="legend-bar match" />
          <span>{lang === 'ar' ? 'مطابق للفلتر' : 'Matches filter'}</span>
        </span>
        <span className="legend-item">
          <span className="legend-bar visited" />
          <span>{lang === 'ar' ? 'تمت زيارتها' : 'Visited'}</span>
        </span>
      </div>

      {loading ? (
        <div className="jobs-grid">
          {Array.from({ length: 12 }).map((_, idx) => (
            <SkeletonCard key={idx} />
          ))}
        </div>
      ) : data && data.jobs.length > 0 ? (
        <div className="jobs-grid">
          {data.jobs.map((job) => {
            const publishedMs = Date.parse(job.publishedAt);
            const isFresh =
              Number.isFinite(publishedMs) && Date.now() - publishedMs <= 24 * 60 * 60 * 1000;
            return (
              <JobCard
                key={job.id}
                job={job}
                lang={lang}
                onPreview={handlePreviewJob}
                onNavigateJob={onNavigateJob}
                isFresh={isFresh}
                hasActiveFilter={hasActiveFilter}
                isVisited={visitedIds.has(job.id)}
              />
            );
          })}
        </div>
      ) : (
        <div className="about-card empty-state-card">
          <h3 className="empty-state-title">{t.emptyTitle}</h3>
          <p className="empty-state-hint">{t.emptyHint}</p>
        </div>
      )}

      {!loading && data && data.totalPages > 1 && (
        <PaginationBar
          currentPage={filters.page}
          totalPages={data.totalPages}
          lang={lang}
          onPageChange={(nextPage) => {
            updateFilters({ page: nextPage });
            const headerEl = resultsHeaderRef.current;
            if (headerEl) {
              const rect = headerEl.getBoundingClientRect();
              const siteHeaderHeight =
                document.querySelector('.site-header')?.getBoundingClientRect().height ?? 64;
              const targetY = resolveResultsScrollTargetY(
                rect.top,
                rect.bottom,
                window.scrollY,
                window.innerHeight,
                siteHeaderHeight + 12,
              );
              if (targetY !== null) {
                window.scrollTo({ top: targetY, behavior: 'auto' });
              }
            }
          }}
        />
      )}

      <JobPreviewModal
        key={selectedJob?.id ?? 'none'}
        job={selectedJob}
        lang={lang}
        onClose={() => {
          setSelectedJob(null);
        }}
      />
    </main>
  );
}

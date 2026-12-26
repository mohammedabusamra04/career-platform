import { useEffect, useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { getUiCopy, type UiLang } from '../i18n/copy.js';
import type { PublicJobItem, PublicJobsData, PublicStatsData } from '../types/publicApi.js';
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

interface JobsPageProps {
  lang: UiLang;
  stats: PublicStatsData | null;
}

export function JobsPage({ lang, stats }: JobsPageProps) {
  const t = getUiCopy(lang);
  const [filters, setFilters] = useState<JobFiltersState>(() =>
    readFiltersFromUrl(window.location.search),
  );
  const [data, setData] = useState<PublicJobsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedJob, setSelectedJob] = useState<PublicJobItem | null>(null);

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
        setLoading(false);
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
      <section className="hero-banner">
        <div className="hero-top">
          <div>
            <h1 className="hero-title">{t.headline}</h1>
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

      <div className="jobs-meta-bar">
        <span>{t.resultsCount(data?.total ?? 0)}</span>
        {data && data.totalPages > 1 && (
          <span className="mono-ltr">
            {data.page} / {data.totalPages}
          </span>
        )}
      </div>

      {loading ? (
        <div className="jobs-grid">
          {Array.from({ length: 6 }).map((_, idx) => (
            <SkeletonCard key={idx} />
          ))}
        </div>
      ) : data && data.jobs.length > 0 ? (
        <div className="jobs-grid">
          {data.jobs.map((job) => (
            <JobCard key={job.id} job={job} lang={lang} onPreview={setSelectedJob} />
          ))}
        </div>
      ) : (
        <div className="about-card" style={{ textAlign: 'center', marginTop: 12 }}>
          <h3 style={{ marginTop: 0 }}>{t.emptyTitle}</h3>
          <p style={{ color: 'var(--text-secondary)', marginBottom: 0 }}>{t.emptyHint}</p>
        </div>
      )}

      {data && data.totalPages > 1 && (
        <div className="pagination-bar">
          <button
            type="button"
            className="icon-btn"
            disabled={filters.page <= 1}
            onClick={() => {
              updateFilters({ page: Math.max(1, filters.page - 1) });
            }}
          >
            {t.prevPage}
          </button>
          <span className="mono-ltr">
            {data.page} / {data.totalPages}
          </span>
          <button
            type="button"
            className="icon-btn"
            disabled={filters.page >= data.totalPages}
            onClick={() => {
              updateFilters({ page: Math.min(data.totalPages, filters.page + 1) });
            }}
          >
            {t.nextPage}
          </button>
        </div>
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

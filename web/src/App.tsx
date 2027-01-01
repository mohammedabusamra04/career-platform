import { useEffect, useState } from 'react';
import type { UiLang } from './i18n/copy.js';
import type { PublicJobItem, PublicStatsData } from './types/publicApi.js';
import { Header } from './components/Header.js';
import { StatsTicker } from './components/StatsTicker.js';
import { JobsPage } from './pages/JobsPage.js';
import { AboutPage } from './pages/AboutPage.js';
import { JobDetailPage } from './pages/JobDetailPage.js';

interface InitialHydrationState {
  job?: PublicJobItem;
  notFound?: boolean;
}

function readInitialHydration(): InitialHydrationState {
  if (typeof document === 'undefined') {
    return {};
  }
  try {
    const el = document.getElementById('deployme-initial-job');
    if (!el?.textContent) {
      return {};
    }
    return JSON.parse(el.textContent) as InitialHydrationState;
  } catch {
    return {};
  }
}

function resolveRoutePath(pathname: string): string {
  if (pathname === '/about') {
    return '/about';
  }
  if (/^\/jobs\/[^/]+$/.test(pathname)) {
    return pathname;
  }
  return '/';
}

function getInitialLang(): UiLang {
  const saved = window.localStorage.getItem('deployme_lang');
  return saved === 'en' ? 'en' : 'ar';
}

function getInitialTheme(): 'light' | 'dark' {
  const saved = window.localStorage.getItem('deployme_theme');
  if (saved === 'light' || saved === 'dark') {
    return saved;
  }
  return 'dark';
}

export function App() {
  const [initialHydration] = useState<InitialHydrationState>(() => readInitialHydration());
  const [path, setPath] = useState<string>(() => resolveRoutePath(window.location.pathname));
  const [selectedJobCache, setSelectedJobCache] = useState<PublicJobItem | null>(
    () => initialHydration.job ?? null,
  );
  const [lang, setLang] = useState<UiLang>(getInitialLang);
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [stats, setStats] = useState<PublicStatsData | null>(null);

  useEffect(() => {
    const onPopState = () => {
      setPath(resolveRoutePath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem('deployme_lang', lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    window.localStorage.setItem('deployme_theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const canonicalEl = document.querySelector('link[rel="canonical"]');
    if (canonicalEl) {
      canonicalEl.setAttribute('href', `${window.location.origin}${path}`);
    }
    if (path === '/') {
      document.title = 'DeployMe — كل فرص التقنية، بمكان واحد';
    } else if (path === '/about') {
      document.title = 'عن DeployMe — كل فرص التقنية، بمكان واحد';
    }
  }, [path]);

  useEffect(() => {
    fetch('/api/public/stats')
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { data?: PublicStatsData } | null) => {
        if (json?.data) {
          setStats(json.data);
        }
      })
      .catch(() => {});
  }, []);

  const navigate = (nextPath: string) => {
    if (nextPath !== path) {
      window.history.pushState(null, '', nextPath);
      setPath(nextPath);
      window.scrollTo({ top: 0 });
    }
  };

  const handleNavigateJob = (jobPath: string, job: PublicJobItem) => {
    setSelectedJobCache(job);
    navigate(jobPath);
  };

  const jobSlugIdMatch = /^\/jobs\/([^/]+)$/.exec(path);

  return (
    <div className="app-shell">
      <div className="bg-tiles" aria-hidden="true" />
      <div className="bg-aura" aria-hidden="true" />
      <div className="bg-grain" aria-hidden="true" />
      <Header
        currentPath={path}
        onNavigate={navigate}
        lang={lang}
        onToggleLang={() => {
          setLang((prev) => (prev === 'ar' ? 'en' : 'ar'));
        }}
        theme={theme}
        onToggleTheme={() => {
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
        }}
      />

      {path === '/' && <StatsTicker stats={stats} lang={lang} />}

      {path === '/about' ? (
        <AboutPage lang={lang} />
      ) : jobSlugIdMatch ? (
        <JobDetailPage
          slugId={decodeURIComponent(jobSlugIdMatch[1])}
          lang={lang}
          initialJob={selectedJobCache}
          initialNotFound={Boolean(initialHydration.notFound && !selectedJobCache)}
          onNavigateHome={() => {
            navigate('/');
          }}
        />
      ) : (
        <JobsPage lang={lang} stats={stats} onNavigateJob={handleNavigateJob} />
      )}

      <footer className="site-footer">
        <div className="container">
          <span className="brand-wordmark" dir="ltr">
            <span className="brand-deploy">Deploy</span>
            <span className="brand-me">Me</span>
          </span>{' '}
          {lang === 'ar' ? '— رادار الفرص التقنية كل مساء' : '— Your calm evening tech job radar'}
        </div>
      </footer>
    </div>
  );
}

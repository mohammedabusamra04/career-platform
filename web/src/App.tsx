import { useEffect, useState } from 'react';
import type { UiLang } from './i18n/copy.js';
import type { PublicStatsData } from './types/publicApi.js';
import { Header } from './components/Header.js';
import { StatsTicker } from './components/StatsTicker.js';
import { JobsPage } from './pages/JobsPage.js';
import { AboutPage } from './pages/AboutPage.js';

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
  const [path, setPath] = useState<'/' | '/about'>(() =>
    window.location.pathname === '/about' ? '/about' : '/',
  );
  const [lang, setLang] = useState<UiLang>(getInitialLang);
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [stats, setStats] = useState<PublicStatsData | null>(null);

  useEffect(() => {
    const onPopState = () => {
      setPath(window.location.pathname === '/about' ? '/about' : '/');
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
    fetch('/api/public/stats')
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { data?: PublicStatsData } | null) => {
        if (json?.data) {
          setStats(json.data);
        }
      })
      .catch(() => {});
  }, []);

  const navigate = (nextPath: '/' | '/about') => {
    if (nextPath !== path) {
      window.history.pushState(null, '', nextPath);
      setPath(nextPath);
    }
  };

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

      {path !== '/about' && <StatsTicker stats={stats} lang={lang} />}

      {path === '/about' ? <AboutPage lang={lang} /> : <JobsPage lang={lang} stats={stats} />}

      <footer className="site-footer">
        <div className="container">
          <span className="brand-wordmark" dir="ltr">
            <span className="brand-deploy">Deploy</span>
            <span className="brand-me">Me</span>
          </span>{' '}
          {lang === 'ar'
            ? '— رادار الفرص التقنية كل مساء'
            : '— Your calm evening tech job radar'}
        </div>
      </footer>
    </div>
  );
}

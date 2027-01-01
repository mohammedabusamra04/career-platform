import { Moon, Sun, Send } from 'lucide-react';
import { getUiCopy, type UiLang } from '../i18n/copy.js';

interface HeaderProps {
  currentPath: string;
  onNavigate: (path: '/' | '/about') => void;
  lang: UiLang;
  onToggleLang: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

function DeployMeMark() {
  return (
    <svg
      width="34"
      height="34"
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="brand-logo-svg"
    >
      <circle cx="32" cy="32" r="28" stroke="#30B0F5" strokeWidth="3.2" />
      <rect x="17" y="21" width="26" height="22" rx="4" stroke="#30B0F5" strokeWidth="2.6" />
      <circle cx="21.5" cy="25" r="1.4" fill="#30B0F5" />
      <circle cx="25.5" cy="25" r="1.4" fill="#30B0F5" />
      <path d="M17 28.5H36" stroke="#30B0F5" strokeWidth="2.2" strokeLinecap="round" />
      <path
        d="M21 34L25 37.5L21 41"
        stroke="#22C55E"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M27 41H32" stroke="#22C55E" strokeWidth="2.8" strokeLinecap="round" />
      <path
        d="M30 37L43 24M43 24H35.5M43 24V31.5"
        stroke="#22C55E"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M47 14L48.5 18.5L53 20L48.5 21.5L47 26L45.5 21.5L41 20L45.5 18.5L47 14Z"
        fill="#22C55E"
      />
    </svg>
  );
}

export function Header({
  currentPath,
  onNavigate,
  lang,
  onToggleLang,
  theme,
  onToggleTheme,
}: HeaderProps) {
  const t = getUiCopy(lang);

  return (
    <header className="site-header">
      <div className="container header-inner">
        <a
          href="/"
          className="brand-link"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
        >
          <DeployMeMark />
          <span className="brand-wordmark" dir="ltr">
            <span className="brand-deploy">Deploy</span>
            <span className="brand-me">Me</span>
          </span>
        </a>

        <nav className="header-nav" aria-label="Main navigation">
          <a
            href="/"
            className={`nav-link ${currentPath === '/' ? 'active' : ''}`}
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
          >
            {t.navJobs}
          </a>
          <a
            href="/about"
            className={`nav-link ${currentPath === '/about' ? 'active' : ''}`}
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/about');
            }}
          >
            {lang === 'ar' ? (
              <>
                عن{' '}
                <span className="brand-wordmark" dir="ltr">
                  <span className="brand-deploy">Deploy</span>
                  <span className="brand-me">Me</span>
                </span>
              </>
            ) : (
              t.navAbout
            )}
          </a>
        </nav>

        <div className="header-actions">
          <button
            type="button"
            className="pill-icon-btn"
            onClick={onToggleLang}
            aria-label={lang === 'ar' ? 'EN — Switch to English' : 'عربي — التبديل إلى العربية'}
          >
            <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
          </button>

          <button
            type="button"
            className="circle-icon-btn"
            onClick={onToggleTheme}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? (
              <Sun size={16} aria-hidden="true" />
            ) : (
              <Moon size={16} aria-hidden="true" />
            )}
          </button>

          <a
            href="https://t.me/DeployMeRadarBot?start=web"
            target="_blank"
            rel="noopener noreferrer"
            className="bot-cta-btn"
          >
            <Send size={14} aria-hidden="true" />
            <span>{t.botCta}</span>
          </a>
        </div>
      </div>
    </header>
  );
}

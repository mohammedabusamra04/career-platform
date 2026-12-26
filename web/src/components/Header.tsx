import { Moon, Sun, Languages, Send } from 'lucide-react';
import { getUiCopy, type UiLang } from '../i18n/copy.js';

interface HeaderProps {
  currentPath: string;
  onNavigate: (path: '/' | '/about') => void;
  lang: UiLang;
  onToggleLang: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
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
          <span className="brand-badge">
            <img src="/deployme-logo.jpg" alt="DeployMe" className="brand-logo-img" />
          </span>
          <span>{t.brand}</span>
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
            {t.navAbout}
          </a>

          <button
            type="button"
            className="icon-btn"
            onClick={onToggleLang}
            aria-label="Toggle language"
          >
            <Languages size={15} />
            <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          <a
            href="https://t.me/DeployMeRadarBot?start=web"
            target="_blank"
            rel="noopener noreferrer"
            className="bot-cta-btn"
          >
            <Send size={14} />
            <span>{t.botCta}</span>
          </a>
        </nav>
      </div>
    </header>
  );
}

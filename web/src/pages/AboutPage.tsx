import {
  Clock,
  Code2,
  ExternalLink,
  Mail,
  MessageCircle,
  Send,
  ShieldCheck,
  Target,
} from 'lucide-react';
import { getUiCopy, type UiLang } from '../i18n/copy.js';

interface AboutPageProps {
  lang: UiLang;
}

function renderHighlightIcon(index: number) {
  if (index === 0) {
    return <Target size={16} className="about-highlight-icon" aria-hidden="true" />;
  }
  if (index === 1) {
    return <ShieldCheck size={16} className="about-highlight-icon" aria-hidden="true" />;
  }
  return <Clock size={16} className="about-highlight-icon" aria-hidden="true" />;
}

export function AboutPage({ lang }: AboutPageProps) {
  const t = getUiCopy(lang);

  return (
    <main className="container">
      <section className="about-card">
        <h1 className="about-title">
          {t.aboutTitle}{' '}
          <span className="brand-wordmark" dir="ltr">
            <span className="brand-deploy">Deploy</span>
            <span className="brand-me">Me</span>
          </span>
        </h1>

        <p className="about-summary">
          {t.aboutSummary.split('DeployMe').map((part, idx, arr) => (
            <span key={idx}>
              {part}
              {idx < arr.length - 1 && (
                <strong className="brand-wordmark" dir="ltr">
                  <span className="brand-deploy">Deploy</span>
                  <span className="brand-me">Me</span>
                </strong>
              )}
            </span>
          ))}
        </p> 

        <div className="about-highlights">
          {t.aboutHighlights.map((item, idx) => (
            <div key={item.title} className="about-highlight-row">
              {renderHighlightIcon(idx)}
              <p className="about-highlight-text">
                <strong>{item.title}</strong> {item.text}
              </p>
            </div>
          ))}
        </div>

        <h2 className="about-section-title">{t.contactTitle}</h2>
        <p className="about-section-subtitle">{t.contactSubtitle}</p>

        <div className="about-links">
          <a
            href="https://github.com/mohammedabusamra04"
            target="_blank"
            rel="noopener noreferrer"
            className="about-link-card"
          >
            <span className="about-link-platform">
              <Code2 size={18} color="var(--brand-sky)" />
              <span className="mono-ltr">{t.contactGithub}</span>
            </span>
            <span className="about-link-handle">
              <span className="mono-ltr">github.com/mohammedabusamra04</span>
              <ExternalLink size={14} />
            </span>
          </a>

          <a
            href="https://t.me/m0hamd04"
            target="_blank"
            rel="noopener noreferrer"
            className="about-link-card"
          >
            <span className="about-link-platform">
              <Send size={18} color="var(--brand-green)" />
              <span className="mono-ltr">{t.contactTelegram}</span>
            </span>
            <span className="about-link-handle">
              <span className="mono-ltr">@m0hamd04</span>
              <ExternalLink size={14} />
            </span>
          </a>

          <a
            href="https://wa.me/972567553453"
            target="_blank"
            rel="noopener noreferrer"
            className="about-link-card"
          >
            <span className="about-link-platform">
              <MessageCircle size={18} color="var(--brand-green)" />
              <span className="mono-ltr">{t.contactWhatsapp}</span>
            </span>
            <span className="about-link-handle">
              <span className="mono-ltr">+972567553453</span>
              <ExternalLink size={14} />
            </span>
          </a>

          <a href="mailto:mohammedabosamra22@gmail.com" className="about-link-card">
            <span className="about-link-platform">
              <Mail size={18} color="var(--brand-sky)" />
              <span className="mono-ltr">{t.contactEmail}</span>
            </span>
            <span className="about-link-handle">
              <span className="mono-ltr">mohammedabosamra22@gmail.com</span>
            </span>
          </a>
        </div>
      </section>
    </main>
  );
}

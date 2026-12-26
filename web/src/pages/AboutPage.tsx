import { Code2, ExternalLink, Mail, MessageCircle, Send } from 'lucide-react';
import { getUiCopy, type UiLang } from '../i18n/copy.js';

interface AboutPageProps {
  lang: UiLang;
}

export function AboutPage({ lang }: AboutPageProps) {
  const t = getUiCopy(lang);

  return (
    <main className="container">
      <section className="about-card">
        <h1 style={{ marginTop: 0, marginBottom: 16 }}>{t.aboutTitle}</h1>

        <h2
          style={{ fontSize: '1.08rem', marginTop: 0, marginBottom: 6, color: 'var(--brand-sky)' }}
        >
          {t.aboutIntroTitle}
        </h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '1rem', marginTop: 0 }}>
          {t.aboutStory1}
        </p>

        <h2
          style={{
            fontSize: '1.08rem',
            marginTop: 22,
            marginBottom: 6,
            color: 'var(--brand-green)',
          }}
        >
          {t.aboutSolutionTitle}
        </h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '1rem', marginTop: 0 }}>
          {t.aboutStory2}
        </p>

        <h2
          style={{ fontSize: '1.08rem', marginTop: 0, marginBottom: 6, color: 'var(--brand-sky)' }}
        >
          {t.aboutIntroTitle}
        </h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '1rem', marginTop: 0 }}>
          {t.aboutStory1}
        </p>

        <h2
          style={{
            fontSize: '1.08rem',
            marginTop: 22,
            marginBottom: 6,
            color: 'var(--brand-green)',
          }}
        >
          {t.aboutSolutionTitle}
        </h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '1rem', marginTop: 0 }}>
          {t.aboutStory2}
        </p>

        <h2 style={{ fontSize: '1.15rem', marginTop: 28, marginBottom: 6 }}>{t.contactTitle}</h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.94rem', marginTop: 0 }}>
          {t.contactSubtitle}
        </p>

        <div className="about-links">
          <a
            href="https://github.com/mohammedabusamra04"
            target="_blank"
            rel="noopener noreferrer"
            className="about-link-card"
          >
            <span className="about-link-platform">
              <Code2 size={18} color="var(--brand-sky)" />
              <span>{t.contactGithub}</span>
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
              <span>{t.contactTelegram}</span>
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
              <span>{t.contactWhatsapp}</span>
            </span>
            <span className="about-link-handle">
              <span className="mono-ltr">+972567553453</span>
              <ExternalLink size={14} />
            </span>
          </a>

          <a href="mailto:mohammedabosamra22@gmail.com" className="about-link-card">
            <span className="about-link-platform">
              <Mail size={18} color="var(--brand-sky)" />
              <span>{t.contactEmail}</span>
            </span>
            <span className="about-link-handle">
              <span className="mono-ltr">mohammedabosamra22@gmail.com</span>
              <ExternalLink size={14} />
            </span>
          </a>
        </div>
      </section>
    </main>
  );
}

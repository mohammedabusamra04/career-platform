import { Code2, Mail, Send } from 'lucide-react';
import { getUiCopy, type UiLang } from '../i18n/copy.js';

interface AboutPageProps {
  lang: UiLang;
}

export function AboutPage({ lang }: AboutPageProps) {
  const t = getUiCopy(lang);

  return (
    <main className="container">
      <section className="about-card">
        <h1 style={{ marginTop: 0 }}>{t.aboutTitle}</h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '1rem' }}>{t.aboutStory1}</p>
        <p style={{ color: 'var(--text-secondary)', fontSize: '1rem' }}>{t.aboutStory2}</p>

        <h2 style={{ fontSize: '1.1rem', marginTop: 26 }}>{t.contactTitle}</h2>
        <div className="about-links">
          <a
            href="https://github.com/mohammedabusamra04"
            target="_blank"
            rel="noopener noreferrer"
            className="about-link-card"
          >
            <Code2 size={18} color="var(--brand-sky)" />
            <span className="mono-ltr">github.com/mohammedabusamra04</span>
          </a>

          <a
            href="https://t.me/mohammedabusamra22"
            target="_blank"
            rel="noopener noreferrer"
            className="about-link-card"
          >
            <Send size={18} color="var(--brand-green)" />
            <span className="mono-ltr">@m0hamd04</span>
          </a>

          <a href="mailto:mohammedabosamra22@gmail.com" className="about-link-card">
            <Mail size={18} color="var(--brand-sky)" />
            <span className="mono-ltr">mohammedabosamra22@gmail.com</span>
          </a>
        </div>
      </section>
    </main>
  );
}

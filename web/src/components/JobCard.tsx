import { Building2, ExternalLink, MapPin } from 'lucide-react';
import { getSpecLabel, getUiCopy, getWorkTypeLabel, type UiLang } from '../i18n/copy.js';
import type { PublicJobItem } from '../types/publicApi.js';

interface JobCardProps {
  job: PublicJobItem;
  lang: UiLang;
  onPreview: (job: PublicJobItem) => void;
}

export function formatRelativeDate(iso: string, lang: UiLang): string {
  const diffHours = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 3_600_000));
  if (diffHours < 24) {
    return lang === 'ar' ? `منذ ${diffHours} س` : `${diffHours}h ago`;
  }
  const days = Math.floor(diffHours / 24);
  return lang === 'ar' ? `منذ ${days} ي` : `${days}d ago`;
}

export function JobCard({ job, lang, onPreview }: JobCardProps) {
  const t = getUiCopy(lang);
  const specLabel = getSpecLabel(job.primarySpecialization, lang);
  const workLabel = getWorkTypeLabel(job.workType, lang);

  return (
    <article className="job-card">
      <button
        type="button"
        className="job-title-btn"
        dir="auto"
        onClick={() => {
          onPreview(job);
        }}
      >
        {job.title}
      </button>

      <div className="job-company-row">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Building2 size={14} />
          <span dir="auto">{job.company}</span>
        </span>
        {(job.location || job.country) && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <MapPin size={14} />
            <span dir="auto">{job.location || job.country}</span>
          </span>
        )}
      </div>

      <div className="badges-row">
        <span className="badge badge-spec">{specLabel}</span>
        {job.workType && job.workType !== 'UNKNOWN' && (
          <span className="badge badge-green">{workLabel}</span>
        )}
        <span className="badge">{formatRelativeDate(job.publishedAt, lang)}</span>
      </div>

      {job.skills.length > 0 && (
        <div className="stack-tags">
          {job.skills.slice(0, 5).map((skill) => (
            <span key={skill} className="stack-tag">
              {skill}
            </span>
          ))}
        </div>
      )}

      <div className="card-footer">
        <button
          type="button"
          className="preview-btn"
          onClick={() => {
            onPreview(job);
          }}
        >
          {t.preview}
        </button>
        <a href={job.applyPath} target="_blank" rel="noopener noreferrer" className="apply-btn">
          <span>{t.apply}</span>
          <ExternalLink size={13} />
        </a>
      </div>
    </article>
  );
}

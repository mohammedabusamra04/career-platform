import { Building2, ExternalLink, MapPin } from 'lucide-react';
import { getSpecLabel, getUiCopy, getWorkTypeLabel, type UiLang } from '../i18n/copy.js';
import type { PublicJobItem } from '../types/publicApi.js';
import { cleanJobSkills, formatRelativeDate } from '../utils/jobDisplay.js';

export { formatRelativeDate };

interface JobCardProps {
  job: PublicJobItem;
  lang: UiLang;
  onPreview: (job: PublicJobItem) => void;
  isFresh?: boolean;
  hasActiveFilter?: boolean;
  isVisited?: boolean;
}

export function JobCard({
  job,
  lang,
  onPreview,
  isFresh = false,
  hasActiveFilter = false,
  isVisited = false,
}: JobCardProps) {
  const t = getUiCopy(lang);
  const specLabel = getSpecLabel(job.primarySpecialization, lang);
  const workLabel = getWorkTypeLabel(job.workType, lang);
  const visibleSkills = cleanJobSkills(job.skills, job.title).slice(0, 5);

  const stateClass = isVisited
    ? 'state-visited'
    : hasActiveFilter
      ? 'state-match'
      : isFresh
        ? 'state-fresh'
        : '';

  return (
    <article className={`job-card ${stateClass}`.trim()}>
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

      <div className="meta-line">
        <span className="job-meta-item">
          <Building2 size={14} />
          <span dir="auto">{job.company}</span>
        </span>
        <span className="meta-sep" aria-hidden="true">
          ·
        </span>
        <span className="mono-ltr">{specLabel}</span>
        {job.workType && job.workType !== 'UNKNOWN' && (
          <>
            <span className="meta-sep" aria-hidden="true">
              ·
            </span>
            <span>{workLabel}</span>
          </>
        )}
      </div>

      <div className="meta-line meta-line-sub">
        {(job.location || job.country) && (
          <>
            <span className="job-meta-item">
              <MapPin size={14} />
              <span dir="auto">{job.location || job.country}</span>
            </span>
            <span className="meta-sep" aria-hidden="true">
              ·
            </span>
          </>
        )}
        <span className="meta-time">
          {isFresh && !isVisited && <span className="fresh-dot" aria-hidden="true" />}
          {formatRelativeDate(job.publishedAt, lang)}
        </span>
      </div>

      {visibleSkills.length > 0 && (
        <div className="stack-line" dir="ltr">
          {visibleSkills.map((skill, idx) => (
            <span key={skill} className="stack-token-wrap">
              <span className="stack-token">{skill}</span>
              {idx < visibleSkills.length - 1 && (
                <span className="stack-sep" aria-hidden="true">
                  ·
                </span>
              )}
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
          {lang === 'ar' ? 'معاينة سريعة ←' : 'Quick view →'}
        </button>
        <a href={job.applyPath} target="_blank" rel="noopener noreferrer" className="apply-btn">
          <span>{t.apply}</span>
          <ExternalLink size={13} />
        </a>
      </div>
    </article>
  );
}

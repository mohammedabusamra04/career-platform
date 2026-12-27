import { Building2, ExternalLink, MapPin } from 'lucide-react';
import { getSpecLabel, getUiCopy, getWorkTypeLabel, type UiLang } from '../i18n/copy.js';
import type { PublicJobItem } from '../types/publicApi.js';
import { cleanJobSkills, formatRelativeDate } from '../utils/jobDisplay.js';

export { formatRelativeDate };

interface JobCardProps {
  job: PublicJobItem;
  lang: UiLang;
  onPreview: (job: PublicJobItem) => void;
}

export function JobCard({ job, lang, onPreview }: JobCardProps) {
  const t = getUiCopy(lang);
  const specLabel = getSpecLabel(job.primarySpecialization, lang);
  const workLabel = getWorkTypeLabel(job.workType, lang);
  const visibleSkills = cleanJobSkills(job.skills, job.title).slice(0, 5);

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
        <span className="job-meta-item">
          <Building2 size={14} />
          <span dir="auto">{job.company}</span>
        </span>
        {(job.location || job.country) && (
          <span className="job-meta-item">
            <MapPin size={14} />
            <span dir="auto">{job.location || job.country}</span>
          </span>
        )}
      </div>

      <div className="badges-row">
        <span className="badge badge-spec mono-ltr">{specLabel}</span>
        {job.workType && job.workType !== 'UNKNOWN' && (
          <span className="badge badge-green">{workLabel}</span>
        )}
        <span className="badge">{formatRelativeDate(job.publishedAt, lang)}</span>
      </div>

      {visibleSkills.length > 0 && (
        <div className="stack-tags">
          {visibleSkills.map((skill) => (
            <span key={skill} className="stack-tag" dir="auto">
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

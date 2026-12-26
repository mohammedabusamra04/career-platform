import { useState } from 'react';
import { ExternalLink, Flag, X } from 'lucide-react';
import {
  formatScopeLabel,
  formatSourceLabel,
  getSpecLabel,
  getUiCopy,
  type UiLang,
} from '../i18n/copy.js';
import type { PublicJobItem, ReportBrokenLinkResult } from '../types/publicApi.js';
import { formatRelativeDate } from './JobCard.js';

interface JobPreviewModalProps {
  job: PublicJobItem | null;
  lang: UiLang;
  onClose: () => void;
}

export function JobPreviewModal({ job, lang, onClose }: JobPreviewModalProps) {
  const [reportState, setReportState] = useState<'idle' | 'loading' | 'ok' | 'dup' | 'err'>('idle');

  if (!job) {
    return null;
  }

  const t = getUiCopy(lang);
  const specLabel = getSpecLabel(job.primarySpecialization, lang);
  const sourceLabel = formatSourceLabel(job.source, lang);
  const scopeLabel = formatScopeLabel(job.remoteScope, job.location, job.country, lang);

  const handleReport = async () => {
    setReportState('loading');
    try {
      const res = await fetch(`/api/public/jobs/${encodeURIComponent(job.id)}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'broken_link_web' }),
      });
      if (!res.ok) {
        setReportState('err');
        return;
      }
      const payload = (await res.json()) as { data?: ReportBrokenLinkResult };
      setReportState(payload.data?.duplicate ? 'dup' : 'ok');
    } catch {
      setReportState('err');
    }
  };

  const salaryText =
    job.salaryMin || job.salaryMax
      ? `${job.salaryMin ?? ''}${job.salaryMin && job.salaryMax ? ' - ' : ''}${job.salaryMax ?? ''} ${job.currency ?? ''}`.trim()
      : null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={job.title}
      onClick={onClose}
    >
      <div
        className="modal-card"
        onClick={(e) => {
          e.stopPropagation();
        }}
      >
        <div className="modal-header">
          <div>
            <h2 style={{ margin: '0 0 6px', fontSize: '1.2rem' }} dir="auto">
              {job.title}
            </h2>
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }} dir="auto">
              {job.company} {job.location ? `· ${job.location}` : ''}
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.close}>
            <X size={16} />
          </button>
        </div>

        <div className="badges-row">
          <span className="badge badge-spec">{specLabel}</span>
          <span className="badge">
            {t.sourceLabel}: {sourceLabel}
          </span>
          <span className="badge">
            {t.postedLabel}: {formatRelativeDate(job.publishedAt, lang)}
          </span>
          {scopeLabel && (
            <span className="badge">
              {t.scopeLabel}: {scopeLabel}
            </span>
          )}
          {salaryText && (
            <span className="badge badge-green mono-ltr">
              {t.salaryLabel}: {salaryText}
            </span>
          )}
        </div>

        {job.skills.length > 0 && (
          <div className="stack-tags">
            {job.skills.map((skill) => (
              <span key={skill} className="stack-tag">
                {skill}
              </span>
            ))}
          </div>
        )}

        <div className="modal-description" dir="auto">
          {job.description}
        </div>

        <div className="modal-actions">
          <button
            type="button"
            className="report-btn"
            disabled={reportState === 'loading' || reportState === 'ok' || reportState === 'dup'}
            onClick={() => {
              void handleReport();
            }}
          >
            <Flag size={14} />
            <span>
              {reportState === 'ok'
                ? t.reportedOk
                : reportState === 'dup'
                  ? t.reportedDup
                  : reportState === 'err'
                    ? t.reportError
                    : t.reportBroken}
            </span>
          </button>

          <a href={job.applyPath} target="_blank" rel="noopener noreferrer" className="apply-btn">
            <span>{t.apply}</span>
            <ExternalLink size={14} />
          </a>
        </div>
      </div>
    </div>
  );
}

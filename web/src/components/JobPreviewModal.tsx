import { useEffect, useState } from 'react';
import { ExternalLink, Flag, X } from 'lucide-react';
import {
  formatScopeLabel,
  formatSourceLabel,
  getSpecLabel,
  getUiCopy,
  type UiLang,
} from '../i18n/copy.js';
import type { PublicJobItem, ReportBrokenLinkResult } from '../types/publicApi.js';
import {
  cleanJobSkills,
  formatDateSourceLabel,
  formatJobLocation,
  formatJobSalary,
  formatRelativeDate,
  isolateLatinRuns,
} from '../utils/jobDisplay.js';

interface JobPreviewModalProps {
  job: PublicJobItem | null;
  lang: UiLang;
  onClose: () => void;
}

export function JobPreviewModal({ job, lang, onClose }: JobPreviewModalProps) {
  const [reportState, setReportState] = useState<'idle' | 'loading' | 'ok' | 'dup' | 'err'>('idle');

  useEffect(() => {
    if (!job) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [job, onClose]);

  if (!job) {
    return null;
  }

  const t = getUiCopy(lang);
  const specLabel = job.primarySpecialization
    ? getSpecLabel(job.primarySpecialization, lang)
    : null;
  const sourceLabel = formatSourceLabel(job.source, lang);
  const scopeLabel = formatScopeLabel(job.remoteScope, job.location, job.country, lang);
  const visibleSkills = cleanJobSkills(job.skills, job.title);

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

  const salaryText = formatJobSalary(job.salaryMin, job.salaryMax, job.currency);
  const locationLabel = formatJobLocation(job.location, job.country, lang);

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
            <h2 className="modal-title" dir="auto">
              {isolateLatinRuns(job.title, lang)}
            </h2>
            <div className="modal-subtitle" dir="auto">
              {isolateLatinRuns(job.company, lang)} · {isolateLatinRuns(locationLabel, lang)}
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.close}>
            <X size={16} />
          </button>
        </div>

        <div className="badges-row">
          {specLabel && <span className="badge badge-spec mono-ltr">{specLabel}</span>}
          <span className="badge">
            {t.sourceLabel}: {sourceLabel}
          </span>
          <span className="badge">
            {formatDateSourceLabel(job.dateSource, lang)}:{' '}
            {formatRelativeDate(job.publishedAt, lang)}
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

        {visibleSkills.length > 0 && (
          <div className="stack-tags" dir="ltr">
            {visibleSkills.map((skill) => (
              <span key={skill} className="stack-tag" dir="ltr">
                {isolateLatinRuns(skill, lang)}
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

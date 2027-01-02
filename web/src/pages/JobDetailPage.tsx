import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, ExternalLink, Flag, MapPin } from 'lucide-react';
import {
  formatScopeLabel,
  formatSourceLabel,
  getExperienceLabel,
  getSpecLabel,
  getUiCopy,
  getWorkTypeLabel,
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

function toSafeExternalHref(rawHref: string): string {
  const trimmed = rawHref.trim();
  if (!trimmed) {
    return '#';
  }
  try {
    const parsed = new URL(trimmed, window.location.origin);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return '#';
  }
  return '#';
}

interface JobDetailPageProps {
  slugId: string;
  lang: UiLang;
  initialJob?: PublicJobItem | null;
  initialNotFound?: boolean;
  onNavigateHome: () => void;
}

export function JobDetailPage({
  slugId,
  lang,
  initialJob = null,
  initialNotFound = false,
  onNavigateHome,
}: JobDetailPageProps) {
  const t = getUiCopy(lang);
  const [job, setJob] = useState<PublicJobItem | null>(initialJob);
  const [notFound, setNotFound] = useState<boolean>(initialNotFound);
  const [loading, setLoading] = useState<boolean>(!initialJob && !initialNotFound);
  const [reportState, setReportState] = useState<'idle' | 'loading' | 'ok' | 'dup' | 'err'>('idle');

  useEffect(() => {
    if (initialJob && initialJob.slugPath && initialJob.slugPath.endsWith(`/${slugId}`)) {
      setJob(initialJob);
      setNotFound(false);
      setLoading(false);
      return;
    }
    if (initialNotFound) {
      setJob(null);
      setNotFound(true);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setNotFound(false);

    fetch(`/api/public/jobs/${encodeURIComponent(slugId)}`, { signal: controller.signal })
      .then(async (res) => {
        if (res.status === 404) {
          setJob(null);
          setNotFound(true);
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = (await res.json()) as { data?: PublicJobItem };
        if (!json.data) {
          setJob(null);
          setNotFound(true);
          return;
        }
        setJob(json.data);
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setJob(null);
          setNotFound(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [slugId, initialJob, initialNotFound]);

  useEffect(() => {
    if (job) {
      document.title = `${job.title} — ${job.company} | DeployMe`;
    } else if (notFound) {
      document.title =
        lang === 'ar' ? 'الفرصة غير متوفرة | DeployMe' : 'Job not available | DeployMe';
    }
  }, [job, notFound, lang]);

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;
  const backLink = (
    <a
      href="/"
      className="job-detail-back"
      onClick={(e) => {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
          e.preventDefault();
          onNavigateHome();
        }
      }}
    >
      <BackIcon size={16} aria-hidden="true" />
      <span>{lang === 'ar' ? 'العودة لكل الفرص' : 'Back to all jobs'}</span>
    </a>
  );

  if (loading) {
    return (
      <main className="container">
        <article className="about-card job-detail-card">
          {backLink}
          <div className="skeleton-line" style={{ width: '70%', height: 24 }} />
          <div className="skeleton-line" style={{ width: '40%' }} />
          <div className="skeleton-line" style={{ width: '100%', height: 140 }} />
        </article>
      </main>
    );
  }

  if (notFound || !job) {
    return (
      <main className="container">
        <article className="about-card job-detail-card empty-state-card">
          {backLink}
          <h1 className="job-detail-title">
            {lang === 'ar'
              ? 'هذه الفرصة غير متوفرة حالياً'
              : 'This job listing is no longer active'}
          </h1>
          <p className="empty-state-hint">
            {lang === 'ar'
              ? 'ربما انتهت صلاحية الإعلان أو تم إغلاقه. يمكنك تصفح أحدث الفرص المتاحة الآن.'
              : 'This listing may have expired or been closed. Browse active tech roles on the main board.'}
          </p>
        </article>
      </main>
    );
  }

  const specLabel = job.primarySpecialization
    ? getSpecLabel(job.primarySpecialization, lang)
    : null;
  const sourceLabel = formatSourceLabel(job.source, lang);
  const scopeLabel = formatScopeLabel(job.remoteScope, job.location, job.country, lang);
  const workLabel =
    job.workType && job.workType !== 'UNKNOWN' ? getWorkTypeLabel(job.workType, lang) : null;
  const expLabel =
    job.experienceLevel && job.experienceLevel !== 'UNKNOWN'
      ? getExperienceLabel(job.experienceLevel, lang)
      : null;
  const locationLabel = formatJobLocation(job.location, job.country, lang);
  const salaryText = formatJobSalary(job.salaryMin, job.salaryMax, job.currency);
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

  const safeApplyHref = toSafeExternalHref(job.applyPath);

  return (
    <main className="container">
      <article className="about-card job-detail-card">
        {backLink}

        <header>
          <h1 className="job-detail-title" dir="auto">
            {isolateLatinRuns(job.title, lang)}
          </h1>
          <div className="meta-line" style={{ marginTop: '10px' }}>
            <span className="job-meta-item">
              <Building2 size={15} aria-hidden="true" />
              <span dir="auto">{isolateLatinRuns(job.company, lang)}</span>
            </span>
            <span className="meta-sep" aria-hidden="true">
              ·
            </span>
            <span className="job-meta-item">
              <MapPin size={15} aria-hidden="true" />
              <span dir="auto">{isolateLatinRuns(locationLabel, lang)}</span>
            </span>
          </div>
        </header>

        <div className="badges-row">
          {specLabel && <span className="badge badge-spec mono-ltr">{specLabel}</span>}
          {workLabel && <span className="badge">{workLabel}</span>}
          {expLabel && <span className="badge">{expLabel}</span>}
          {scopeLabel && <span className="badge">{scopeLabel}</span>}
          <span className="badge">
            {t.sourceLabel}: {sourceLabel}
          </span>
          <span className="badge">
            {formatDateSourceLabel(job.dateSource, lang)}:{' '}
            {formatRelativeDate(job.publishedAt, lang)}
          </span>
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

        <div className="job-detail-description" dir="auto">
          {job.description || (lang === 'ar' ? 'لا يوجد وصف تفصيلي.' : 'No description provided.')}
        </div>

        <div className="job-detail-actions">
          <button
            type="button"
            className="report-btn"
            disabled={reportState === 'loading' || reportState === 'ok' || reportState === 'dup'}
            onClick={() => {
              void handleReport();
            }}
          >
            <Flag size={14} aria-hidden="true" />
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

          <a href={safeApplyHref} target="_blank" rel="noopener noreferrer" className="apply-btn">
            <span>{t.apply}</span>
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        </div>
      </article>
    </main>
  );
}

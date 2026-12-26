import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { getUiCopy, type UiLang } from '../i18n/copy.js';
import { buildPaginationModel } from '../utils/pagination.js';

interface PaginationBarProps {
  currentPage: number;
  totalPages: number;
  lang: UiLang;
  onPageChange: (page: number) => void;
}

export function PaginationBar({ currentPage, totalPages, lang, onPageChange }: PaginationBarProps) {
  if (totalPages <= 1) {
    return null;
  }

  const t = getUiCopy(lang);
  const model = buildPaginationModel(currentPage, totalPages);
  const isRtl = lang === 'ar';

  return (
    <nav className="pagination-bar" aria-label="Pagination">
      <button
        type="button"
        className="page-nav-btn"
        disabled={model.currentPage <= 1}
        onClick={() => {
          onPageChange(Math.max(1, model.currentPage - 1));
        }}
      >
        {isRtl ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
        <span>{t.prevPage}</span>
      </button>

      {model.jumpBackTarget !== null && (
        <button
          type="button"
          className="page-jump-btn mono-ltr"
          title={lang === 'ar' ? 'رجوع 10 صفحات' : 'Back 10 pages'}
          onClick={() => {
            if (model.jumpBackTarget !== null) {
              onPageChange(model.jumpBackTarget);
            }
          }}
        >
          {isRtl ? <ChevronsRight size={15} /> : <ChevronsLeft size={15} />}
          <span>10</span>
        </button>
      )}

      <div className="page-numbers-group">
        {model.showFirst && (
          <button
            type="button"
            className="page-num-btn mono-ltr"
            onClick={() => {
              onPageChange(1);
            }}
          >
            1
          </button>
        )}

        {model.showLeadingEllipsis && <span className="page-ellipsis">...</span>}

        {model.pages.map((pageNum) => (
          <button
            key={pageNum}
            type="button"
            className={`page-num-btn mono-ltr ${pageNum === model.currentPage ? 'active' : ''}`}
            aria-current={pageNum === model.currentPage ? 'page' : undefined}
            onClick={() => {
              if (pageNum !== model.currentPage) {
                onPageChange(pageNum);
              }
            }}
          >
            {pageNum}
          </button>
        ))}

        {model.showTrailingEllipsis && <span className="page-ellipsis">...</span>}

        {model.showLast && (
          <button
            type="button"
            className="page-num-btn mono-ltr"
            onClick={() => {
              onPageChange(model.totalPages);
            }}
          >
            {model.totalPages}
          </button>
        )}
      </div>

      {model.jumpForwardTarget !== null && (
        <button
          type="button"
          className="page-jump-btn mono-ltr"
          title={lang === 'ar' ? 'تقدم 10 صفحات' : 'Forward 10 pages'}
          onClick={() => {
            if (model.jumpForwardTarget !== null) {
              onPageChange(model.jumpForwardTarget);
            }
          }}
        >
          <span>10</span>
          {isRtl ? <ChevronsLeft size={15} /> : <ChevronsRight size={15} />}
        </button>
      )}

      <button
        type="button"
        className="page-nav-btn"
        disabled={model.currentPage >= model.totalPages}
        onClick={() => {
          onPageChange(Math.min(model.totalPages, model.currentPage + 1));
        }}
      >
        <span>{t.nextPage}</span>
        {isRtl ? <ChevronLeft size={17} /> : <ChevronRight size={17} />}
      </button>
    </nav>
  );
}

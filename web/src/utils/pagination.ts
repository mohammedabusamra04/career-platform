export interface PaginationModel {
  currentPage: number;
  totalPages: number;
  pages: number[];
  showFirst: boolean;
  showLeadingEllipsis: boolean;
  showTrailingEllipsis: boolean;
  showLast: boolean;
  jumpBackTarget: number | null;
  jumpForwardTarget: number | null;
}

const MAX_VISIBLE_PAGES = 10;
const JUMP_STEP = 10;

export function buildPaginationModel(rawPage: number, rawTotalPages: number): PaginationModel {
  const totalPages = Math.max(1, Math.floor(rawTotalPages));
  const currentPage = Math.min(Math.max(1, Math.floor(rawPage)), totalPages);

  const visibleCount = Math.min(MAX_VISIBLE_PAGES, totalPages);
  let start = Math.max(1, currentPage - Math.floor(visibleCount / 2) + 1);
  let end = start + visibleCount - 1;

  if (end > totalPages) {
    end = totalPages;
    start = Math.max(1, end - visibleCount + 1);
  }

  const pages: number[] = [];
  for (let p = start; p <= end; p++) {
    pages.push(p);
  }

  return {
    currentPage,
    totalPages,
    pages,
    showFirst: start > 1,
    showLeadingEllipsis: start > 2,
    showTrailingEllipsis: end < totalPages - 1,
    showLast: end < totalPages,
    jumpBackTarget:
      totalPages > JUMP_STEP && currentPage > 1 ? Math.max(1, currentPage - JUMP_STEP) : null,
    jumpForwardTarget:
      totalPages > JUMP_STEP && currentPage < totalPages
        ? Math.min(totalPages, currentPage + JUMP_STEP)
        : null,
  };
}

import { describe, it, expect } from 'vitest';
import { buildPaginationModel } from '../../../web/src/utils/pagination.js';

describe('Pagination 10-page window model', () => {
  it('shows all pages directly when totalPages <= 10 without +-10 jump controls', () => {
    const model = buildPaginationModel(2, 4);
    expect(model.pages).toEqual([1, 2, 3, 4]);
    expect(model.showFirst).toBe(false);
    expect(model.showLast).toBe(false);
    expect(model.jumpBackTarget).toBeNull();
    expect(model.jumpForwardTarget).toBeNull();
  });

  it('shows 10 page numbers, last-page shortcut, and +10 jump when totalPages = 42', () => {
    const model = buildPaginationModel(2, 42);
    expect(model.pages).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(model.showFirst).toBe(false);
    expect(model.showLast).toBe(true);
    expect(model.showTrailingEllipsis).toBe(true);
    expect(model.jumpBackTarget).toBe(1);
    expect(model.jumpForwardTarget).toBe(12);
  });

  it('centers a 10-page window in the middle with both -10 and +10 jumps', () => {
    const model = buildPaginationModel(20, 42);
    expect(model.pages).toHaveLength(10);
    expect(model.pages).toContain(20);
    expect(model.showFirst).toBe(true);
    expect(model.showLast).toBe(true);
    expect(model.jumpBackTarget).toBe(10);
    expect(model.jumpForwardTarget).toBe(30);
  });
});


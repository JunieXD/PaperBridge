import { describe, expect, it } from 'vitest';
import { orderPdfTextSpans, type PdfTextSpanBox } from '../pdfTextOrder';

function span(index: number, leftPct: number, topPct: number, widthPct: number, heightPct = 2.2, isRotated = false): PdfTextSpanBox {
  return {
    index,
    leftPct,
    topPct,
    rightPct: leftPct + widthPct,
    heightPct,
    isRotated,
  };
}

describe('orderPdfTextSpans', () => {
  it('reorders out-of-order LaTeX Chinese + math + sub/sup spans into visual left-to-right lines', () => {
    const items: PdfTextSpanBox[] = [
      // Line 2 emitted before part of Line 1
      span(0, 10, 20, 30),
      // Line 1: CJK text, then punctuation, then backtracked math symbol + subscript + superscript
      span(1, 10, 10, 18), // 闭而非开
      span(2, 42, 10, 12), // 集合
      span(3, 30, 10.7, 3, 1.3), // subscript _1
      span(4, 34, 9.6, 4, 1.3), // superscript ^o
      span(5, 28, 10, 2, 2.2), // C
    ];
    const lines = orderPdfTextSpans(items);
    expect(lines).toEqual([[1, 5, 3, 4, 2], [0]]);
  });

  it('orders 2-column academic papers as full-width title -> left col -> right col -> full-width footer', () => {
    const items: PdfTextSpanBox[] = [
      // Full-width title (crosses 42..58)
      span(0, 20, 5, 60, 4),
      // Right column emitted before left column (6 items, 3+ lines)
      span(1, 54, 15, 18),
      span(2, 74, 15, 18),
      span(3, 54, 20, 18),
      span(4, 74, 20, 18),
      span(5, 54, 25, 18),
      span(6, 74, 25, 18),
      // Left column (6 items, 3+ lines)
      span(7, 8, 15, 18),
      span(8, 28, 15, 18),
      span(9, 8, 20, 18),
      span(10, 28, 20, 18),
      span(11, 8, 25, 18),
      span(12, 28, 25, 18),
      // Full-width footer
      span(13, 30, 90, 40, 2),
    ];
    const lines = orderPdfTextSpans(items);
    expect(lines).toEqual([
      [0],
      [7, 8],
      [9, 10],
      [11, 12],
      [1, 2],
      [3, 4],
      [5, 6],
      [13],
    ]);
  });

  it('moves rotated vertical margin stamps (e.g. arXiv sidebar) to the end', () => {
    const items: PdfTextSpanBox[] = [
      span(0, 1, 20, 2, 60, true), // vertical arXiv stamp
      span(1, 10, 10, 20),
      span(2, 35, 10, 20),
      span(3, 10, 20, 40),
      span(4, 10, 30, 40),
    ];
    const lines = orderPdfTextSpans(items);
    expect(lines).toEqual([[1, 2], [3], [4], [0]]);
  });

  it('preserves original order untouched for vertical-writing / heavily rotated pages (>25% rotated)', () => {
    const items: PdfTextSpanBox[] = [
      span(0, 80, 10, 3, 20, true),
      span(1, 60, 10, 3, 20, true),
      span(2, 40, 10, 3, 20, true),
      span(3, 20, 10, 20, 2, false),
    ];
    const lines = orderPdfTextSpans(items);
    expect(lines).toEqual([[0, 1, 2, 3]]);
  });
});

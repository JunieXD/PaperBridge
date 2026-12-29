import { describe, expect, it, vi } from 'vitest';
import { isNativePdfSelectionBrowser, isSelectionBackward, registerPdfTextLayer } from '../pdfTextSelection';

describe('pdfTextSelection', () => {
  it('detects native PDF selection browsers accurately', () => {
    expect(isNativePdfSelectionBrowser(null, 'Mozilla/5.0 Chrome/148.0.0.0 Safari/537.36')).toBe(true);
    expect(isNativePdfSelectionBrowser(null, 'Mozilla/5.0 Chrome/152.0.0.0 Safari/537.36')).toBe(true);
    expect(isNativePdfSelectionBrowser(null, 'Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36')).toBe(false);
    expect(isNativePdfSelectionBrowser(null, 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15')).toBe(false);
    expect(isNativePdfSelectionBrowser(null, 'Mozilla/5.0', [{ brand: 'Chromium', version: '149' }])).toBe(true);
    expect(isNativePdfSelectionBrowser(null, 'Mozilla/5.0', [{ brand: 'Chromium', version: '140' }])).toBe(false);
  });

  it('registers and idempotently unregisters a text layer while tearing down global listeners', () => {
    const docListeners = new Map<string, number>();
    const winListeners = new Map<string, number>();
    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevWin = (globalThis as { window?: unknown }).window;

    (globalThis as { document?: unknown }).document = {
      addEventListener: vi.fn((type: string, _fn: unknown, opts?: { signal?: AbortSignal }) => {
        docListeners.set(type, (docListeners.get(type) ?? 0) + 1);
        opts?.signal?.addEventListener('abort', () => {
          docListeners.set(type, Math.max(0, (docListeners.get(type) ?? 1) - 1));
        });
      }),
    };
    (globalThis as { window?: unknown }).window = {
      addEventListener: vi.fn((type: string, _fn: unknown, opts?: { signal?: AbortSignal }) => {
        winListeners.set(type, (winListeners.get(type) ?? 0) + 1);
        opts?.signal?.addEventListener('abort', () => {
          winListeners.set(type, Math.max(0, (winListeners.get(type) ?? 1) - 1));
        });
      }),
    };

    try {
      const removed = vi.fn();
      let lastChild: unknown = null;
      const layer = {
        get lastChild() {
          return lastChild;
        },
        classList: {
          add: vi.fn(),
          remove: vi.fn(),
        },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        append: vi.fn((child: unknown) => {
          lastChild = child;
        }),
      } as unknown as HTMLElement;
      const end = {
        parentNode: layer,
        style: { width: '100px', height: '200px', userSelect: 'text' },
      } as unknown as HTMLElement;
      lastChild = end;

      const dispose = registerPdfTextLayer(layer, end);
      expect(docListeners.get('selectionchange')).toBe(1);
      expect(winListeners.get('blur')).toBe(1);

      dispose();
      dispose(); // idempotent
      expect(docListeners.get('selectionchange')).toBe(0);
      expect(winListeners.get('blur')).toBe(0);
      expect(end.style.width).toBe('');
      expect(end.style.height).toBe('');
      expect(end.style.userSelect).toBe('');
      expect(removed).not.toHaveBeenCalled();
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
      (globalThis as { window?: unknown }).window = prevWin;
    }
  });

  it('detects forward and backward selection direction from anchorNode and focusNode', () => {
    const sameNode = { compareDocumentPosition: () => 0 } as unknown as Node;
    expect(isSelectionBackward({ anchorNode: sameNode, anchorOffset: 2, focusNode: sameNode, focusOffset: 8 })).toBe(false);
    expect(isSelectionBackward({ anchorNode: sameNode, anchorOffset: 8, focusNode: sameNode, focusOffset: 2 })).toBe(true);

    const anchorForward = { compareDocumentPosition: () => 4 } as unknown as Node; // FOLLOWING
    const anchorBackward = { compareDocumentPosition: () => 2 } as unknown as Node; // PRECEDING
    const other = {} as unknown as Node;
    expect(isSelectionBackward({ anchorNode: anchorForward, anchorOffset: 0, focusNode: other, focusOffset: 0 })).toBe(false);
    expect(isSelectionBackward({ anchorNode: anchorBackward, anchorOffset: 0, focusNode: other, focusOffset: 0 })).toBe(true);

    expect(isSelectionBackward({ anchorNode: null, anchorOffset: 0, focusNode: other, focusOffset: 0 })).toBe(false);
    expect(isSelectionBackward({ anchorNode: sameNode, anchorOffset: 0, focusNode: null, focusOffset: 0 })).toBe(false);
  });
});

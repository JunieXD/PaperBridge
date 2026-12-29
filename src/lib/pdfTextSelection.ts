/**
 * PDF.js TextLayer selection stability manager (aligned with official TextLayerBuilder).
 *
 * Prevents mouse/touch drags from snapping to the end/start of a page or selecting
 * the entire screen when crossing whitespace gaps between glyph spans on WebKit,
 * Android WebView, and Chromium < 148.
 */

interface NavigatorUADataBrand {
  brand: string;
  version: string;
}

const textLayers = new Map<HTMLElement, HTMLElement>();
let globalAC: AbortController | null = null;
let isPointerDown = false;
let prevRange: Range | null = null;
let cachedNativeSelection: boolean | undefined;

export function isNativePdfSelectionBrowser(
  endOrLayerEl: HTMLElement | null,
  ua = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  brands?: NavigatorUADataBrand[],
): boolean {
  if (endOrLayerEl && typeof getComputedStyle === 'function') {
    try {
      if (getComputedStyle(endOrLayerEl).getPropertyValue('-moz-user-select') === 'none') {
        return true;
      }
    } catch {
      /* ignore non-DOM test stubs */
    }
  }
  const chromiumBrand = brands?.find((b) => b.brand === 'Chromium')?.version;
  const verStr = chromiumBrand ?? /\bChrome\/(\d+)\b/.exec(ua)?.[1];
  const ver = verStr ? Number.parseInt(verStr, 10) : Number.NaN;
  return Number.isFinite(ver) && ver >= 148;
}

function resetLayer(endDiv: HTMLElement, textLayerDiv: HTMLElement) {
  if (endDiv.parentNode !== textLayerDiv || textLayerDiv.lastChild !== endDiv) {
    textLayerDiv.append(endDiv);
  }
  endDiv.style.width = '';
  endDiv.style.height = '';
  endDiv.style.userSelect = '';
  textLayerDiv.classList.remove('selecting');
}

function resetAllLayers() {
  for (const [layer, end] of textLayers) {
    resetLayer(end, layer);
  }
  prevRange = null;
}

function enableGlobalListeners() {
  if (globalAC || typeof document === 'undefined' || typeof window === 'undefined') return;
  globalAC = new AbortController();
  const { signal } = globalAC;

  document.addEventListener(
    'pointerdown',
    () => {
      isPointerDown = true;
    },
    { signal },
  );
  document.addEventListener(
    'pointerup',
    () => {
      isPointerDown = false;
      resetAllLayers();
    },
    { signal },
  );
  window.addEventListener(
    'blur',
    () => {
      isPointerDown = false;
      resetAllLayers();
    },
    { signal },
  );
  document.addEventListener(
    'keyup',
    () => {
      if (!isPointerDown) resetAllLayers();
    },
    { signal },
  );

  document.addEventListener(
    'selectionchange',
    () => {
      const selection = document.getSelection();
      if (!selection || selection.rangeCount === 0) {
        resetAllLayers();
        return;
      }

      const active = new Set<HTMLElement>();
      for (let i = 0; i < selection.rangeCount; i++) {
        const range = selection.getRangeAt(i);
        if (range.collapsed && !isPointerDown) continue;
        for (const layer of textLayers.keys()) {
          if (!active.has(layer) && range.intersectsNode(layer)) {
            active.add(layer);
          }
        }
      }

      for (const [layer, end] of textLayers) {
        if (active.has(layer)) layer.classList.add('selecting');
        else resetLayer(end, layer);
      }

      if (active.size === 0) {
        prevRange = null;
        return;
      }

      if (cachedNativeSelection === undefined) {
        const firstEnd = textLayers.values().next().value ?? null;
        const uaBrands = (navigator as Navigator & { userAgentData?: { brands?: NavigatorUADataBrand[] } }).userAgentData?.brands;
        cachedNativeSelection = isNativePdfSelectionBrowser(firstEnd, navigator.userAgent, uaBrands);
      }
      if (cachedNativeSelection) return;

      const range = selection.getRangeAt(0);
      let modifyStart = false;
      if (prevRange) {
        try {
          modifyStart =
            range.compareBoundaryPoints(Range.END_TO_END, prevRange) === 0 ||
            range.compareBoundaryPoints(Range.START_TO_END, prevRange) === 0;
        } catch {
          modifyStart = false;
        }
      }

      let anchor: Node | null = modifyStart ? range.startContainer : range.endContainer;
      if (anchor.nodeType === Node.TEXT_NODE) {
        anchor = anchor.parentNode;
      }
      if (anchor instanceof HTMLElement && anchor.classList.contains('highlight')) {
        anchor = anchor.parentNode;
      }
      if (!modifyStart && range.endOffset === 0 && anchor) {
        let cur: Node | null = anchor;
        while (cur) {
          let steps = 0;
          while (cur && !cur.previousSibling && steps < 16) {
            cur = cur.parentNode;
            steps++;
          }
          if (!cur?.previousSibling) break;
          cur = cur.previousSibling;
          if (cur.childNodes.length > 0) {
            anchor = cur;
            break;
          }
        }
      }

      const anchorEl = anchor instanceof HTMLElement ? anchor : anchor?.parentElement ?? null;
      const parentTextLayer = anchorEl?.parentElement?.closest('.textLayer') as HTMLElement | null;
      if (!parentTextLayer || !anchorEl?.parentElement) return;
      const endDiv = textLayers.get(parentTextLayer);
      if (!endDiv || endDiv === anchorEl) return;

      endDiv.style.width = parentTextLayer.style.width;
      endDiv.style.height = parentTextLayer.style.height;
      endDiv.style.userSelect = 'text';
      anchorEl.parentElement.insertBefore(endDiv, modifyStart ? anchorEl : anchorEl.nextSibling);
      prevRange = range.cloneRange();
    },
    { signal },
  );
}

/** Register a mounted PDF.js `.textLayer` and its `.endOfContent` sentinel. Returns an idempotent disposer. */
export function registerPdfTextLayer(textLayerDiv: HTMLElement, endDiv: HTMLElement): () => void {
  let disposed = false;
  const onMouseDown = () => {
    textLayerDiv.classList.add('selecting');
  };
  textLayerDiv.addEventListener('mousedown', onMouseDown);
  textLayers.set(textLayerDiv, endDiv);
  enableGlobalListeners();

  return () => {
    if (disposed) return;
    disposed = true;
    textLayerDiv.removeEventListener('mousedown', onMouseDown);
    resetLayer(endDiv, textLayerDiv);
    textLayers.delete(textLayerDiv);
    if (textLayers.size === 0 && globalAC) {
      globalAC.abort();
      globalAC = null;
      isPointerDown = false;
      prevRange = null;
    }
  };
}

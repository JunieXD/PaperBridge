/**
 * Reorder PDF.js `.textLayer` leaf spans into true visual reading order.
 *
 * LaTeX compilers frequently emit Chinese text, math symbols, and subscripts/superscripts
 * out of visual left-to-right order. Because browsers compute text selection strictly along
 * DOM order, dragging across out-of-order spans causes sudden backward/reverse selection jumps.
 */

export interface PdfTextSpanBox {
  index: number;
  leftPct: number;
  topPct: number;
  rightPct: number;
  heightPct: number;
  isRotated?: boolean;
}

interface LineBucket {
  refTop: number;
  refBottom: number;
  refH: number;
  refCy: number;
  items: PdfTextSpanBox[];
}

function centerY(item: PdfTextSpanBox): number {
  return item.topPct + item.heightPct / 2;
}

function orderColumnLines(colItems: ReadonlyArray<PdfTextSpanBox>): number[][] {
  if (colItems.length === 0) return [];
  if (colItems.length === 1) return [[colItems[0].index]];

  const sorted = [...colItems].sort((a, b) => centerY(a) - centerY(b) || a.leftPct - b.leftPct || a.index - b.index);
  const lines: LineBucket[] = [];

  for (const it of sorted) {
    const cy = centerY(it);
    const bottom = it.topPct + it.heightPct;
    let matched: LineBucket | null = null;
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (cy - line.refBottom > line.refH * 1.5) break;
      const overlap = Math.min(line.refBottom, bottom) - Math.max(line.refTop, it.topPct);
      if (
        (overlap > 0 && overlap >= Math.min(line.refH, it.heightPct) * 0.2) ||
        Math.abs(cy - line.refCy) <= Math.max(line.refH, it.heightPct) * 0.5
      ) {
        matched = line;
        break;
      }
    }
    if (matched) {
      matched.items.push(it);
      // Promote reference metrics when a body-sized glyph follows a small subscript/superscript.
      if (it.heightPct > matched.refH && it.heightPct <= matched.refH * 2.2) {
        matched.refTop = it.topPct;
        matched.refBottom = bottom;
        matched.refH = it.heightPct;
        matched.refCy = cy;
      }
    } else {
      lines.push({ refTop: it.topPct, refBottom: bottom, refH: it.heightPct, refCy: cy, items: [it] });
    }
  }

  lines.sort((a, b) => a.refCy - b.refCy);
  return lines.map((line) => {
    line.items.sort((a, b) => a.leftPct - b.leftPct || a.topPct - b.topPct || a.index - b.index);
    return line.items.map((it) => it.index);
  });
}

function orderSection(sectionItems: ReadonlyArray<PdfTextSpanBox>): number[][] {
  if (sectionItems.length === 0) return [];
  const leftHalf: PdfTextSpanBox[] = [];
  const rightHalf: PdfTextSpanBox[] = [];
  let hasMiddle = false;

  for (const it of sectionItems) {
    if (it.rightPct <= 51.5) leftHalf.push(it);
    else if (it.leftPct >= 48.5) rightHalf.push(it);
    else {
      hasMiddle = true;
      break;
    }
  }

  if (!hasMiddle && leftHalf.length >= 6 && rightHalf.length >= 6) {
    let lMin = Infinity;
    let lMax = -Infinity;
    for (const it of leftHalf) {
      if (it.topPct < lMin) lMin = it.topPct;
      const b = it.topPct + it.heightPct;
      if (b > lMax) lMax = b;
    }
    let rMin = Infinity;
    let rMax = -Infinity;
    for (const it of rightHalf) {
      if (it.topPct < rMin) rMin = it.topPct;
      const b = it.topPct + it.heightPct;
      if (b > rMax) rMax = b;
    }
    const overlap = Math.max(0, Math.min(lMax, rMax) - Math.max(lMin, rMin));
    const maxSpan = Math.max(lMax - lMin, rMax - rMin);
    if (maxSpan > 0 && overlap >= 0.35 * maxSpan) {
      const leftLines = orderColumnLines(leftHalf);
      const rightLines = orderColumnLines(rightHalf);
      if (leftLines.length >= 3 && rightLines.length >= 3) {
        return [...leftLines, ...rightLines];
      }
    }
  }

  return orderColumnLines(sectionItems);
}

/**
 * Reorder PDF.js text-layer spans into visual reading order, grouped into visual lines
 * (array of lines, each line is an array of original indices).
 * Handles single-column pages, 2-column academic papers (with full-width title/abstract/footer barriers),
 * subscripts/superscripts, and rotated vertical margin stamps (e.g. arXiv sidebar).
 */
export function orderPdfTextSpans(items: ReadonlyArray<PdfTextSpanBox>): number[][] {
  if (items.length === 0) return [];
  if (items.length === 1) return [[items[0].index]];

  let rotatedCount = 0;
  for (const it of items) {
    if (it.isRotated) rotatedCount++;
  }
  // Leave vertical-writing / heavily rotated slides untouched.
  if (rotatedCount / items.length > 0.25) {
    return [items.map((it) => it.index)];
  }

  const body: PdfTextSpanBox[] = [];
  const marginStamps: PdfTextSpanBox[] = [];
  for (const it of items) {
    const widthPct = Math.max(0.1, it.rightPct - it.leftPct);
    const isMarginStamp = Boolean(it.isRotated && it.heightPct > widthPct * 2);
    if (isMarginStamp) marginStamps.push(it);
    else body.push(it);
  }

  const barriers = body
    .filter((it) => it.leftPct < 42 && it.rightPct > 58)
    .sort((a, b) => a.topPct - b.topPct || a.index - b.index);

  const barrierRanges: Array<{ y0: number; y1: number; items: PdfTextSpanBox[] }> = [];
  for (const b of barriers) {
    const y0 = b.topPct;
    const y1 = b.topPct + b.heightPct;
    const prev = barrierRanges[barrierRanges.length - 1];
    if (prev && y0 <= prev.y1 + 0.5) {
      prev.y1 = Math.max(prev.y1, y1);
      prev.items.push(b);
    } else {
      barrierRanges.push({ y0, y1, items: [b] });
    }
  }

  const out: number[][] = [];
  if (barrierRanges.length === 0) {
    out.push(...orderSection(body));
  } else {
    const barrierSet = new Set(barriers);
    const sections: PdfTextSpanBox[][] = Array.from({ length: barrierRanges.length + 1 }, () => []);
    for (const it of body) {
      if (barrierSet.has(it)) continue;
      const cy = centerY(it);
      let assigned = false;
      for (let i = 0; i < barrierRanges.length; i++) {
        const r = barrierRanges[i];
        if (cy < r.y0) {
          sections[i].push(it);
          assigned = true;
          break;
        }
        if (cy <= r.y1) {
          r.items.push(it);
          assigned = true;
          break;
        }
      }
      if (!assigned) sections[barrierRanges.length].push(it);
    }

    for (let i = 0; i < barrierRanges.length; i++) {
      if (sections[i].length) out.push(...orderSection(sections[i]));
      if (barrierRanges[i].items.length) out.push(...orderColumnLines(barrierRanges[i].items));
    }
    if (sections[barrierRanges.length].length) {
      out.push(...orderSection(sections[barrierRanges.length]));
    }
  }

  if (marginStamps.length) {
    out.push(marginStamps.map((it) => it.index));
  }
  return out;
}

/**
 * Flatten and reorder leaf `span[role="presentation"]` nodes inside a PDF.js `.textLayer`
 * into visual reading order in one batched read pass + one batched write pass.
 */
export function reorderTextLayerDom(textLayerDiv: HTMLElement, endDiv: HTMLElement): void {
  if (
    typeof textLayerDiv.querySelectorAll !== 'function' ||
    typeof textLayerDiv.getBoundingClientRect !== 'function' ||
    typeof textLayerDiv.replaceChildren !== 'function' ||
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function'
  ) {
    return;
  }
  const layerBox = textLayerDiv.getBoundingClientRect();
  if (!(layerBox.width > 0 && layerBox.height > 0)) return;

  const spans = Array.from(textLayerDiv.querySelectorAll<HTMLElement>('span[role="presentation"]'));
  if (spans.length <= 1) return;

  // Batched read pass: avoid interleaved layout reads/writes.
  const boxes: PdfTextSpanBox[] = new Array(spans.length);
  const inheritedHidden = new Array<boolean>(spans.length);
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    const r = span.getBoundingClientRect();
    boxes[i] = {
      index: i,
      leftPct: ((r.left - layerBox.left) / layerBox.width) * 100,
      topPct: ((r.top - layerBox.top) / layerBox.height) * 100,
      rightPct: ((r.right - layerBox.left) / layerBox.width) * 100,
      heightPct: (r.height / layerBox.height) * 100,
      isRotated: /rotate\(/i.test(span.style?.transform || ''),
    };
    let hidden = false;
    let cur = span.parentElement;
    while (cur && cur !== textLayerDiv) {
      if (cur.ariaHidden === 'true' || cur.getAttribute('aria-hidden') === 'true') {
        hidden = true;
        break;
      }
      cur = cur.parentElement;
    }
    inheritedHidden[i] = hidden;
  }

  const orderedLines = orderPdfTextSpans(boxes);

  // Batched write pass: rebuild flat fragment in visual reading order with trailing endDiv.
  const frag = document.createDocumentFragment();
  for (let i = 0; i < orderedLines.length; i++) {
    const line = orderedLines[i];
    for (let j = 0; j < line.length; j++) {
      const idx = line[j];
      const span = spans[idx];
      if (inheritedHidden[idx] && span.getAttribute('aria-hidden') !== 'true') {
        span.setAttribute('aria-hidden', 'true');
      }
      frag.append(span);
    }
    if (i < orderedLines.length - 1) {
      const br = document.createElement('br');
      br.setAttribute('role', 'presentation');
      frag.append(br);
    }
  }
  frag.append(endDiv);
  textLayerDiv.replaceChildren(frag);
}

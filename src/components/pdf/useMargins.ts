import { useCallback, useEffect, useMemo, useState } from 'react';
import type { InkStroke, NRect } from '../../db/db';
import { bothContents, commonBox, pageBox, probePage, samplePages, type Content } from '../../pdf/margins';
import type { PDFDocumentProxy } from '../../pdf/loader';
import type { PageProxy } from './draw';

const FULL: NRect = { x: 0, y: 0, w: 1, h: 1 };

interface Measured {
  common: NRect | null;
  pages: Map<number, Content | null>;
  /** 译文页的内容范围。译文比原文长时，会排进原文下面的空白里 */
  translated: Map<number, Content | null>;
}

const cache = new WeakMap<PDFDocumentProxy, Measured>();

function measuredOf(pdf: PDFDocumentProxy): Measured {
  let m = cache.get(pdf);
  if (!m) cache.set(pdf, (m = { common: null, pages: new Map(), translated: new Map() }));
  return m;
}

async function measurePage(pdf: PDFDocumentProxy, index: number) {
  const { pages } = measuredOf(pdf);
  if (!pages.has(index)) pages.set(index, await pdf.getPage(index + 1).then(probePage).catch(() => null));
}

/** 抽几页定下整篇的裁法。中途换了文档就停。 */
async function measureCommon(pdf: PDFDocumentProxy, stopped: () => boolean) {
  for (const i of samplePages(pdf.numPages)) {
    if (stopped()) return;
    await measurePage(pdf, i);
  }
  const m = measuredOf(pdf);
  m.common = commonBox([...m.pages.values()]);
}

/** 每一页裁掉页边以后露出来的范围。量过的文档记着，换标签页回来不用重量。withTranslation：正看着译文，要连译文一起装下。 */
export function useMargins(pdf: PDFDocumentProxy, enabled: boolean, inks: InkStroke[] | undefined, withTranslation: boolean) {
  const [version, bump] = useState(0);
  const { common, pages, translated } = measuredOf(pdf);

  useEffect(() => {
    if (!enabled || measuredOf(pdf).common) return;
    let off = false;
    void measureCommon(pdf, () => off).then(() => !off && bump((n) => n + 1));
    return () => {
      off = true;
    };
  }, [pdf, enabled]);

  /** 没抽到的页，快滚到时再量，内容超出统一范围的单独放宽。没超出的不用重新排版。 */
  const measure = useCallback(
    (index: number) => {
      const { common, pages } = measuredOf(pdf);
      if (!enabled || !common || pages.has(index)) return;
      void measurePage(pdf, index).then(() => pageBox(common, pages.get(index), index === 0) !== common && bump((n) => n + 1));
    },
    [pdf, enabled],
  );

  /** 译文页画出来之前先量一下。重译以后长短会变，所以每次都量。 */
  const measureTranslated = useCallback(
    async (index: number, page: PageProxy) => {
      const { common, pages, translated } = measuredOf(pdf);
      const content = await probePage(page).catch(() => undefined);
      if (content === undefined) return;
      const box = () => common && pageBox(common, bothContents(pages.get(index), translated.get(index)), index === 0);
      const before = box();
      translated.set(index, content);
      const after = box();
      // 变大变小都要重新排，没变的（滚回来又量了一遍）不要动
      if (before && after && (['x', 'y', 'w', 'h'] as const).some((k) => before[k] !== after[k])) bump((n) => n + 1);
    },
    [pdf],
  );

  const drawn = useMemo(() => {
    const m = new Map<number, { l: number; t: number; r: number; b: number }>();
    for (const s of inks ?? []) {
      const e = m.get(s.pageIndex) ?? { l: 1, t: 1, r: 0, b: 0 };
      for (const [x, y] of s.points) {
        e.l = Math.min(e.l, x);
        e.r = Math.max(e.r, x);
        e.t = Math.min(e.t, y);
        e.b = Math.max(e.b, y);
      }
      m.set(s.pageIndex, e);
    }
    return m;
  }, [inks]);

  /** 每一页露出来的范围。换成了新的数组，就是排版变了 */
  const boxes = useMemo(
    () =>
      Array.from({ length: pdf.numPages }, (_, i) =>
        enabled && common ? pageBox(common, withTranslation ? bothContents(pages.get(i), translated.get(i)) : pages.get(i), i === 0, drawn.get(i)) : FULL,
      ),
    [version, pdf, enabled, common, pages, translated, drawn, withTranslation], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** 还没量完时先别排版，免得一打开就跳一下 */
  return { ready: !enabled || common !== null, common: (enabled && common) || FULL, boxes, measure, measureTranslated };
}

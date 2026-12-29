import type { NRect } from '../db/db';
import type { PDFDocumentProxy } from './loader';

type PageProxy = Awaited<ReturnType<PDFDocumentProxy['getPage']>>;

/** 一页里有内容的范围，都是占页宽、页高的比例。 */
export interface Content {
  l: number;
  t: number;
  r: number;
  b: number;
  /** 不算页边上孤零零的窄条（arXiv 首页左边竖着的编号） */
  bodyL: number;
  bodyR: number;
}

const FULL: NRect = { x: 0, y: 0, w: 1, h: 1 };
const PROBE_W = 160;
const WHITE = 238;
/** 裁完以后留的白边，占页宽和页高的比例 */
const KEEP_X = 0.055;
const KEEP_Y = 0.028;
const SAMPLES = 8;

/** 从每一列、每一行有没有墨迹，算出内容的范围。`ink(x, y)` 告诉它一个点是不是有东西。 */
export function measureInk(w: number, h: number, ink: (x: number, y: number) => boolean): Content | null {
  const cols = new Uint16Array(w);
  const rows = new Uint16Array(h);
  let total = 0;
  let edge = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!ink(x, y)) continue;
      cols[x]++;
      rows[y]++;
      total++;
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) edge++;
    }
  }
  // 空白页没有范围可说；最外面一圈也有颜色的，是扫描件或者满版的幻灯片，不裁
  if (!total || edge > (w + h) * 4 * 0.3) return null;
  const first = (a: Uint16Array) => a.findIndex((n) => n > 0);
  const last = (a: Uint16Array) => a.length - 1 - [...a].reverse().findIndex((n) => n > 0);
  const [l, r, t, b] = [first(cols), last(cols), first(rows), last(rows)];

  // 从边上往里走：一段很窄的墨迹，后面跟着一大段空白，就是页边上的孤条
  const strayEnd = (from: number, step: 1 | -1) => {
    let x = from;
    while (cols[x] > 0) x += step;
    if (Math.abs(x - from) > w * 0.05) return from;
    const gap = x;
    while (x >= 0 && x < w && cols[x] === 0) x += step;
    return Math.abs(x - gap) > w * 0.03 && x >= 0 && x < w ? x : from;
  };
  return { l: l / w, t: t / h, r: (r + 1) / w, b: (b + 1) / h, bodyL: strayEnd(l, 1) / w, bodyR: (strayEnd(r, -1) + 1) / w };
}

/** 先画一张很小的图，看这一页哪里有东西。 */
export async function probePage(page: PageProxy): Promise<Content | null> {
  const viewport = page.getViewport({ scale: PROBE_W / page.getViewport({ scale: 1 }).width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  const { width: w, height: h } = canvas;
  const px = canvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  canvas.width = canvas.height = 0;
  return measureInk(w, h, (x, y) => {
    const i = (y * w + x) * 4;
    return px[i] < WHITE || px[i + 1] < WHITE || px[i + 2] < WHITE;
  });
}

/** 定整篇的裁法时看哪几页：开头几页、最后一页，中间均匀地挑。 */
export function samplePages(count: number): number[] {
  if (count <= SAMPLES) return Array.from({ length: count }, (_, i) => i);
  const picked = new Set([0, 1, 2, count - 1]);
  for (let k = 0; picked.size < SAMPLES; k++) picked.add(Math.min(count - 1, 3 + Math.round((k * (count - 4)) / (SAMPLES - 4))));
  return [...picked].sort((a, b) => a - b);
}

/** 同一页的原文和译文合起来占多大。有一边说不清范围（null），就整页都算。 */
export function bothContents(a: Content | null | undefined, b: Content | null | undefined): Content | null | undefined {
  if (a === null || b === null) return null;
  if (!a || !b) return a ?? b;
  return {
    l: Math.min(a.l, b.l),
    t: Math.min(a.t, b.t),
    r: Math.max(a.r, b.r),
    b: Math.max(a.b, b.b),
    bodyL: Math.min(a.bodyL, b.bodyL),
    bodyR: Math.max(a.bodyR, b.bodyR),
  };
}

const quantile = (list: number[], q: number) => [...list].sort((a, b) => a - b)[Math.round((list.length - 1) * q)];

/** 整篇统一的裁法，免得一页宽一页窄。个别页超出来的，由 pageBox 单独放宽。 */
export function commonBox(pages: (Content | null)[]): NRect {
  const seen = pages.filter((p): p is Content => p !== null);
  // 多数页面量不出来（扫描件、幻灯片），就整篇不裁
  if (seen.length * 2 <= pages.length) return FULL;
  const x0 = Math.max(0, quantile(seen.map((p) => p.bodyL), 0.15) - KEEP_X);
  const x1 = Math.min(1, quantile(seen.map((p) => p.bodyR), 0.85) + KEEP_X);
  const y0 = Math.max(0, quantile(seen.map((p) => p.t), 0.15) - KEEP_Y);
  const y1 = Math.min(1, quantile(seen.map((p) => p.b), 0.85) + KEEP_Y);
  // 省不出多少就别动，和原来的版面差一点点反而别扭
  if (x1 - x0 > 0.95) return { x: 0, y: y0, w: 1, h: y1 - y0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 某一页实际显示的范围：统一的裁法，再放宽到装得下这一页的内容和手写。没有超出来的，给回来的就是 common 本身。 */
export function pageBox(common: NRect, content: Content | null | undefined, first: boolean, extra?: { l: number; t: number; r: number; b: number }): NRect {
  if (content === null) return FULL;
  const [right, bottom] = [common.x + common.w, common.y + common.h];
  let [x0, y0, x1, y1] = [common.x, common.y, right, bottom];
  if (content) {
    const [l, r] = first ? [content.bodyL, content.bodyR] : [content.l, content.r];
    if (l < x0) x0 = Math.max(0, l - KEEP_X / 2);
    if (r > x1) x1 = Math.min(1, r + KEEP_X / 2);
    if (content.t < y0) y0 = Math.max(0, content.t - KEEP_Y / 2);
    if (content.b > y1) y1 = Math.min(1, content.b + KEEP_Y / 2);
  }
  if (extra) {
    x0 = Math.max(0, Math.min(x0, extra.l - 0.01));
    y0 = Math.max(0, Math.min(y0, extra.t - 0.01));
    x1 = Math.min(1, Math.max(x1, extra.r + 0.01));
    y1 = Math.min(1, Math.max(y1, extra.b + 0.01));
  }
  if (x0 === common.x && y0 === common.y && x1 === right && y1 === bottom) return common;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

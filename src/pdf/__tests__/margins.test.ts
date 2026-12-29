import { describe, expect, it } from 'vitest';
import { bothContents, commonBox, measureInk, pageBox, samplePages, type Content } from '../margins';

const W = 160;
const H = 207;
/** 在一张白纸上画几个黑块，量出内容范围 */
const page = (...blocks: [x0: number, y0: number, x1: number, y1: number][]) =>
  measureInk(W, H, (x, y) => blocks.some(([x0, y0, x1, y1]) => x >= x0 * W && x < x1 * W && y >= y0 * H && y < y1 * H));
const content = (l: number, t: number, r: number, b: number): Content => ({ l, t, r, b, bodyL: l, bodyR: r });

describe('裁页边', () => {
  it('量出正文的范围', () => {
    const c = page([0.18, 0.1, 0.82, 0.92])!;
    expect(c.l).toBeCloseTo(0.18, 1);
    expect(c.r).toBeCloseTo(0.82, 1);
    expect(c.bodyL).toBe(c.l);
  });

  it('arXiv 首页左边竖着的编号不算正文', () => {
    const c = page([0.03, 0.3, 0.055, 0.7], [0.18, 0.1, 0.82, 0.92])!;
    expect(c.l).toBeLessThan(0.04);
    expect(c.bodyL).toBeCloseTo(0.18, 1);
  });

  it('双栏之间的空白不会被当成孤条', () => {
    const c = page([0.08, 0.1, 0.48, 0.9], [0.52, 0.1, 0.92, 0.9])!;
    expect(c.bodyL).toBe(c.l);
    expect(c.bodyR).toBe(c.r);
  });

  it('空白页和满版的页量不出来', () => {
    expect(page()).toBeNull();
    expect(page([0, 0, 1, 1])).toBeNull();
  });

  it('整篇用同一种裁法，个别超宽的页不影响别的页', () => {
    const normal = Array.from({ length: 9 }, () => content(0.18, 0.08, 0.82, 0.94));
    const box = commonBox([...normal, content(0.04, 0.08, 0.96, 0.94)]);
    expect(box.x).toBeCloseTo(0.125, 2);
    expect(box.w).toBeCloseTo(0.75, 2);
  });

  it('扫描件和幻灯片不裁，本来就没多少白边的只裁上下', () => {
    expect(commonBox([null, null, content(0.2, 0.1, 0.8, 0.9)])).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(commonBox([content(0.05, 0.1, 0.95, 0.9)])).toMatchObject({ x: 0, w: 1 });
  });

  it('超出统一范围的内容和手写都会露出来', () => {
    const common = { x: 0.12, y: 0.05, w: 0.76, h: 0.9 };
    const wide = pageBox(common, content(0.03, 0.08, 0.97, 0.9), false);
    expect(wide.x).toBeLessThanOrEqual(0.03);
    expect(wide.x + wide.w).toBeGreaterThanOrEqual(0.97);
    const noted = pageBox(common, content(0.18, 0.1, 0.8, 0.9), false, { l: 0.02, t: 0.5, r: 0.08, b: 0.6 });
    expect(noted.x).toBeLessThanOrEqual(0.02);
    expect(noted.x + noted.w).toBeCloseTo(0.88, 5);
  });

  it('没有超出来的页，拿到的就是统一范围那个对象，页面不用跟着重画', () => {
    const common = { x: 0.12, y: 0.05, w: 0.76, h: 0.9 };
    expect(pageBox(common, content(0.18, 0.1, 0.82, 0.9), false)).toBe(common);
    expect(pageBox(common, undefined, false)).toBe(common);
  });

  it('译文排得比原文长，两边合起来都露得出来', () => {
    const common = { x: 0.12, y: 0.17, w: 0.76, h: 0.66 };
    const original = content(0.18, 0.2, 0.82, 0.8);
    const box = pageBox(common, bothContents(original, content(0.18, 0.2, 0.82, 0.93)), false);
    expect(box.y + box.h).toBeGreaterThanOrEqual(0.93);
    expect(box.y).toBe(common.y);
    // 还没有译文，或者还没量原文，就按有的那一边
    expect(bothContents(original, undefined)).toBe(original);
    expect(bothContents(undefined, original)).toBe(original);
    // 有一边说不清范围，整页都露出来
    expect(pageBox(common, bothContents(original, null), false)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('首页的编号条裁掉，别的页上同样位置的内容留着', () => {
    const common = { x: 0.12, y: 0.05, w: 0.76, h: 0.9 };
    const c = { l: 0.03, t: 0.1, r: 0.82, b: 0.9, bodyL: 0.18, bodyR: 0.82 };
    expect(pageBox(common, c, true).x).toBe(0.12);
    expect(pageBox(common, c, false).x).toBeLessThanOrEqual(0.03);
  });

  it('长文档抽样，首尾都看，不重复', () => {
    expect(samplePages(5)).toEqual([0, 1, 2, 3, 4]);
    const s = samplePages(400);
    expect(s).toHaveLength(8);
    expect(new Set(s).size).toBe(8);
    expect(s[0]).toBe(0);
    expect(s.at(-1)).toBe(399);
  });
});

import { ok, readable } from '../color';
import type { StyleDef } from '../types';

/** 留白：整个窗口一种底色，只有纸和正在用的东西是白的。没有线，没有阴影。 */
export const plain: StyleDef = {
  id: 'plain',
  name: '留白',
  desc: '整个窗口一种底色，只有纸是白的。没有线，也没有阴影。',
  layout: { nav: 'bar', dock: 'flat', bar: 'main', tools: 'bar', title: 'start', labels: 'icon', icons: 'line', pager: false, status: false, marks: 'fill' },
  accents: [
    { name: '墨蓝', h: 252, s: 1 },
    { name: '松绿', h: 160, s: 0.95 },
    { name: '葡萄', h: 305, s: 0.95 },
    { name: '胭脂', h: 12, s: 1.1 },
    { name: '赭石', h: 52, s: 1.05 },
    { name: '石墨', h: 250, s: 0.12 },
  ],
  tunes: { strength: true, base: true, top: true, corner: true },
  shape: {
    rCtl: 9, rBtn: 10, rField: 11, rRow: 9, rItem: 12, rBox: 16, rCard: 15, rDialog: 20, rPane: 16, rChip: 9, rCheck: 5, rSeg: 8, rPage: 3,
    hItem: 64, segX: 12, t1: 160, t2: 220, t3: 340,
    easeOut: 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
  colors: ({ dark, h, s, white, nh = h, nc = 0.0045 * s }) => {
    const n = (l: number, k = 1, a?: number) => ok(l, nc * k, nh, a);
    const t = (l: number, c: number, a?: number) => ok(l, c * Math.min(1, s + 0.2), nh, a);
    const a = (l: number, c: number, x?: number) => ok(l, c * s, h, x);
    if (dark) {
      const bg = n(20, 1.3);
      return {
        bg, bar: bg, side: bg, main: bg, panel: bg, desk: bg, pop: n(29, 1.5), field: n(27, 1.5),
        ink: t(89, 0.006), ink2: t(71, 0.008), ink3: t(53, 0.008),
        fill: n(26, 1.5), fill2: n(36, 2), hover: t(95, 0.01, 0.07),
        select: n(32, 2), selectInk: t(95, 0.004), accent: readable({ l: 79, c: 0.085 * s, h }, bg), primaryInk: a(22, 0.02),
        rule: n(26.5, 1.5), rule2: n(34, 1.6),
        scrim: 'rgba(0, 0, 0, 0.5)', invert: t(90, 0.004), invertInk: t(22, 0.01),
        paper: n(25.5, 1.3), paperInk: t(86, 0.004),
        shPop: '0 14px 40px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.06)', shDialog: '0 28px 80px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.06)',
      };
    }
    const bg = n(95.4);
    return {
      bg, bar: bg, side: bg, main: bg, panel: bg, desk: bg, pop: white, field: white,
      ink: t(28, 0.014), ink2: t(48, 0.014), ink3: t(66, 0.012),
      fill: n(91.2, 1.45), fill2: n(86, 2), hover: t(35, 0.02, 0.06),
      select: white, selectInk: t(28, 0.014), accent: readable({ l: 45, c: 0.105 * s, h }, bg), primaryInk: '#ffffff',
      rule: n(91, 1.5), rule2: n(90, 1.5),
      scrim: t(40, 0.01, 0.26), invert: t(30, 0.012), invertInk: '#ffffff',
      paper: '#ffffff', paperInk: '#1c1e1d',
      shPop: `0 12px 36px ${t(30, 0.02, 0.16)}, 0 0 0 1px ${t(30, 0.02, 0.05)}`, shDialog: `0 26px 70px ${t(30, 0.02, 0.24)}`,
    };
  },
};

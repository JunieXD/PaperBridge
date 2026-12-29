import { ok, readable } from '../color';
import type { StyleDef } from '../types';

/** 浮岛：论文铺满窗口，工具是半透明的小岛，浮在上面。 */
export const float: StyleDef = {
  id: 'float',
  name: '浮岛',
  desc: '论文铺满窗口，工具是半透明的小岛，浮在上面。',
  layout: { nav: 'bar', dock: 'float', bar: 'main', tools: 'strip', title: 'start', labels: 'icon', icons: 'line', pager: false, status: false, marks: 'fill' },
  accents: [
    { name: '湖水', h: 208, s: 1 },
    { name: '松绿', h: 160, s: 1 },
    { name: '丁香', h: 300, s: 0.95 },
    { name: '樱', h: 5, s: 0.95 },
    { name: '杏', h: 68, s: 1 },
    { name: '雾灰', h: 230, s: 0.22 },
  ],
  tunes: { strength: true, base: true, top: true, corner: true },
  shape: {
    rCtl: 12, rBtn: 12, rField: 13, rRow: 12, rItem: 14, rBox: 18, rCard: 18, rDialog: 26, rPane: 24, rChip: 10, rCheck: 6, rSeg: 11, rPage: 6,
    h: 34, hRow: 36, hItem: 66, hBar: 62, hTop: 62, hHead: 58,
    padTool: 8, padMain: 16, padDesk: 24, gap: 14,
    segPad: 3, askPad: '8px 14px', askR: '16px', askAlign: 'flex-end', askW: 500,
    t1: 180, t2: 260, t3: 420,
    easeOut: 'cubic-bezier(0.2, 1.1, 0.3, 1)', popFrom: 'scale(0.94)',
  },
  colors: ({ dark, h, s, nh = h, nc = 0.036 * s }) => {
    const n = (l: number, k = 1, a?: number) => ok(l, nc * k, nh, a);
    const t = (l: number, c: number, a?: number) => ok(l, c * Math.min(1, s + 0.2), nh, a);
    const a = (l: number, c: number, x?: number) => ok(l, c * s, h, x);
    if (dark) {
      const desk = n(17.5, 0.47);
      const select = a(41, 0.045);
      const solid = n(27, 0.44);
      return {
        bg: desk, desk, bar: n(31, 0.47, 0.86), side: n(27, 0.44, 0.88), main: n(27, 0.44, 0.88), panel: n(27, 0.44, 0.88), pop: n(31, 0.47, 0.95), field: t(90, 0.03, 0.08),
        ink: t(92, 0.008), ink2: t(76, 0.016), ink3: t(57, 0.018),
        fill: t(90, 0.03, 0.09), fill2: t(90, 0.03, 0.18), hover: t(90, 0.03, 0.09),
        select, selectInk: readable({ l: 95, c: 0.014 * s, h }, select, 7), accent: readable({ l: 81, c: 0.085 * s, h }, solid), primaryInk: a(23, 0.04),
        rule: t(90, 0.03, 0.1), rule2: t(90, 0.03, 0.12),
        askBg: select, askInk: readable({ l: 95, c: 0.014 * s, h }, select, 7),
        scrim: 'rgba(0, 0, 0, 0.5)', invert: t(92, 0.008), invertInk: t(24, 0.02),
        paper: n(23.5, 0.36), paperInk: t(86, 0.008),
        shPane: '0 12px 34px rgba(0, 0, 0, 0.36), inset 0 0 0 1px rgba(255, 255, 255, 0.06)', shPop: '0 16px 44px rgba(0, 0, 0, 0.5), inset 0 0 0 1px rgba(255, 255, 255, 0.08)', shDialog: '0 30px 80px rgba(0, 0, 0, 0.6), inset 0 0 0 1px rgba(255, 255, 255, 0.08)',
      };
    }
    const desk = n(86.5);
    const select = a(90.5, 0.036);
    return {
      bg: desk, desk, bar: n(99.4, 0.08, 0.86), side: n(99.2, 0.08, 0.9), main: n(99.2, 0.08, 0.9), panel: n(99.2, 0.08, 0.9), pop: n(99.3, 0.08, 0.96), field: t(55, 0.05, 0.1),
      ink: t(27, 0.022), ink2: t(45, 0.026), ink3: t(64, 0.024),
      fill: t(55, 0.05, 0.11), fill2: t(55, 0.05, 0.22), hover: t(45, 0.05, 0.09),
      select, selectInk: readable({ l: 30, c: 0.055 * s, h }, select, 7), accent: readable({ l: 46, c: 0.088 * s, h }, n(96, 0.3)), primaryInk: '#ffffff',
      rule: t(45, 0.04, 0.1), rule2: t(45, 0.04, 0.14),
      askBg: select, askInk: readable({ l: 30, c: 0.055 * s, h }, select, 7),
      scrim: t(50, 0.04, 0.34), invert: t(30, 0.03), invertInk: '#ffffff',
      paper: '#ffffff', paperInk: '#1b1e1f',
      shPage: `0 1px 2px ${t(35, 0.04, 0.08)}, 0 14px 40px ${t(35, 0.04, 0.12)}`,
      shPane: `0 1px 1px ${t(35, 0.04, 0.07)}, 0 10px 30px ${t(35, 0.05, 0.16)}`,
      shPop: `0 2px 4px ${t(35, 0.04, 0.08)}, 0 14px 40px ${t(35, 0.05, 0.24)}`,
      shDialog: `0 30px 80px ${t(35, 0.05, 0.34)}`,
    };
  },
};

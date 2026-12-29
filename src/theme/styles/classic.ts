import { ok, readable } from '../color';
import type { StyleDef } from '../types';

/** 原版：PaperBridge 一直以来的样子。冷灰外壳，白色内容区，蓝色主题色，细线分区。 */
export const classic: StyleDef = {
  id: 'classic',
  name: '原版',
  desc: '一直以来的样子：标签页，冷灰外壳，白色内容，细线分区。',
  layout: { nav: 'tabs', dock: 'flat', bar: 'full', tools: 'bar', title: 'start', labels: 'icon', icons: 'line', pager: false, status: false, marks: 'fill' },
  accents: [
    { name: '蓝', h: 263, s: 1 },
    { name: '青', h: 205, s: 0.62 },
    { name: '绿', h: 152, s: 0.66 },
    { name: '橙', h: 48, s: 0.78 },
    { name: '玫红', h: 6, s: 0.86 },
    { name: '紫', h: 298, s: 0.95 },
    { name: '石墨', h: 262, s: 0.12 },
  ],
  tunes: { strength: true, base: true, top: true, corner: true },
  shape: {
    rCtl: 6, rBtn: 6, rField: 7, rRow: 6, rItem: 0, rBox: 9, rCard: 10, rDialog: 14, rPane: 10, rChip: 6, rCheck: 4, rSeg: 5, rPage: 2,
    h: 30, hRow: 30, hItem: 38, hBar: 46, hTop: 40, hHead: 44,
    padBtn: 13, padTool: 6, padPane: 16, padMain: 14, padDesk: 18,
    icon: 17, iconW: 1.8, edgeW: 1, lineW: 1,
    fs1: 12, fs2: 13, fs3: 15, fs4: 18, fsTitle: 14, fsItem: 13.5, lead: 1.75, wItem: 500,
    segPad: 2, segX: 11, tabLine: 2, swW: 34, swH: 20, swDotOff: 14, swDotOn: 14,
    askPad: '8px 12px', askR: '9px', askAlign: 'flex-start', askW: 500,
    t1: 110, t2: 160, t3: 240,
  },
  colors: ({ dark, h, s, white, nh = 263, nc = 0.0075 }) => {
    const n = (l: number, k = 1, a?: number) => ok(l, nc * k, nh, a);
    const t = (l: number, c: number, a?: number) => ok(l, c, nh, a);
    const a = (l: number, c: number, x?: number) => ok(l, c * s, h, x);
    if (dark) {
      const main = n(25.6, 1.7);
      const select = a(35, 0.06);
      return {
        bg: n(23.2, 1.4), bar: main, side: n(23.2, 1.4), main, panel: main, desk: n(18.4, 0.95), pop: n(29, 1.9), field: n(21.6, 1.4),
        ink: t(93, 0.006), ink2: t(73, 0.017), ink3: t(57, 0.019),
        fill: n(30.4, 1.9), fill2: n(38, 2.1), hover: t(95, 0.01, 0.06),
        select, selectInk: readable({ l: 84, c: 0.085 * s, h }, select), accent: readable({ l: 70, c: 0.145 * s, h }, main), primary: readable({ l: 56, c: 0.18 * s, h }, '#ffffff'), primaryInk: '#ffffff',
        top: n(19.6, 1.15), topSelect: main, topSelectInk: t(94, 0.006), topLine: n(33, 2.2),
        line: n(33, 2.2), rule: n(30, 2), rule2: n(35.5, 2.2), edge: n(39, 2.4), second: n(29.5, 1.9),
        segOn: n(40, 2.3), segInk: t(95, 0.006), segShadow: '0 1px 2px rgba(0, 0, 0, 0.3)',
        askBg: select, askInk: t(95, 0.006), tabInk: readable({ l: 74, c: 0.14 * s, h }, main),
        scrim: 'rgba(0, 0, 0, 0.5)', invert: t(91, 0.006), invertInk: t(22, 0.012),
        paper: n(24.2, 1.5), paperInk: '#dde0e6',
        shPage: `0 2px 14px rgba(0, 0, 0, 0.45)`, shPop: `0 12px 32px rgba(0, 0, 0, 0.5), 0 0 0 1px ${n(39, 2.4)}`, shDialog: `0 28px 72px rgba(0, 0, 0, 0.6), 0 0 0 1px ${n(39, 2.4)}`,
        shField: `inset 0 0 0 1px ${n(38, 2.3)}`, shBox: `inset 0 0 0 1px ${n(40, 2.4)}`,
      };
    }
    const select = a(94.2, 0.032);
    return {
      bg: n(97.2, 0.45), bar: white, side: n(97.2, 0.45), main: white, panel: white, desk: n(91.4, 1), pop: white, field: white,
      ink: t(24.7, 0.0164), ink2: t(47.5, 0.026), ink3: t(63, 0.024),
      fill: n(95.4, 0.75), fill2: n(89.5, 1.35), hover: t(28, 0.04, 0.05),
      select, selectInk: readable({ l: 47, c: 0.2 * s, h }, select), accent: readable({ l: 54.6, c: 0.215 * s, h }, [white, n(97.2, 0.45)]), primaryInk: '#ffffff',
      top: n(94.4, 1), topSelect: white, topSelectInk: t(24.7, 0.0164), topLine: n(89.6, 1.35),
      line: n(90, 1.35), rule: n(94, 0.95), rule2: n(91.6, 1.15), edge: n(87, 1.55), second: white,
      segOn: white, segInk: t(24.7, 0.0164), segShadow: `0 1px 2px ${t(28, 0.04, 0.12)}, 0 0 0 1px ${t(28, 0.04, 0.05)}`,
      askBg: select, askInk: t(24.7, 0.0164), tabInk: readable({ l: 54.6, c: 0.215 * s, h }, white),
      scrim: t(28, 0.03, 0.36), invert: t(27, 0.018), invertInk: '#ffffff',
      paper: '#ffffff', paperInk: '#1c1e1d',
      shPage: `0 1px 2px ${t(28, 0.04, 0.07)}, 0 4px 16px ${t(28, 0.04, 0.08)}`,
      shPop: `0 1px 2px ${t(28, 0.04, 0.06)}, 0 10px 28px ${t(28, 0.04, 0.14)}, 0 0 0 1px ${t(28, 0.04, 0.09)}`,
      shDialog: `0 24px 64px ${t(28, 0.04, 0.26)}, 0 0 0 1px ${t(28, 0.04, 0.08)}`,
      shField: `inset 0 0 0 1px ${n(87, 1.55)}`, shBox: `inset 0 0 0 1px ${n(85.5, 1.6)}`,
    };
  },
};

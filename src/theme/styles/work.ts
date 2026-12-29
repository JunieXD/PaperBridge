import { ok, readable } from '../color';
import type { StyleDef } from '../types';

/** 工作台：多标签，间距小，一屏放得最多。顶上一条石墨色，下面全是浅色。 */
export const work: StyleDef = {
  id: 'work',
  name: '工作台',
  desc: '多标签，间距小，一屏放得最多。顶上一条深色，底部有状态栏。',
  layout: { nav: 'tabs', dock: 'flat', bar: 'main', tools: 'bar', title: 'start', labels: 'icon', icons: 'line', pager: false, status: true, marks: 'fill' },
  accents: [
    { name: '蓝', h: 258, s: 1 },
    { name: '青', h: 205, s: 0.8 },
    { name: '绿', h: 152, s: 0.85 },
    { name: '橙', h: 45, s: 1 },
    { name: '玫红', h: 5, s: 1.05 },
    { name: '紫', h: 295, s: 1 },
  ],
  tunes: { strength: true, base: true, top: true, corner: true },
  top: 'dark',
  shape: {
    rCtl: 5, rBtn: 6, rField: 6, rRow: 5, rItem: 0, rBox: 8, rCard: 9, rDialog: 12, rPane: 8, rChip: 5, rCheck: 4, rSeg: 4, rPage: 2,
    h: 28, hRow: 28, hItem: 34, hBar: 42, hTop: 40, hHead: 42,
    padBtn: 12, padTool: 6, padPane: 16, padMain: 12, padDesk: 16,
    icon: 16, iconW: 1.7, edgeW: 1, lineW: 1,
    fs1: 12, fs2: 13, fs3: 15, fs4: 17, fsTitle: 13.5, fsItem: 13, lead: 1.72,
    segPad: 2, segX: 11, tabLine: 2, swW: 32, swH: 18, swDotOff: 14, swDotOn: 14,
    askPad: '7px 11px', askR: '7px', askW: 600,
    t1: 70, t2: 100, t3: 160, popFrom: 'translateY(-2px)',
  },
  colors: ({ dark, h, s, white, nh = 255, nc = 0.006 }) => {
    const n = (l: number, k = 1, a?: number) => ok(l, nc * k, nh, a);
    const t = (l: number, c: number, a?: number) => ok(l, c, nh, a);
    if (dark) {
      const main = n(24, 1.35);
      const bar = n(25, 1.35);
      const select = ok(36, 0.06 * s, h);
      return {
        bg: n(22.4, 1.35), bar, side: n(22.4, 1.35), main, panel: main, desk: n(18, 1.15), pop: n(29.5, 1.5), field: n(21, 1.35),
        ink: t(89, 0.006), ink2: t(71, 0.011), ink3: t(53, 0.012),
        fill: n(29, 1.5), fill2: n(38, 1.65), hover: t(95, 0.01, 0.07),
        select, selectInk: readable({ l: 93, c: 0.03 * s, h }, select), accent: readable({ l: 74, c: 0.125 * s, h }, main), primaryInk: t(20, 0.02),
        line: n(32, 1.5), rule: n(28.5, 1.35), rule2: n(35, 1.5), edge: n(38, 1.65), second: n(30, 1.5),
        segOn: n(39, 1.65), segInk: t(93, 0.006), askBg: n(29, 1.5),
        scrim: 'rgba(0, 0, 0, 0.5)', invert: t(90, 0.005), invertInk: t(22, 0.01),
        paper: n(26, 1.15), paperInk: t(85, 0.005),
        shPage: `0 0 0 1px ${n(31, 1.35)}`, shPop: '0 12px 32px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.09)', shDialog: '0 26px 70px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.09)',
        shField: `inset 0 0 0 1px ${n(36, 1.65)}`, shBox: `inset 0 0 0 1px ${n(38, 1.65)}`,
      };
    }
    const bar = n(98.6, 0.35);
    const select = ok(92.6, 0.032 * s, h);
    return {
      bg: n(96.4, 0.5), bar, side: n(96.4, 0.5), main: white, panel: white, desk: n(90, 0.85), pop: white, field: white,
      ink: t(27, 0.012), ink2: t(48, 0.012), ink3: t(65, 0.012),
      fill: n(94.2, 0.7), fill2: n(88, 1.15), hover: t(35, 0.02, 0.055),
      select, selectInk: readable({ l: 37, c: 0.12 * s, h }, select), accent: readable({ l: 51, c: 0.15 * s, h }, [white, bar]), primaryInk: '#ffffff',
      line: n(88, 1), rule: n(93, 0.7), rule2: n(90.5, 0.85), edge: n(85, 1.15), second: white,
      segOn: white, segInk: t(27, 0.012), segShadow: `0 0 0 1px ${n(85, 1.15)}, 0 1px 1px ${t(30, 0.02, 0.07)}`, askBg: n(94.2, 0.7),
      scrim: t(35, 0.01, 0.32), invert: t(29, 0.012), invertInk: '#ffffff',
      paper: '#ffffff', paperInk: '#1a1c1f',
      shPage: `0 0 0 1px ${n(84, 1)}`, shPop: `0 8px 24px ${t(30, 0.02, 0.18)}, 0 0 0 1px ${t(30, 0.02, 0.1)}`, shDialog: `0 20px 56px ${t(30, 0.02, 0.3)}, 0 0 0 1px ${t(30, 0.02, 0.1)}`,
      shField: `inset 0 0 0 1px ${n(85, 1.15)}`, shBox: `inset 0 0 0 1px ${n(83, 1.3)}`,
    };
  },
};

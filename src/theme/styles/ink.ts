import type { StyleDef } from '../types';

/** 墨水屏：灰度屏上颜色分不开，所以只用黑白，高亮换成五种下划线。没有动画和阴影，按钮大，底部翻页。 */
export const ink: StyleDef = {
  id: 'ink',
  name: '墨水屏',
  desc: '纯黑白，没有动画，高亮换成下划线，底部翻页。适合文石这类设备。',
  layout: { nav: 'bar', dock: 'flat', bar: 'full', tools: 'bar', title: 'start', labels: 'icon', icons: 'line', pager: true, status: false, marks: 'line' },
  accents: [],
  tunes: { strength: false, base: false, top: false, corner: true },
  shape: {
    rCtl: 8, rBtn: 8, rField: 8, rRow: 8, rItem: 0, rBox: 10, rCard: 11, rDialog: 14, rPane: 0, rChip: 7, rCheck: 4, rSeg: 6, rPage: 0,
    h: 42, hRow: 42, hItem: 68, hBar: 62, hTop: 62, hHead: 58,
    padBtn: 18, padTool: 10, padMain: 24, padDesk: 0,
    icon: 21, iconW: 2.2, edgeW: 1.5, lineW: 2,
    fs1: 13.5, fs2: 15, fs3: 16.5, fs4: 21, fsTitle: 16, fsItem: 16, w: 500, w2: 600, w3: 700, wItem: 700,
    segPad: 0, tabLine: 4, swW: 44, swH: 26, swDotOff: 16, swDotOn: 18, swEdge: 1.5,
    askPad: '9px 14px', askR: '9px', askW: 700,
    t1: 0, t2: 0, t3: 0, popFrom: 'none',
  },
  colors: ({ dark }) => {
    const fg = dark ? '#ffffff' : '#000000';
    const bg = dark ? '#000000' : '#ffffff';
    const wash = (a: number) => (dark ? `rgba(255, 255, 255, ${a})` : `rgba(0, 0, 0, ${a})`);
    return {
      bg, bar: bg, side: bg, main: bg, panel: bg, desk: bg, pop: bg, field: bg,
      ink: fg, ink2: dark ? '#d4d4d4' : '#2e2e2e', ink3: dark ? '#aaaaaa' : '#555555',
      fill: bg, fill2: dark ? '#4a4a4a' : '#c9c9c9', hover: wash(dark ? 0.16 : 0.09), hoverOn: dark ? 'rgba(0, 0, 0, 0.2)' : 'rgba(255, 255, 255, 0.22)',
      select: fg, selectInk: bg, accent: fg, primaryInk: bg,
      line: fg, rule: fg, rule2: fg, edge: fg, chipLine: fg, segBg: 'transparent', segLine: fg, second: bg, askLine: fg,
      swOff: bg, swDot: fg, star: fg, selection: wash(0.25),
      dotRed: bg, dotOrange: bg, dotYellow: bg, dotGreen: bg, dotBlue: bg, dotPink: bg, dotPurple: bg,
      ok: fg, okBg: bg, warn: fg, warnBg: bg, err: fg, errBg: bg,
      scrim: dark ? 'rgba(0, 0, 0, 0.7)' : 'rgba(255, 255, 255, 0.7)', invert: fg, invertInk: bg,
      paper: bg, paperInk: fg,
      shPop: `0 0 0 2px ${fg}`, shDialog: `0 0 0 3px ${fg}`, shField: `inset 0 0 0 1.5px ${fg}`, shBox: `inset 0 0 0 2px ${fg}`,
    };
  },
};

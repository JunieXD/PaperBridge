import { ok, readable } from '../color';
import { SERIF } from '../defaults';
import type { StyleDef } from '../types';

/** 书卷：宋体，竹纸，花青。多标签页布局，阅读工具栏沿用原版排布，配线装书的文武线分隔。 */
export const book: StyleDef = {
  id: 'book',
  name: '书卷',
  desc: '宋体，竹纸色，多标签页布局。阅读工具栏沿用原版排布，配线装书文武线分隔。',
  layout: { nav: 'tabs', dock: 'flat', bar: 'full', tools: 'bar', title: 'start', labels: 'icon', icons: 'line', pager: false, status: false, marks: 'fill' },
  accents: [
    { name: '花青', h: 243, s: 1 },
    { name: '石绿', h: 172, s: 0.9 },
    { name: '胭脂', h: 14, s: 1.25 },
    { name: '赭石', h: 48, s: 1.1 },
    { name: '紫檀', h: 335, s: 0.9 },
    { name: '松烟', h: 85, s: 0.15 },
  ],
  tunes: { strength: true, base: true, top: true, corner: true },
  shape: {
    rCtl: 3, rBtn: 3, rField: 3, rRow: 3, rItem: 3, rBox: 4, rCard: 5, rDialog: 6, rPane: 4, rChip: 3, rCheck: 2, rSeg: 3, rPage: 0,
    hRow: 33, hItem: 64, hBar: 50, hTop: 42, hHead: 48,
    padTool: 9, padPane: 22, padMain: 24, padDesk: 20,
    iconW: 1.5, edgeW: 1, lineW: 1,
    fs3: 17, fs4: 23, fsTitle: 18, fsItem: 16, lead: 1.95, w2: 400, w3: 700, wItem: 700, fontUi: SERIF, fontHead: SERIF,
    segPad: 0, segGap: 4, segX: 9, tabLine: 2, askW: 700,
    t1: 180, t2: 240, t3: 380, ease: 'ease', easeOut: 'ease-out', popFrom: 'translateY(3px)',
  },
  colors: ({ dark, h, s, nh = 100, nc = 0.021 }) => {
    const n = (l: number, k = 1, a?: number) => ok(l, nc * k, nh, a);
    if (dark) {
      const bg = n(20.5, 0.48);
      const top = n(17.2, 0.44);
      const paper = n(24, 0.52);
      const accent = readable({ l: 79, c: 0.075 * s, h }, [bg, top]);
      return {
        bg, bar: bg, side: bg, main: bg, panel: bg, desk: bg, pop: n(28, 0.62), field: paper,
        ink: n(88, 0.95), ink2: n(72, 1.05), ink3: n(54, 1.05),
        fill: n(28, 0.62), fill2: n(38, 0.81), hover: n(90, 1.4, 0.07),
        select: n(31, 0.71), selectInk: n(93, 0.86), accent, primaryInk: n(22, 0.95),
        top, topSelect: bg, topSelectInk: accent, topLine: n(33, 0.67),
        line: n(33, 0.67), rule: n(30, 0.62), rule2: n(35, 0.67), edge: n(46, 0.86), chip: 'transparent', chipLine: n(39, 0.76), second: 'transparent',
        segBg: 'transparent', segOn: 'transparent', segInk: accent, tabInk: accent, swDot: paper,
        scrim: 'rgba(0, 0, 0, 0.5)', invert: n(88, 0.95), invertInk: n(22, 0.57),
        paper, paperInk: n(84, 0.86),
        shPage: `0 0 0 1px ${n(33, 0.67)}`, shPop: `0 12px 34px rgba(0, 0, 0, 0.5), 0 0 0 1px ${n(39, 0.76)}`, shDialog: `0 28px 70px rgba(0, 0, 0, 0.6), 0 0 0 1px ${n(39, 0.76)}`,
        shField: `inset 0 0 0 1px ${n(46, 0.86)}`, shBox: `inset 0 0 0 1px ${n(46, 0.86)}`,
      };
    }
    const bg = n(95.2);
    const top = n(91.8, 1.2);
    const accent = readable({ l: 41, c: 0.085 * s, h }, [bg, top]);
    return {
      bg, bar: bg, side: bg, main: bg, panel: bg, desk: bg, pop: n(98, 0.62), field: n(97.8, 0.62),
      ink: ok(26, 0.014, 80), ink2: ok(45, 0.022, 85), ink3: n(62, 1.33),
      fill: n(91, 1.24), fill2: n(85, 1.43), hover: n(40, 1.9, 0.07),
      select: n(90.4, 1.33), selectInk: ok(24, 0.014, 80), accent, primaryInk: '#ffffff',
      top, topSelect: bg, topSelectInk: accent, topLine: n(84, 1.33),
      line: n(84, 1.33), rule: n(87, 1.24), rule2: n(86, 1.29), edge: n(72, 1.43), chip: 'transparent', chipLine: n(80, 1.43), second: 'transparent',
      segBg: 'transparent', segOn: 'transparent', segInk: accent, tabInk: accent, swDot: n(98, 0.52),
      scrim: n(45, 1.43, 0.3), invert: ok(30, 0.016, 80), invertInk: n(97, 0.57),
      paper: n(98, 0.52), paperInk: ok(24, 0.012, 80),
      shPage: `0 0 0 1px ${n(84, 1.33)}`, shPop: `0 8px 26px ${n(40, 1.9, 0.2)}, 0 0 0 1px ${n(80, 1.43)}`, shDialog: `0 24px 60px ${n(40, 1.9, 0.3)}, 0 0 0 1px ${n(80, 1.43)}`,
      shField: `inset 0 0 0 1px ${n(72, 1.43)}`, shBox: `inset 0 0 0 1px ${n(72, 1.43)}`,
    };
  },
};

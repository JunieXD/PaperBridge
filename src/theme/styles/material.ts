import { fade } from '../color';
import type { MaterialRole, MaterialRoles, StyleDef } from '../types';

const ROLES: MaterialRole[] = ['p', 'op', 'pc', 'opc', 'sc', 'osc', 'tc', 'otc', 's', 's0', 's1', 's2', 's3', 's4', 'on', 'onv', 'o', 'ov', 'is', 'ios', 'e', 'ec'];
/** 底色只换这些，强调色不动 */
const NEUTRAL: MaterialRole[] = ['s', 's0', 's1', 's2', 's3', 's4', 'on', 'onv', 'o', 'ov', 'is', 'ios'];

let table: Record<string, [string, string]> | null = null;

/** 36 个色相的配色表，用到 Material 时才下载。 */
export async function loadMaterial(): Promise<void> {
  table ??= (await import('./material.palettes.json')).default as unknown as Record<string, [string, string]>;
}

export const materialReady = () => table !== null;

export function materialRoles(h: number, dark: boolean, neutralHue?: number): MaterialRoles {
  if (!table) throw new Error('loadMaterial() 还没完成');
  const row = (hue: number) => table![String((Math.round(hue / 10) % 36) * 10)][dark ? 1 : 0];
  const pick = (hex: string, role: MaterialRole) => `#${hex.slice(ROLES.indexOf(role) * 6, ROLES.indexOf(role) * 6 + 6)}`;
  const main = row(h);
  const neutral = neutralHue === undefined ? main : row(neutralHue);
  return Object.fromEntries(ROLES.map((r) => [r, pick(NEUTRAL.includes(r) ? neutral : main, r)])) as MaterialRoles;
}

/** Material：颜色全部来自 Material 3 的算法，由一个主题色算出。 */
export const material: StyleDef = {
  id: 'material',
  name: 'Material',
  desc: 'Google 的 Material 3。左侧导航，圆角分区，整套颜色由一个主题色算出来。',
  layout: { nav: 'rail', dock: 'pane', bar: 'main', tools: 'strip', title: 'start', labels: 'icon', icons: 'material', pager: false, status: false, marks: 'fill' },
  accents: [
    { name: '蓝', h: 270, s: 1 },
    { name: '青', h: 200, s: 1 },
    { name: '绿', h: 140, s: 1 },
    { name: '橙', h: 50, s: 1 },
    { name: '粉', h: 0, s: 1 },
    { name: '紫', h: 300, s: 1 },
  ],
  tunes: { strength: false, base: true, top: true, corner: true },
  shape: {
    rCtl: 99, rBtn: 99, rField: 14, rRow: 99, rItem: 16, rBox: 26, rCard: 16, rDialog: 28, rPane: 24, rChip: 9, rCheck: 3, rSeg: 0, rPage: 4,
    h: 40, hRow: 44, hItem: 72, hBar: 68, hTop: 68, hHead: 60,
    padBtn: 22, padTool: 10, padMain: 20, padDesk: 20, gap: 16,
    icon: 20, edgeW: 1,
    fs4: 22, fsTitle: 16, fsItem: 16, w3: 500, fontUi: `'Roboto Variable', Roboto, 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei UI', 'Microsoft YaHei', sans-serif`, fontHead: `'Roboto Variable', Roboto, 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei UI', 'Microsoft YaHei', sans-serif`,
    segPad: 0, segX: 15, tabLine: 3, swW: 46, swH: 28, swDotOff: 14, swDotOn: 20, swEdge: 2,
    askPad: '9px 16px', askR: '20px 20px 4px 20px', askAlign: 'flex-end', askW: 400,
    t1: 150, t2: 250, t3: 400, ease: 'cubic-bezier(0.2, 0, 0, 1)', easeOut: 'cubic-bezier(0.05, 0.7, 0.1, 1)', popFrom: 'scaleY(0.86)',
  },
  colors: ({ dark, material: m }) => {
    if (!m) throw new Error('Material 需要先算好颜色角色');
    const shared = {
      ink: m.on, ink2: m.onv, ink3: m.o, fill: m.s3, fill2: m.s4,
      hover: fade(m.on, 0.08), hoverOn: fade(m.op, 0.1),
      select: m.sc, selectInk: m.osc, accent: m.p, primaryInk: m.op, second: m.sc, secondInk: m.osc,
      chip: 'transparent', chipLine: m.ov, edge: 'transparent', rule: m.ov, rule2: m.ov,
      segBg: 'transparent', segLine: m.o, tabInk: m.p, swOff: m.s4, swDot: m.o, askBg: m.sc, askInk: m.osc,
      invert: m.is, invertInk: m.ios, err: m.e, errBg: m.ec,
    };
    if (dark) {
      return {
        ...shared, bg: m.s1, bar: m.s1, side: m.s1, main: m.s2, panel: m.s2, desk: m.s0, pop: m.s3, field: m.s4,
        scrim: 'rgba(0, 0, 0, 0.5)', paper: m.s3, paperInk: '#dddde3',
        shPop: '0 1px 2px rgba(0, 0, 0, 0.4), 0 4px 14px 3px rgba(0, 0, 0, 0.3)', shDialog: '0 6px 10px rgba(0, 0, 0, 0.4), 0 14px 36px 8px rgba(0, 0, 0, 0.3)',
      };
    }
    return {
      ...shared, bg: m.s2, bar: m.s2, side: m.s2, main: m.s, panel: m.s, desk: m.s4, pop: m.s1, field: m.s3,
      scrim: 'rgba(0, 0, 0, 0.32)', paper: '#ffffff', paperInk: '#1b1b1f',
      shPage: '0 1px 2px rgba(0, 0, 0, 0.14), 0 1px 4px rgba(0, 0, 0, 0.08)', shPop: '0 1px 2px rgba(0, 0, 0, 0.24), 0 3px 9px 2px rgba(0, 0, 0, 0.12)', shDialog: '0 4px 6px rgba(0, 0, 0, 0.14), 0 10px 30px 6px rgba(0, 0, 0, 0.12)',
    };
  },
};

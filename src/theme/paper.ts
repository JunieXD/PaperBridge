import { fromHex, ok, readable } from './color';
import type { Look, PaperId } from './look';
import type { Colors } from './types';

export interface Paper {
  color: string;
  ink: string;
  dark: boolean;
}

const FIXED: Record<Exclude<PaperId, 'auto' | 'custom'>, Paper> = {
  original: { color: '#ffffff', ink: '#1c1e1d', dark: false },
  parchment: { color: '#f5ecd6', ink: '#2c2517', dark: false },
  green: { color: '#d3e6d0', ink: '#1b2a1f', dark: false },
  dim: { color: '#e4e4e0', ink: '#222423', dark: false },
  dark: { color: '#212427', ink: '#cdd0d3', dark: true },
};

/** 深浅超过 60 就是深色纸。中间那段颜色和字分不开，直接跳过。 */
export const DARK_FROM = 60;

export function customPaper({ h, depth }: Look['paper']): Paper {
  if (depth > DARK_FROM) {
    const t = (depth - DARK_FROM) / (100 - DARK_FROM);
    return { color: ok(31 - t * 17, 0.012, h), ink: ok(85, 0.01, h), dark: true };
  }
  const t = depth / DARK_FROM;
  return { color: ok(99.4 - t * 15, 0.004 + t * 0.045, h), ink: ok(24, 0.015, h), dark: false };
}

export function namedPaper(id: Exclude<PaperId, 'auto'>, custom: Look['paper']): Paper {
  // 纸色会同步。别的设备上新版本多出来的纸色，这里不认得就当白纸
  return id === 'custom' ? customPaper(custom) : (FIXED[id] ?? FIXED.original);
}

export function resolvePaper(id: PaperId, custom: Look['paper'], colors: Colors, dark: boolean): Paper {
  return id === 'auto' ? { color: colors.paper, ink: colors.paperInk, dark } : namedPaper(id, custom);
}

/** 高亮是半透明的一层，落在哪种颜色的纸上都协调；深色纸上要另一组。 */
const MARKS = {
  light: { yellow: 'rgba(255, 205, 0, 0.42)', green: 'rgba(56, 196, 108, 0.3)', blue: 'rgba(60, 150, 255, 0.26)', pink: 'rgba(255, 88, 150, 0.26)', purple: 'rgba(146, 98, 255, 0.24)' },
  dark: { yellow: 'rgba(236, 184, 20, 0.34)', green: 'rgba(48, 190, 108, 0.34)', blue: 'rgba(66, 148, 250, 0.38)', pink: 'rgba(240, 88, 148, 0.36)', purple: 'rgba(150, 110, 250, 0.4)' },
};

const level = (hex: string) => [1, 3, 5].reduce((sum, i) => sum + parseInt(hex.slice(i, i + 2), 16), 0) / 765;

/**
 * PDF 画出来永远是白底黑字，换纸色靠混合：
 * 浅色纸用正片叠底，白的变成纸色，黑的不变；深色纸先反相再滤色，黑底变成纸色，字变成浅色。
 */
export function paperVars(p: Paper, gray: boolean): Record<string, string> {
  const mark = MARKS[p.dark ? 'dark' : 'light'];
  const filters: string[] = [];
  if (gray) filters.push('grayscale(1)');
  if (p.dark) {
    const [ink, paper] = [level(p.ink), level(p.color)];
    const strength = 1 - (1 - ink) / (1 - paper);
    filters.push('invert(1)', gray ? '' : 'hue-rotate(180deg)', `brightness(${strength.toFixed(3)})`);
  } else if (gray) filters.push('contrast(1.15)');
  const white = !p.dark && p.color === '#ffffff';
  const pale = fromHex(p.color);
  return {
    '--paper': p.color,
    '--paper-ink': p.ink,
    '--paper-ink-2': readable({ l: p.dark ? 68 : 46, c: 0.012, h: pale.h }, p.color),
    '--paper-rule': ok(p.dark ? pale.l + 7 : pale.l - 5, Math.max(pale.c, 0.004), pale.h),
    '--page-filter': filters.filter(Boolean).join(' ') || 'none',
    '--page-blend': p.dark ? 'screen' : white ? 'normal' : 'multiply',
    '--page-opacity': p.dark || white ? '1' : '0.92',
    '--layer-blend': p.dark ? 'screen' : 'multiply',
    '--mark-yellow': mark.yellow,
    '--mark-green': mark.green,
    '--mark-blue': mark.blue,
    '--mark-pink': mark.pink,
    '--mark-purple': mark.purple,
    '--hit': p.dark ? 'rgba(250, 190, 40, 0.42)' : 'rgba(250, 190, 21, 0.45)',
    '--hit-on': p.dark ? 'rgba(249, 125, 40, 0.62)' : 'rgba(249, 115, 22, 0.55)',
  };
}

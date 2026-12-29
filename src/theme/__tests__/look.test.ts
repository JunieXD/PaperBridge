import { beforeAll, describe, expect, it } from 'vitest';
import { useSettings } from '../../store/settings';
import { DEFAULT_LOOK, PAPERS, readLook, type Look, type PaperId } from '../look';
import { namedPaper } from '../paper';
import { resolveTheme } from '../resolve';
import { loadMaterial } from '../styles/material';
import { STYLE_IDS } from '../types';

beforeAll(loadMaterial);

const env = { systemDark: false, touch: false, reducedMotion: false };
const themeOf = (look: Partial<Look>, mode: 'light' | 'dark', paper: PaperId = 'auto') => resolveTheme({ mode, paper, readSize: 15, look: { ...DEFAULT_LOOK, ...look } }, env);

describe('外来的外观设置', () => {
  it('空的、残缺的、乱写的都读得出能用的', () => {
    for (const raw of [null, undefined, 0, '', 'classic', [], {}, { style: '没有这种' }, { tunes: null, paper: 'x', uiScale: 99, corner: -3, readLead: 'a' }]) {
      const look = readLook(raw);
      expect(STYLE_IDS).toContain(look.style);
      expect(look.uiScale).toBeLessThanOrEqual(1.4);
      expect(look.corner).toBeGreaterThanOrEqual(0);
      expect(() => themeOf(look, 'light')).not.toThrow();
    }
  });

  it('从哪个入口写进设置都要过这一关', () => {
    const { set } = useSettings.getState();
    set({ look: null as unknown as Look });
    expect(useSettings.getState().look).toEqual(DEFAULT_LOOK);
    set({ look: { style: 'book', uiScale: 9 } as Look });
    expect(useSettings.getState().look).toMatchObject({ style: 'book', uiScale: 1.4 });
    // 没带外观的，不动现在的
    set({ readerFontSize: 17 });
    expect(useSettings.getState().look.style).toBe('book');
    set({ look: DEFAULT_LOOK, readerFontSize: 15 });
  });

  it('别的设备同步来的、这一版不认得的纸色当白纸', () => {
    expect(namedPaper('以后才有的' as Exclude<PaperId, 'auto'>, DEFAULT_LOOK.paper)).toEqual(namedPaper('original', DEFAULT_LOOK.paper));
  });
});

describe('阅读界面跟着纸色走', () => {
  it('深色界面里，纸再浅周围也不亮；浅色界面里，深色纸让周围变深', () => {
    for (const { id } of PAPERS.filter((p) => p.id !== 'auto')) {
      expect(themeOf({}, 'dark', id).reader?.dark, id).toBe(true);
      expect(themeOf({}, 'light', id).reader?.dark, id).toBe(id === 'dark');
    }
  });
});

it('交给外壳的顶栏色和底色总是 #rrggbb', () => {
  const hex = /^#[0-9a-f]{6}$/;
  for (const style of STYLE_IDS) {
    for (const mode of ['light', 'dark'] as const) {
      for (const tune of [{}, { top: 'accent' }, { top: { l: 40, c: 0.1, h: 20 }, base: { h: 90, c: 0.05 } }] as const) {
        const t = themeOf({ style, tunes: { [style]: tune } }, mode);
        expect(t.chrome, `${style} ${mode}`).toMatch(hex);
        expect(t.vars['--bg'], `${style} ${mode}`).toMatch(hex);
      }
    }
  }
});

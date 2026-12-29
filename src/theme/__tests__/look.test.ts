import { beforeAll, describe, expect, it } from 'vitest';
import { useSettings } from '../../store/settings';
import { DEFAULT_LOOK, PAPERS, readLook, sanitizeFontName, type Look, type PaperId } from '../look';
import { namedPaper } from '../paper';
import { previewVars, resolveTheme } from '../resolve';
import { STYLES } from '../styles';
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

describe('每个主题的独立界面字体', () => {
  it('不同风格互不影响，且自动跟随或被译文字体覆盖', () => {
    const tunes = {
      book: { font: 'sans' as const },
      classic: { font: 'kai' as const },
      ink: { font: { custom: 'LXGW WenKai' } },
    };
    const bookTheme = themeOf({ style: 'book', tunes }, 'light');
    expect(bookTheme.vars['--font-ui']).toContain('PingFang SC');
    expect(bookTheme.vars['--font-head']).toBe(bookTheme.vars['--font-ui']);
    expect(bookTheme.vars['--font-read']).toBe(bookTheme.vars['--font-ui']);

    const classicTheme = themeOf({ style: 'classic', tunes, readFont: 'serif' }, 'light');
    expect(classicTheme.vars['--font-ui']).toContain('Kaiti SC');
    expect(classicTheme.vars['--font-read']).toContain('Songti SC');

    const inkTheme = themeOf({ style: 'ink', tunes }, 'light');
    expect(inkTheme.vars['--font-ui'].startsWith("'LXGW WenKai', ")).toBe(true);
    expect(inkTheme.vars['--font-head']).toBe(inkTheme.vars['--font-ui']);

    const preview = previewVars('classic', { mode: 'light', paper: 'auto', readSize: 15, look: { ...DEFAULT_LOOK, style: 'book', tunes } }, env);
    expect(preview['--font-ui']).toContain('Kaiti SC');
  });

  it('过滤危险字符，拒绝非法预设和空自定义名', () => {
    expect(sanitizeFontName(`"LXGW; {}()/*<>@:\nWenKai"， 'PingFang SC', a, b, c, d`)).toBe('LXGW WenKai, PingFang SC, a, b');
    const look = readLook({
      tunes: {
        book: { font: { custom: ';{}()/*' } },
        classic: { font: 'comic' },
        plain: { font: { custom: 'Inter;background:red' } },
      },
    });
    expect(look.tunes.book?.font).toBeUndefined();
    expect(look.tunes.classic?.font).toBeUndefined();
    expect(look.tunes.plain?.font).toEqual({ custom: 'Interbackgroundred' });
  });
});

it('书卷风格的阅读顶栏排布沿用原版', () => {
  expect(STYLES.book.layout.nav).toBe(STYLES.classic.layout.nav);
  expect(STYLES.book.layout.labels).toBe(STYLES.classic.layout.labels);
  expect(STYLES.book.layout.title).toBe(STYLES.classic.layout.title);
});

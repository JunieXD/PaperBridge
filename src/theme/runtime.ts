import { flushSync } from 'react-dom';
import { create } from 'zustand';
import { desktop, type ShellColors } from '../lib/desktop';
import { useSettings, type Settings } from '../store/settings';
import { toast } from '../ui/feedback';
import { contrast } from './color';
import { DEFAULT_LOOK } from './look';
import { isDark, resolveTheme, type Env, type Theme, type ThemeInput, type Vars } from './resolve';
import { loadMaterial, materialReady } from './styles/material';
import { loadMaterialIcons, materialIcons } from '../ui/iconSet';
import type { StyleId } from './types';

const SHEET_ID = 'pb-theme';
/** index.html 里的脚本在界面出来之前先用它上色，刷新时不闪 */
const BOOT_KEY = 'paperbridge-boot';

const QUERIES = {
  systemDark: '(prefers-color-scheme: dark)',
  touch: '(pointer: coarse)',
  reducedMotion: '(prefers-reduced-motion: reduce)',
} as const;

export function readEnv(): Env {
  const is = (q: string) => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches;
  return { systemDark: is(QUERIES.systemDark), touch: is(QUERIES.touch), reducedMotion: is(QUERIES.reducedMotion) };
}

export const themeInput = (s: Pick<Settings, 'theme' | 'pdfTheme' | 'readerFontSize' | 'look'>): ThemeInput => ({
  mode: s.theme,
  paper: s.pdfTheme,
  readSize: s.readerFontSize,
  look: s.look,
});

/** 当前主题。界面里和布局、图标、动画有关的判断都从这里读，颜色和尺寸走 CSS 变量。 */
export const useTheme = create<Theme>()(() =>
  resolveTheme({ mode: 'light', paper: 'auto', readSize: 15, look: DEFAULT_LOOK }, { systemDark: false, touch: false, reducedMotion: false }),
);

const rule = (selector: string, dark: boolean, vars: Vars) =>
  `${selector}{color-scheme:${dark ? 'dark' : 'light'};${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';')}}`;

const cssOf = (t: Theme) => rule(':root', t.dark, t.vars) + (t.reader ? rule('[data-scope=reader]', t.reader.dark, t.reader.vars) : '');

function attrsOf(t: Theme): Record<string, string> {
  const { nav, dock, bar, tools, labels, icons, marks } = t.layout;
  return {
    'data-style': t.style,
    'data-mode': t.dark ? 'dark' : 'light',
    'data-paper': t.paperDark ? 'dark' : 'light',
    'data-nav': nav,
    'data-dock': dock,
    'data-bar': bar,
    'data-tools': tools,
    'data-labels': labels,
    'data-icons': icons,
    'data-marks': marks,
  };
}

const shellColors = (t: Theme): ShellColors => ({ dark: contrast(t.chrome, '#ffffff') > 4.5, chrome: t.chrome, surface: t.vars['--bg'] });

function paint(t: Theme) {
  const root = document.documentElement;
  let sheet = document.getElementById(SHEET_ID);
  if (!sheet) {
    sheet = document.createElement('style');
    sheet.id = SHEET_ID;
    document.head.append(sheet);
  }
  sheet.textContent = cssOf(t);
  for (const [k, v] of Object.entries(attrsOf(t))) root.setAttribute(k, v);
  desktop()?.setShellColors?.(shellColors(t));
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    m.removeAttribute('media');
    m.content = t.chrome;
  });
}

/** 记下浅色和深色两套，下次启动按那时系统的明暗挑。不跟随系统的，两套一样 */
function remember(input: ThemeInput, env: Env) {
  const [light, dark] = [false, true].map((systemDark) => resolveTheme(input, { ...env, systemDark }));
  desktop()?.rememberShellColors?.({ light: shellColors(light), dark: shellColors(dark) });
  const shot = (t: Theme) => ({ css: cssOf(t), attrs: attrsOf(t) });
  try {
    localStorage.setItem(BOOT_KEY, JSON.stringify(input.mode === 'system' ? { light: shot(light), dark: shot(dark) } : { any: shot(light) }));
  } catch {
    /* 存不下就算了，只是刷新时会闪一下 */
  }
}

let rememberTimer: ReturnType<typeof setTimeout> | undefined;

/** Material 的配色表和图标，用到才下载。下载不到返回 false */
const materialAssets = () => (materialReady() && materialIcons() ? true : Promise.all([loadMaterial(), loadMaterialIcons()]).then(() => true, () => false));

const missing = () => toast('Material 的颜色和图标没下载下来，检查网络再试', 'err');

let picked = 0;

/** 换风格。等下载的时候又点了别的，就按后点的来 */
export async function pickStyle(style: StyleId) {
  const turn = ++picked;
  const ok = style !== 'material' || (await materialAssets());
  if (turn !== picked) return;
  if (ok) useSettings.getState().setLook({ style });
  else missing();
}

let latest = 0;

async function update(first = false) {
  // 要等下载，又要等浏览器排到过渡，中间可能又换了一次：只有最后一次算数
  const turn = ++latest;
  if (useSettings.getState().look.style === 'material' && !(materialReady() && materialIcons())) {
    const ok = await materialAssets();
    if (turn !== latest) return;
    if (!ok) {
      missing();
      useSettings.getState().setLook({ style: useTheme.getState().style });
      return;
    }
  }
  const next = resolveTheme(themeInput(useSettings.getState()), readEnv());
  const prev = useTheme.getState();
  const commit = () => {
    if (turn !== latest) return;
    paint(next);
    useTheme.setState(next, true);
  };
  const swapped = prev.style !== next.style || prev.dark !== next.dark || prev.vars['--paper'] !== next.vars['--paper'];
  if (!first && swapped && next.animated && document.visibilityState === 'visible' && document.startViewTransition) {
    // 连着换两次时，前一次的过渡会被跳过，它的 ready 会报 AbortError，这是正常的
    document.startViewTransition(() => flushSync(commit)).ready.catch(() => {});
  } else {
    commit();
  }
  clearTimeout(rememberTimer);
  rememberTimer = setTimeout(() => remember(themeInput(useSettings.getState()), readEnv()), 400);
}

/** 渲染界面之前调用一次。之后设置或系统的明暗一变，主题自己跟着换。 */
export function startTheme(): Promise<void> {
  useSettings.subscribe((s, p) => {
    if (s.look !== p.look || s.theme !== p.theme || s.pdfTheme !== p.pdfTheme || s.readerFontSize !== p.readerFontSize) void update();
  });
  for (const q of Object.values(QUERIES)) window.matchMedia?.(q).addEventListener?.('change', () => void update());
  return update(true);
}

/** 浅色和深色来回切。跟随系统时，切到和现在看到的相反的那个。 */
export function toggleMode() {
  const s = useSettings.getState();
  s.set({ theme: isDark(s.theme, readEnv().systemDark) ? 'light' : 'dark' });
}

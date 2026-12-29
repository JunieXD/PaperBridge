import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LOOK } from '../look';
import { resolveTheme } from '../resolve';
import { loadMaterial } from '../styles/material';
import { STYLE_IDS } from '../types';

const SRC = join(import.meta.dirname, '..', '..');
const files = (dir: string, ext: RegExp): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : files(p, ext);
    return ext.test(e.name) ? [p] : [];
  });
const read = (p: string) => ({ name: relative(SRC, p), text: readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')) });
const where = (f: { name: string; text: string }, index: number) => `${f.name}:${f.text.slice(0, index).split('\n').length}`;

const css = [...files(join(SRC, 'styles'), /\.css$/), join(SRC, 'theme', 'css', 'styles.css')].map(read);
const tsx = files(join(SRC, 'components'), /\.tsx$/).concat(files(join(SRC, 'ui'), /\.tsx$/)).map(read);

const env = { systemDark: false, touch: false, reducedMotion: false };
let tokens: string[] = [];
beforeAll(async () => {
  await loadMaterial();
  tokens = Object.keys(resolveTheme({ mode: 'light', paper: 'auto', readSize: 15, look: DEFAULT_LOOK }, env).vars);
});

/** 写在样式表里或者由组件写在元素上的变量（把手位置、栏宽这些），不是主题的 */
const localVars = () =>
  new Set([
    ...css.flatMap((f) => [...f.text.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1])),
    ...tsx.concat(files(join(SRC, 'ui'), /\.ts$/).map(read)).flatMap((f) => [...f.text.matchAll(/['"](--[\w-]+)['"]/g)].map((m) => m[1])),
  ]);

describe('样式只用主题变量', () => {
  it('每种风格给出的变量完全一样', () => {
    for (const style of STYLE_IDS) {
      for (const mode of ['light', 'dark'] as const) {
        const vars = resolveTheme({ mode, paper: 'auto', readSize: 15, look: { ...DEFAULT_LOOK, style } }, env).vars;
        expect(Object.keys(vars).sort(), `${style} ${mode}`).toEqual([...tokens].sort());
        for (const [k, v] of Object.entries(vars)) expect(v, `${style} ${mode} ${k}`).toMatch(/^(?!.*(undefined|NaN)).+$/);
      }
    }
  });

  it('用到的变量都有定义', () => {
    const known = new Set([...tokens, ...localVars()]);
    const missing = css.flatMap((f) => [...f.text.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)].filter((m) => !m[2] && !known.has(m[1])).map((m) => `${where(f, m.index)} ${m[1]}`));
    expect(missing).toEqual([]);
  });

  it('组件自己的变量不和主题变量重名', () => {
    const zone = css.find((f) => f.name.endsWith('shell.css'))!;
    const from = zone.text.indexOf('.zone-top {');
    // 顶栏、选中的行、弹层这几处是有意把主题变量换一组，只在样式表里换
    const inTsx = tsx.flatMap((f) => [...f.text.matchAll(/['"](--[\w-]+)['"]\s*:/g)].map((m) => ({ at: where(f, m.index), name: m[1] })));
    expect(inTsx.filter((v) => tokens.includes(v.name)).map((v) => `${v.at} ${v.name}`)).toEqual([]);
    expect(from).toBeGreaterThan(0);
  });

  it('样式表里不写死颜色', () => {
    const bad = css.flatMap((f) =>
      [...f.text.matchAll(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(|(?<=[:,\s])(?:white|black|red|blue|green|gray|grey|yellow|orange|purple)(?=[;,\s)])/gi)]
        // 遮罩渐变里的 #000 是“显示”的意思，不是颜色
        .filter((m) => !/mask-image[^;]*$/.test(f.text.slice(0, m.index)))
        .map((m) => `${where(f, m.index)} ${m[0]}`),
    );
    expect(bad).toEqual([]);
  });

  it('组件里不写死颜色和字号', () => {
    // 笔迹和标注框的颜色是内容，存在笔记里，不跟着主题变
    const allowed = /ink\.ts|chatImage\.ts/;
    const bad = tsx
      .filter((f) => !allowed.test(f.name))
      .flatMap((f) =>
        [...f.text.matchAll(/style=\{\{([^}]*)\}/g)]
          .filter((m) => /\b(color|background\w*|fontSize|fontWeight|padding\w*|margin\w*|border\w*|gap|lineHeight|boxShadow|opacity)\s*:\s*['"\d]/.test(m[1]))
          .map((m) => `${where(f, m.index)} ${m[1].trim()}`),
      );
    expect(bad).toEqual([]);
  });

  it('字号、圆角和动画时间都取自主题', () => {
    const ok = {
      // 相对外层的比例可以；直接写像素的只有：手机输入框（小于 16px 点了会放大页面）、侧边导航的小字、样张、墨水屏色块里的字
      'font-size': (v: string) => /var\(|^inherit$|^[\d.]+em$/.test(v) || ['12px', '15px', '16px', '18px'].includes(v),
      'border-radius': (v: string) => /var\(|^inherit$/.test(v) || v.split(/\s+/).every((x) => ['0', '50%', '99px'].includes(x) || parseFloat(x) <= 4),
      transition: (v: string) => !/\b[1-9][\d.]*m?s\b/.test(v),
    };
    const bad = css.flatMap((f) =>
      [...f.text.matchAll(/(?<=[\s{;])(font-size|border-radius|transition)\s*:\s*([^;}]+)/g)].filter((m) => !ok[m[1] as keyof typeof ok](m[2].trim())).map((m) => `${where(f, m.index)} ${m[0].trim()}`),
    );
    expect(bad).toEqual([]);
  });

  it('主题给的变量都有用处', () => {
    const all = css.map((f) => f.text).join('\n') + tsx.map((f) => f.text).join('\n') + files(join(SRC, 'theme'), /\.ts$/).map((p) => readFileSync(p, 'utf8')).join('\n');
    const boot = readFileSync(join(SRC, '..', 'index.html'), 'utf8');
    expect(tokens.filter((t) => !all.includes(`var(${t})`) && !all.includes(`'${t}'`) && !boot.includes(t))).toEqual([]);
  });
});

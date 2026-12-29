import { useState, type CSSProperties, type ReactNode } from 'react';
import { fromHex, ok } from '../../theme/color';
import { PAPERS, type Look, type TopChoice, type UiFontPreset } from '../../theme/look';
import { customPaper, DARK_FROM, namedPaper } from '../../theme/paper';
import { accentOf, accentSwatch, topGround } from '../../theme/resolve';
import { useTheme } from '../../theme/runtime';
import { STYLES } from '../../theme/styles';
import type { Accent } from '../../theme/types';
import { useSettings } from '../../store/settings';
import { Seg } from '../../ui/Seg';

export function Option({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="option">
      <span className="option-l">{label}</span>
      <div className="option-c">
        {children}
        {hint && <p className="hint">{hint}</p>}
      </div>
    </div>
  );
}

function Blob({ color, name, on, onPick }: { color: string; name: string; on: boolean; onPick: () => void }) {
  return <button type="button" className="blob" style={{ '--c': color } as CSSProperties} aria-label={name} data-tip={name} aria-pressed={on} onClick={onPick} />;
}

const RAINBOW = 'conic-gradient(from 90deg, #e5726d, #d99a35, #8eb14a, #3fb58f, #3fa5d8, #7f86e8, #cf72c4, #e5726d)';
const HUES = [0, 45, 90, 135, 180, 225, 270, 315, 359];
const track = (stops: string[]) => ({ '--track': `linear-gradient(90deg, ${stops.join(', ')})` }) as CSSProperties;

function Slider({ label, value, min, max, step = 1, stops, onChange }: { label: string; value: number; min: number; max: number; step?: number; stops?: string[]; onChange: (v: number) => void }) {
  return (
    <label className="slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} style={stops && track(stops)} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/** 从屏幕或色盘上取一个颜色。风格只用它的色相和浓度，深浅自己定，保证看得清。 */
function Eyedropper({ color, onPick }: { color: string; onPick: (hex: string) => void }) {
  return (
    <label className="slider">
      <span>取色</span>
      <input type="color" value={color} onChange={(e) => onPick(e.target.value)} />
    </label>
  );
}

export function ModePicker() {
  const mode = useSettings((s) => s.theme);
  const set = useSettings((s) => s.set);
  return (
    <Seg
      label="明暗"
      value={mode}
      onChange={(theme) => set({ theme })}
      options={[
        { value: 'light', label: '浅色' },
        { value: 'dark', label: '深色' },
        { value: 'system', label: '跟随系统' },
      ]}
    />
  );
}

export function AccentPicker() {
  const look = useSettings((s) => s.look);
  const setTune = useSettings((s) => s.setTune);
  const dark = useTheme((s) => s.dark);
  const style = STYLES[useTheme((s) => s.style)];
  const now = accentOf(style, look.tunes[style.id]);
  const preset = style.accents.findIndex((a) => a.h === now.h && a.s === now.s);
  const [custom, setCustom] = useState(preset < 0);
  if (!style.accents.length) return <p className="hint">该风格为纯黑白模式，不支持自定义主题色。</p>;
  const swatch = (a: Accent) => accentSwatch(style.id, a, dark);
  const apply = (accent: Accent) => setTune(style.id, { accent });
  const open = custom || preset < 0;
  return (
    <>
      <div className="blobs">
        {style.accents.map((a, i) => (
          <Blob
            key={a.name}
            color={swatch(a)}
            name={a.name}
            on={!open && preset === i}
            onPick={() => {
              setCustom(false);
              apply({ h: a.h, s: a.s });
            }}
          />
        ))}
        <Blob color={RAINBOW} name="自定义" on={open} onPick={() => setCustom(true)} />
      </div>
      {open && (
        <div className="sliders">
          <Slider label="色相" value={Math.round(now.h)} min={0} max={359} step={style.id === 'material' ? 10 : 1} stops={HUES.map((h) => swatch({ h, s: Math.max(now.s, 0.4) }))} onChange={(h) => apply({ ...now, h })} />
          {style.tunes.strength && <Slider label="浓淡" value={Math.round(now.s * 100)} min={0} max={150} stops={[0, 0.5, 1, 1.5].map((s) => swatch({ h: now.h, s }))} onChange={(v) => apply({ ...now, s: v / 100 })} />}
          <Eyedropper
            color={swatch(now)}
            onPick={(hex) => {
              const { c, h } = fromHex(hex);
              apply({ h: Math.round(h), s: style.tunes.strength ? Math.min(1.5, Math.round((c / 0.15) * 100) / 100) : 1 });
            }}
          />
        </div>
      )}
    </>
  );
}

const TOPS: { id: Exclude<TopChoice, object>; name: string }[] = [
  { id: 'none', name: '默认' },
  { id: 'tint', name: '淡主题色' },
  { id: 'accent', name: '主题色' },
  { id: 'dark', name: '深色' },
];

/** 顶栏颜色。Material 的导航在左边，调的是那一条。 */
export function TopPicker() {
  const look = useSettings((s) => s.look);
  const setTune = useSettings((s) => s.setTune);
  const dark = useTheme((s) => s.dark);
  const bar = useTheme((s) => s.vars['--bar']);
  const style = STYLES[useTheme((s) => s.style)];
  if (!style.tunes.top) return <p className="hint">该风格为纯黑白模式。</p>;
  const tune = look.tunes[style.id];
  const top = tune?.top ?? style.top ?? 'none';
  const accent = accentOf(style, tune);
  const own = typeof top === 'object' ? top : null;
  const apply = (next: TopChoice) => setTune(style.id, { top: next });
  return (
    <>
      <div className="blobs">
        {TOPS.map((t) => (
          <Blob key={t.id} color={t.id === 'none' ? bar : topGround(t.id, accent, dark)} name={t.name} on={top === t.id} onPick={() => apply(t.id)} />
        ))}
        <Blob color={RAINBOW} name="自定义" on={!!own} onPick={() => own ?? apply({ ...fromHex(topGround('accent', accent, dark)) })} />
      </div>
      {own && (
        <div className="sliders">
          <Slider label="色相" value={Math.round(own.h)} min={0} max={359} stops={HUES.map((h) => topGround({ ...own, c: Math.max(own.c, 0.06), h }, accent, dark))} onChange={(h) => apply({ ...own, h })} />
          <Slider label="浓淡" value={Math.round(own.c * 1000)} min={0} max={180} stops={[0, 0.06, 0.12, 0.18].map((c) => topGround({ ...own, c }, accent, dark))} onChange={(v) => apply({ ...own, c: v / 1000 })} />
          <Slider label="深浅" value={Math.round(own.l)} min={12} max={98} stops={[12, 40, 70, 98].map((l) => ok(l, own.c, own.h))} onChange={(l) => apply({ ...own, l })} />
          <Eyedropper color={topGround(own, accent, false)} onPick={(hex) => apply(fromHex(hex))} />
        </div>
      )}
    </>
  );
}

/** 底色：窗口、侧栏、面板的冷暖。 */
export function BasePicker() {
  const look = useSettings((s) => s.look);
  const setTune = useSettings((s) => s.setTune);
  const dark = useTheme((s) => s.dark);
  const bg = useTheme((s) => s.vars['--bg']);
  const style = STYLES[useTheme((s) => s.style)];
  if (!style.tunes.base) return null;
  const base = look.tunes[style.id]?.base;
  const tone = (h: number, c: number) => (dark ? ok(27, c * 0.7, h) : ok(93, c, h));
  const presets = [
    { name: '暖', h: 85, c: 0.022 },
    { name: '冷', h: 250, c: 0.016 },
    { name: '青绿', h: 160, c: 0.018 },
    { name: '中性灰', h: 260, c: 0 },
  ];
  const known = presets.some((p) => p.h === base?.h && p.c === base?.c);
  return (
    <>
      <div className="blobs">
        <Blob color={base ? 'linear-gradient(135deg, var(--fill-2) 50%, var(--pop) 50%)' : bg} name="跟随风格" on={!base} onPick={() => setTune(style.id, { base: undefined })} />
        {presets.map((p) => (
          <Blob key={p.name} color={tone(p.h, p.c)} name={p.name} on={base?.h === p.h && base?.c === p.c} onPick={() => setTune(style.id, { base: { h: p.h, c: p.c } })} />
        ))}
        <Blob color={RAINBOW} name="自定义" on={!!base && !known} onPick={() => (!base || known) && setTune(style.id, { base: { h: base?.h ?? 90, c: 0.02 } })} />
      </div>
      {base && !known && (
        <div className="sliders">
          <Slider label="色相" value={Math.round(base.h)} min={0} max={359} stops={HUES.map((h) => tone(h, Math.max(base.c, 0.02)))} onChange={(h) => setTune(style.id, { base: { ...base, h } })} />
          <Slider label="浓淡" value={Math.round(base.c * 1000)} min={1} max={40} stops={[0, 0.02, 0.04].map((c) => tone(base.h, c))} onChange={(v) => setTune(style.id, { base: { ...base, c: v / 1000 } })} />
        </div>
      )}
    </>
  );
}

export function PaperPicker() {
  const paper = useSettings((s) => s.pdfTheme);
  const own = useSettings((s) => s.look.paper);
  const set = useSettings((s) => s.set);
  const setLook = useSettings((s) => s.setLook);
  const colorOf = (id: Exclude<typeof paper, 'auto'>) => (id === 'custom' ? RAINBOW : namedPaper(id, own).color);
  const tune = (patch: Partial<Look['paper']>) => setLook({ paper: { ...own, ...patch } });
  const shade = (depth: number) => customPaper({ ...own, depth }).color;
  return (
    <>
      <div className="blobs">
        {PAPERS.map((p) => (
          <Blob key={p.id} color={p.id === 'auto' ? 'linear-gradient(135deg, var(--fill-2) 50%, var(--pop) 50%)' : colorOf(p.id)} name={p.name} on={paper === p.id} onPick={() => set({ pdfTheme: p.id })} />
        ))}
      </div>
      {paper === 'custom' && (
        <div className="sliders">
          <Slider label="色相" value={Math.round(own.h)} min={0} max={359} stops={HUES.map((h) => ok(90, 0.06, h))} onChange={(h) => tune({ h })} />
          <Slider label="深浅" value={own.depth} min={0} max={100} stops={[shade(0), `${shade(DARK_FROM)} ${DARK_FROM}%`, `${shade(DARK_FROM + 1)} ${DARK_FROM}%`, shade(100)]} onChange={(depth) => tune({ depth })} />
        </div>
      )}
    </>
  );
}

/** 界面字体：按风格独立保存，支持预设与本机自定义字体名称。 */
export function FontPicker({ compact = false }: { compact?: boolean }) {
  const look = useSettings((s) => s.look);
  const setTune = useSettings((s) => s.setTune);
  const style = STYLES[useTheme((s) => s.style)];
  const font = look.tunes[style.id]?.font;
  const mode: 'auto' | UiFontPreset | 'custom' = !font ? 'auto' : typeof font === 'string' ? font : 'custom';
  const customValue = typeof font === 'object' ? font.custom : '';
  const options: { value: 'auto' | UiFontPreset | 'custom'; label: string }[] = [
    { value: 'auto', label: compact ? '默认' : '跟随风格' },
    { value: 'sans', label: '黑体' },
    { value: 'serif', label: '宋体' },
    { value: 'kai', label: '楷体' },
    ...(!compact || mode === 'mono' ? [{ value: 'mono' as const, label: '等宽' }] : []),
    { value: 'custom', label: '自定义' },
  ];
  return (
    <>
      <Seg
        label={`${style.name}界面字体`}
        value={mode}
        onChange={(next) => {
          if (next === 'auto') setTune(style.id, { font: undefined });
          else if (next === 'custom') setTune(style.id, { font: { custom: customValue } });
          else setTune(style.id, { font: next });
        }}
        options={options}
      />
      {mode === 'custom' && (
        <div className="font-custom">
          <input
            type="text"
            className="input"
            aria-label="自定义字体名称"
            placeholder="输入本机字体名，如 PingFang SC、霞鹜文楷"
            value={customValue}
            onChange={(e) => setTune(style.id, { font: { custom: e.target.value } })}
          />
        </div>
      )}
    </>
  );
}

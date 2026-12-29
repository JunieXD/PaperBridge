import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { previewVars, type ThemeInput } from '../../theme/resolve';
import { pickStyle, readEnv, themeInput } from '../../theme/runtime';
import { STYLES } from '../../theme/styles';
import { loadMaterial, materialReady } from '../../theme/styles/material';
import { STYLE_IDS, type StyleId } from '../../theme/types';
import { useSettings } from '../../store/settings';

/** 用这种风格自己的颜色和圆角画的一张小样 */
function Mini({ id, input }: { id: StyleId; input: ThemeInput }) {
  const vars = useMemo(() => previewVars(id, input, readEnv()), [id, input]);
  const { dock, nav } = STYLES[id].layout;
  return (
    <span className="mini" data-dock={dock} data-nav={nav} style={vars as CSSProperties} aria-hidden="true">
      <i className="mini-top">
        <u />
        <u />
      </i>
      <i className="mini-desk" />
      <i className="mini-page">
        <u />
        <u />
        <u />
        <u />
        <u />
      </i>
      <i className="mini-side">
        <u />
        <u />
        <u />
        <u />
      </i>
    </span>
  );
}

export function StyleCards({ detail = false }: { detail?: boolean }) {
  const theme = useSettings((s) => s.theme);
  const pdfTheme = useSettings((s) => s.pdfTheme);
  const readerFontSize = useSettings((s) => s.readerFontSize);
  const look = useSettings((s) => s.look);
  const [ready, setReady] = useState(materialReady);
  useEffect(() => {
    if (!ready) void loadMaterial().then(() => setReady(true), () => {});
  }, [ready]);
  const input = useMemo(() => themeInput({ theme, pdfTheme, readerFontSize, look }), [theme, pdfTheme, readerFontSize, look]);

  return (
    <div className={`stylecards${detail ? ' detail' : ''}`} role="radiogroup" aria-label="风格">
      {STYLE_IDS.map((id) => (
        <button key={id} type="button" role="radio" aria-checked={look.style === id} className="stylecard" onClick={() => void pickStyle(id).then(() => setReady(materialReady()))}>
          {id !== 'material' || ready ? <Mini id={id} input={input} /> : <span className="mini" />}
          <b>{STYLES[id].name}</b>
          {detail && <small>{STYLES[id].desc}</small>}
        </button>
      ))}
    </div>
  );
}

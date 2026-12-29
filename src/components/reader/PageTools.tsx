import { useRef, useState, type ReactNode } from 'react';
import { useReader } from '../../store/reader';
import { Icon } from '../../ui/Icon';
import { Menu, MenuItem, MenuLine } from '../../ui/Menu';

const STEPS = [0.75, 1, 1.25, 1.5, 2];

export function PageBox({ onGo }: { onGo?: () => void }) {
  const page = useReader((s) => s.currentPage);
  const total = useReader((s) => s.pdf?.numPages ?? 0);
  const [text, setText] = useState<string | null>(null);
  const go = (p: number) => useReader.getState().scrollTo(Math.max(0, Math.min(total - 1, p)));
  return (
    <label className="pagebox">
      <input
        inputMode="numeric"
        aria-label="页码"
        disabled={!total}
        value={text ?? String(page + 1)}
        onFocus={(e) => {
          setText(String(page + 1));
          e.target.select();
        }}
        onChange={(e) => setText(e.target.value.replace(/\D/g, ''))}
        onBlur={() => setText(null)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') e.stopPropagation();
          else if (e.key === 'Enter') {
            // 菜单收起时焦点会回到“更多”，不拦住的话，这一下回车会接着把它点开
            e.preventDefault();
            if (text) go(Number(text) - 1);
            if (text) onGo?.();
          } else return;
          e.currentTarget.blur();
        }}
      />
      <span className="num">/ {total}</span>
    </label>
  );
}

/** 一减一加，中间放什么由用的地方定 */
export function ZoomSteps({ children }: { children: ReactNode }) {
  const scale = useReader((s) => s.scale);
  const setScale = useReader((s) => s.setScale);
  return (
    <div className="zoombox" role="group" aria-label="缩放">
      <button type="button" className="tool sm" aria-label="缩小" data-tip="缩小 (Ctrl/Cmd -)" onClick={() => setScale(scale / 1.1)}>
        <Icon name="minus" size="sm" />
      </button>
      {children}
      <button type="button" className="tool sm" aria-label="放大" data-tip="放大 (Ctrl/Cmd +)" onClick={() => setScale(scale * 1.1)}>
        <Icon name="plus" size="sm" />
      </button>
    </div>
  );
}

export function ZoomBox({ side = 'bottom' }: { side?: 'bottom' | 'right' }) {
  const scale = useReader((s) => s.scale);
  const fit = useReader((s) => s.fit);
  const { setScale, setFit } = useReader.getState();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <ZoomSteps>
      <button ref={ref} type="button" className="tool zoom-v num" aria-label={`缩放，现在是 ${Math.round(scale * 100)}%`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {Math.round(scale * 100)}%
      </button>
      <Menu open={open} onClose={() => setOpen(false)} anchor={ref} side={side} label="缩放">
        <MenuItem checked={fit === 'auto'} onSelect={() => setFit('auto')}>
          跟着窗口走
        </MenuItem>
        <MenuItem checked={fit === 'width'} onSelect={() => setFit('width')}>
          撑满宽度
        </MenuItem>
        <MenuLine />
        {STEPS.map((v) => (
          <MenuItem key={v} checked={fit === 'off' && Math.abs(scale - v) < 0.005} onSelect={() => setScale(v)}>
            {v * 100}%
          </MenuItem>
        ))}
      </Menu>
    </ZoomSteps>
  );
}

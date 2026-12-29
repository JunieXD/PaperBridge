import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useAndroidBack } from '../lib/useAndroidBack';
import { LAYER_DIALOG, useEscape } from '../lib/useEscape';
import { useTabs } from '../store/tabs';
import { LayerOpen } from './layer';
import { usePresence } from './usePresence';

export type Anchor = RefObject<HTMLElement | null> | { x: number; y: number };
type Side = 'bottom' | 'top' | 'right' | 'left';

const EDGE = 8;

interface Props {
  open: boolean;
  onClose: () => void;
  /** 挨着哪个按钮，或者哪个坐标（右键菜单） */
  anchor: Anchor;
  side?: Side;
  align?: 'start' | 'center' | 'end';
  offset?: number;
  className?: string;
  role?: string;
  label?: string;
  /** 窄屏上改成从底部升起的一张 */
  sheet?: boolean;
  /** 触发它的按钮也算自己人：点它不算点了外面 */
  owner?: RefObject<HTMLElement | null>;
  /** 和挨着的东西一样宽（下拉列表） */
  matchWidth?: boolean;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
}

const isPoint = (a: Anchor): a is { x: number; y: number } => 'x' in a;

export function Popover(props: Props) {
  const { mounted, state } = usePresence(props.open);
  // 关的时候内容往往已经清空了，退场动画里还显示最后打开时的样子
  const [held, setHeld] = useState(props);
  if (props.open && held !== props) setHeld(props);
  if (!mounted) return null;
  return <Layer {...held} open={props.open} onClose={props.onClose} state={state} />;
}

function Layer({ open, state, onClose, anchor, side = 'bottom', align = 'start', offset = 6, className = '', role, label, sheet = true, owner, matchWidth, onKeyDown, children }: Props & { state: 'open' | 'closed' }) {
  const ref = useRef<HTMLDivElement>(null);
  const trigger = owner ?? (isPoint(anchor) ? undefined : anchor);

  const place = () => {
    const el = ref.current;
    if (!el || !open) return;
    const box = isPoint(anchor) ? new DOMRect(anchor.x, anchor.y, 0, 0) : anchor.current?.getBoundingClientRect();
    if (!box) return;
    if (matchWidth) el.style.width = `${box.width}px`;
    const [w, h, W, H] = [el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight];
    const room = { bottom: H - box.bottom, top: box.top, right: W - box.right, left: box.left };
    const opposite = { bottom: 'top', top: 'bottom', right: 'left', left: 'right' } as const;
    const need = (side === 'bottom' || side === 'top' ? h : w) + offset + EDGE;
    const at = room[side] < need && room[opposite[side]] > room[side] ? opposite[side] : side;
    const along = (start: number, end: number, size: number) => (align === 'start' ? start : align === 'end' ? end - size : (start + end - size) / 2);
    const vertical = at === 'bottom' || at === 'top';
    const x = vertical ? along(box.left, box.right, w) : at === 'right' ? box.right + offset : box.left - offset - w;
    const y = vertical ? (at === 'bottom' ? box.bottom + offset : box.top - offset - h) : along(box.top, box.bottom, h);
    const left = Math.round(Math.max(EDGE, Math.min(x, W - w - EDGE)));
    const top = Math.round(Math.max(EDGE, Math.min(y, H - h - EDGE)));
    // 从按钮那一侧长出来
    const ox = vertical ? `${Math.round((box.left + box.right) / 2 - left)}px` : at === 'right' ? '0' : '100%';
    const oy = vertical ? (at === 'bottom' ? '0' : '100%') : `${Math.round((box.top + box.bottom) / 2 - top)}px`;
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, transformOrigin: `${ox} ${oy}` });
  };
  const latest = useRef(place);
  useLayoutEffect(() => {
    latest.current = place;
    place();
  });
  useEffect(() => {
    const again = () => latest.current();
    const ro = new ResizeObserver(again);
    if (ref.current) ro.observe(ref.current);
    window.addEventListener('resize', again);
    // 挨着的东西在能滚的地方里，它一滚这里要跟上
    window.addEventListener('scroll', again, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', again);
      window.removeEventListener('scroll', again, true);
    };
  }, []);

  useEscape(onClose, LAYER_DIALOG + 5, open);
  useAndroidBack(onClose, open);
  // 换到别的页面，这一层就没有意义了
  useEffect(() => (open ? useTabs.subscribe((s, before) => s.active !== before.active && onClose()) : undefined), [open, onClose]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Element;
      if (ref.current?.contains(t) || trigger?.current?.contains(t)) return;
      // 从这里再弹出去的层（子菜单、确认框）不算外面
      if (t.closest?.('[data-layer]') && ref.current && order(t.closest('[data-layer]')!) > order(ref.current)) return;
      onClose();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [open, onClose, trigger]);

  const scope = !isPoint(anchor) && anchor.current?.closest('[data-scope]') ? 'reader' : undefined;
  return createPortal(
    <>
      {sheet && <div className="sheet-shade" data-state={state} aria-hidden="true" />}
      <div
        ref={ref}
        className={`pop${sheet ? ' sheet' : ''} ${className}`}
        data-layer=""
        data-state={state}
        data-scope={scope}
        role={role}
        aria-label={label}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        <LayerOpen value={open}>{children}</LayerOpen>
      </div>
    </>,
    document.body,
  );
}

const order = (el: Element) => [...document.querySelectorAll('[data-layer]')].indexOf(el);

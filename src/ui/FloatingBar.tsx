import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { isTouchTabletOrMobile } from '../lib/perf';

const EDGE = 8;

/** 选中文字后浮出来的工具条。鼠标在选区上方；触屏放在下方，躲开系统的复制菜单和选区把手。 */
export function FloatingBar({ x, top, bottom, label, children }: { x: number; top: number; bottom: number; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const touch = isTouchTabletOrMobile();
    const [w, h] = [el.offsetWidth, el.offsetHeight];
    const above = top - h - 8;
    const below = bottom + (touch ? 28 : 8);
    const down = touch ? below + h < window.innerHeight - EDGE : above < EDGE;
    el.style.left = `${Math.round(Math.max(EDGE, Math.min(x - w / 2, window.innerWidth - w - EDGE)))}px`;
    el.style.top = `${Math.round(Math.max(EDGE, Math.min(down ? below : above, window.innerHeight - h - EDGE)))}px`;
    el.style.transformOrigin = down ? '50% 0' : '50% 100%';
  });
  return (
    <div
      ref={ref}
      className="floatbar"
      role="toolbar"
      aria-label={label}
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => e.preventDefault()}
      onTouchStart={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

/** 按下就动手的按钮：触屏上等到 click，选区已经没了。同一次按下后面跟着的 click 不再算一次。 */
export function TapButton({ onTap, ...rest }: { onTap: () => void } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'onPointerDown'>) {
  const pressed = useRef(false);
  return (
    <button
      type="button"
      {...rest}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        pressed.current = true;
        onTap();
      }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!pressed.current) onTap();
        pressed.current = false;
      }}
    />
  );
}

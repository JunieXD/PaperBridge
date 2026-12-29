import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

interface Options {
  /** localStorage 里的名字 */
  key: string;
  min: number;
  /** 给成函数的，窗口和旁边那栏一变就重新算 */
  max: number | (() => number);
  initial: number | (() => number);
  /** 把手在这一栏的哪一边 */
  edge: 'left' | 'right';
  onDrag?: (dragging: boolean) => void;
}

const value = (v: number | (() => number)) => (typeof v === 'function' ? v() : v);

function load({ key, min, initial }: Options): number {
  try {
    const v = Number(localStorage.getItem(key));
    if (v >= min) return v;
  } catch {
    /* 存储不可用 */
  }
  return value(initial);
}

const onResize = (cb: () => void) => {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
};

/**
 * 可以拖着调宽窄的一栏。拖的时候直接改样式，不经过 React，松手才记下来。
 * 记住的是拖出来的宽度；窗口小了放不下，只是显示得窄一些，窗口变回来它也回来。
 */
export function usePaneWidth(options: Options) {
  const [wanted, setWanted] = useState(() => load(options));
  const fit = (v: number) => Math.round(Math.max(options.min, Math.min(value(options.max), v)));
  const width = useSyncExternalStore(onResize, () => fit(wanted));
  const [dragging, setDragging] = useState(false);
  const paneRef = useRef<HTMLElement>(null);
  const live = useRef(options);
  useEffect(() => {
    live.current = options;
  });

  useEffect(() => {
    if (dragging) return;
    try {
      localStorage.setItem(live.current.key, String(Math.round(wanted)));
    } catch {
      /* 存储不可用 */
    }
  }, [dragging, wanted]);

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const { edge, onDrag } = options;
    const startX = e.clientX;
    let now = width;
    let raf = 0;
    handle.setPointerCapture(e.pointerId);
    setDragging(true);
    onDrag?.(true);
    const paint = () => {
      raf = 0;
      paneRef.current?.style.setProperty('--pane', `${now}px`);
    };
    const move = (ev: PointerEvent) => {
      const d = ev.clientX - startX;
      now = fit(width + (edge === 'left' ? -d : d));
      raf ||= requestAnimationFrame(paint);
    };
    const finish = () => {
      cancelAnimationFrame(raf);
      // 按着的时候窗口可能缩小过
      now = fit(now);
      paint();
      if (now !== width) setWanted(now);
      setDragging(false);
      onDrag?.(false);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', finish);
      handle.removeEventListener('pointercancel', finish);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
  };

  return { paneRef, width, dragging, handle: { onPointerDown, className: `grip grip-${options.edge}${dragging ? ' on' : ''}`, 'aria-hidden': true } as const };
}

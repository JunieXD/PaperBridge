import { useEffect, useRef } from 'react';

const DELAY = 450;
const GAP = 8;

/**
 * 全应用共用一个提示气泡：任何元素写上 data-tip 就有。鼠标停一会儿才出现，
 * 在按钮之间移动时马上跟过去；触屏和键盘操作时不出现。
 */
export function Tooltips() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = ref.current!;
    let target: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let shownAt = 0;

    const hide = () => {
      clearTimeout(timer);
      if (tip.dataset.state === 'open') shownAt = Date.now();
      tip.dataset.state = 'closed';
      target = null;
    };
    /** 指着的东西跟着滚走了才收；别处在滚（比如回答正在输出）不影响 */
    const scrolled = (e: Event) => {
      if (target && (e.target as Node).contains(target)) hide();
    };
    const show = () => {
      if (!target?.isConnected) return;
      tip.textContent = target.dataset.tip!;
      const box = target.getBoundingClientRect();
      const [w, h] = [tip.offsetWidth, tip.offsetHeight];
      const upright = target.closest('[data-tip-side=right]') !== null;
      const below = box.bottom + GAP + h < window.innerHeight;
      const x = upright ? box.right + GAP : box.left + box.width / 2 - w / 2;
      const y = upright ? box.top + box.height / 2 - h / 2 : below ? box.bottom + GAP : box.top - GAP - h;
      tip.style.left = `${Math.round(Math.max(GAP, Math.min(x, window.innerWidth - w - GAP)))}px`;
      tip.style.top = `${Math.round(y)}px`;
      tip.dataset.state = 'open';
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const next = (e.target as Element).closest?.<HTMLElement>('[data-tip]') ?? null;
      if (next === target) return;
      hide();
      if (!next?.dataset.tip || next.getAttribute('aria-expanded') === 'true') return;
      target = next;
      timer = setTimeout(show, Date.now() - shownAt < 300 ? 0 : DELAY);
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('scroll', scrolled, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('keydown', hide, true);
      document.removeEventListener('scroll', scrolled, true);
    };
  }, []);
  return <div ref={ref} className="tip" data-state="closed" aria-hidden="true" />;
}

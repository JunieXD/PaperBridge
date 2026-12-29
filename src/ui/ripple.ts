const TARGETS = '.btn, .tool, .chip, .row, .item, .seg > button, .navitem u, .fab, .stylecard';

/** Material 的水波：按下时在按钮里临时放一个圆，放完就删。只有那种风格会用到。 */
export function startRipples(): () => void {
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const el = (e.target as Element).closest<HTMLElement>(TARGETS) ?? (e.target as Element).closest('.navitem')?.querySelector<HTMLElement>('u');
    if (!el || el.matches(':disabled')) return;
    const r = el.getBoundingClientRect();
    const drop = document.createElement('span');
    drop.className = 'ripple';
    drop.style.setProperty('--rx', `${e.clientX - r.left}px`);
    drop.style.setProperty('--ry', `${e.clientY - r.top}px`);
    drop.style.setProperty('--rd', `${2.2 * Math.max(r.width, r.height)}px`);
    el.append(drop);
    setTimeout(() => drop.remove(), 600);
  };
  document.addEventListener('pointerdown', onDown, { passive: true });
  return () => document.removeEventListener('pointerdown', onDown);
}

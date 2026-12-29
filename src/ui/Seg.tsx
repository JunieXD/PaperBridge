import { useLayoutEffect, useRef, type ReactNode } from 'react';

interface Option<T> {
  value: T;
  label: ReactNode;
  tip?: string;
  /** 只有图标时给读屏软件念的名字 */
  name?: string;
  className?: string;
}

/** 选中的底色滑过去，而不是闪过去：把当前项的位置写成变量，剩下的交给 CSS。 */
function useGlider(dep: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = () => {
      const on = box.querySelector<HTMLElement>('[data-on]');
      box.style.setProperty('--gx', `${on?.offsetLeft ?? 0}px`);
      box.style.setProperty('--gw', `${on?.offsetWidth ?? 0}px`);
    };
    measure();
    // 第一次量好位置以后再打开过渡，免得一出来就从最左边滑一遍
    const raf = requestAnimationFrame(() => box.setAttribute('data-ready', ''));
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [dep]);
  return ref;
}

export function Seg<T extends string>({ value, options, onChange, label, className = '' }: { value: T; options: Option<T>[]; onChange: (v: T) => void; label: string; className?: string }) {
  const ref = useGlider(value);
  return (
    <div ref={ref} className={`seg ${className}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={o.className}
          aria-pressed={o.value === value}
          aria-label={o.name}
          data-on={o.value === value ? '' : undefined}
          data-tip={o.tip}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ value, options, onChange, label, className = '' }: { value: T; options: Option<T>[]; onChange: (v: T) => void; label: string; className?: string }) {
  const ref = useGlider(value);
  const step = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const i = options.findIndex((o) => o.value === value);
    const next = options[(i + d + options.length) % options.length];
    onChange(next.value);
    (e.currentTarget.children[options.indexOf(next)] as HTMLElement).focus();
  };
  return (
    <div ref={ref} className={`tabs ${className}`} role="tablist" aria-label={label} onKeyDown={step}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          data-on={o.value === value ? '' : undefined}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

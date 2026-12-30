import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAndroidBack } from '../lib/useAndroidBack';
import { useEscape } from '../lib/useEscape';
import { Icon } from './Icon';
import { usePresence } from './usePresence';

interface Props {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** 大小：确认框、表单、带侧边目录的大窗 */
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  footer?: ReactNode;
  /** 正忙的时候不让误关 */
  locked?: boolean;
  children: ReactNode;
}

const FOCUSABLE = 'button:not(:disabled),a[href],input:not(:disabled):not([type=hidden]),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';

export function Dialog(props: Props) {
  const { mounted, state } = usePresence(props.open);
  // 退场动画里还显示关掉之前的内容
  const [held, setHeld] = useState(props);
  if (props.open && held !== props) setHeld(props);
  if (!mounted) return null;
  return createPortal(<Sheet {...held} open={props.open} onClose={props.onClose} state={state} />, document.body);
}

function Sheet({ open, state, onClose, title, size = 'md', className = '', footer, locked, children }: Props & { state: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const dismiss = () => !locked && onClose();
  useEscape(dismiss, undefined, open);
  useAndroidBack(dismiss, open);

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const el = ref.current;
    if (el && !el.contains(before)) (el.querySelector<HTMLElement>('[autofocus],[data-autofocus]') ?? el).focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      if (before?.isConnected && (!active || active === document.body || el?.contains(active))) {
        before.focus?.({ preventScroll: true });
      }
    };
  }, [open]);

  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!items.length) return;
    const [first, last] = [items[0], items[items.length - 1]];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="scrim" data-layer="" data-state={state} onPointerDown={(e) => e.target === e.currentTarget && dismiss()}>
      <div ref={ref} className={`modal modal-${size} ${className}`} role="dialog" aria-modal="true" tabIndex={-1} onKeyDown={trap}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="tool" onClick={dismiss} disabled={locked} aria-label="关闭" data-tip="关闭">
            <Icon name="close" />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

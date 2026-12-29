import { useState, type CSSProperties, type ReactNode, type Ref } from 'react';

interface Props {
  open: boolean;
  side: 'lead' | 'trail';
  width: number;
  label: string;
  className?: string;
  /** 正在拖宽窄：跟手，不要过渡 */
  dragging?: boolean;
  paneRef?: Ref<HTMLElement>;
  /** 窄屏上它盖在内容上面，点旁边收起 */
  onDismiss: () => void;
  children: ReactNode;
}

/** 可以收起的一栏。第一次打开才加载内容，收起后留着，里面正在进行的翻译和回答不会断。 */
export function Pane({ open, side, width, label, className = '', dragging, paneRef, onDismiss, children }: Props) {
  const [used, setUsed] = useState(open);
  if (open && !used) setUsed(true);
  return (
    <>
      <div className="pane-shade" data-open={open || undefined} onClick={onDismiss} aria-hidden="true" />
      <aside
        ref={paneRef}
        className={`pane pane-${side} ${className}`}
        style={{ '--pane': `${width}px` } as CSSProperties}
        data-open={open || undefined}
        data-dragging={dragging || undefined}
        aria-label={label}
        inert={!open}
      >
        {used && <div className="pane-in">{children}</div>}
      </aside>
    </>
  );
}

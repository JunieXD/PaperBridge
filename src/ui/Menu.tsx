import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { LayerOpen } from './layer';
import { shouldRestoreMenuFocus } from './menuFocus';
import { Popover, type Anchor } from './Popover';

const CloseMenu = createContext<() => void>(() => {});

/** 这一层里能选的，不算子菜单里的，也不算宽窗口上藏起来的 */
const itemsOf = (menu: Element) =>
  [...menu.querySelectorAll<HTMLElement>('[role^=menuitem], .menu-tools :is(button, input)')].filter((el) => !el.matches(':disabled, [aria-disabled=true]') && el.closest('[role=menu]') === menu && el.getClientRects().length > 0);

/** 刚用键盘打开的那一层，落到第一项上 */
const focusFirst = () =>
  requestAnimationFrame(() => {
    const menu = [...document.querySelectorAll('[role=menu]')].at(-1);
    if (menu) itemsOf(menu)[0]?.focus();
  });

/** 方向键在这一层里走。Tab 不往外跳，收起菜单 */
function moveFocus(e: React.KeyboardEvent<HTMLElement>, close: () => void) {
  if (e.key === 'Tab') {
    e.preventDefault();
    e.stopPropagation();
    close();
    return;
  }
  // 菜单里的输入框（页码），Home、End 留给它移光标
  if (e.target instanceof HTMLInputElement && !e.key.startsWith('Arrow')) return;
  const items = itemsOf(e.currentTarget);
  if (!items.length) return;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const to =
    e.key === 'ArrowDown' ? items[(at + 1) % items.length]
    : e.key === 'ArrowUp' ? items[(at - 1 + items.length) % items.length]
    : e.key === 'Home' ? items[0]
    : e.key === 'End' ? items[items.length - 1]
    : null;
  if (!to) return;
  e.preventDefault();
  e.stopPropagation();
  to.focus();
}

interface MenuProps {
  open: boolean;
  onClose: () => void;
  anchor: Anchor;
  side?: 'bottom' | 'right';
  align?: 'start' | 'end';
  label?: string;
  className?: string;
  children: ReactNode;
}

export function Menu({ open, onClose, anchor, side = 'bottom', align = 'start', label, className = '', children }: MenuProps) {
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    // 用键盘打开的，直接落到第一项上
    if (before?.matches(':focus-visible')) focusFirst();
    return () => {
      if (before?.isConnected && shouldRestoreMenuFocus(document.activeElement, document.body)) {
        before.focus?.({ preventScroll: true });
      }
    };
  }, [open]);
  return (
    <Popover open={open} onClose={onClose} anchor={anchor} side={side} align={align} role="menu" label={label} className={`menu ${className}`} onKeyDown={(e) => moveFocus(e, onClose)}>
      <CloseMenu value={onClose}>{children}</CloseMenu>
    </Popover>
  );
}

interface ItemProps {
  icon?: IconName;
  /** 右边的小字：快捷键、数量、当前值 */
  note?: ReactNode;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
  /** 点了以后菜单不收起，用于连续调整 */
  keep?: boolean;
  onSelect: () => void;
  children: ReactNode;
}

export function MenuItem({ icon, note, checked, danger, disabled, title, keep, onSelect, children }: ItemProps) {
  const close = useContext(CloseMenu);
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked}
      className={`row${danger ? ' danger' : ''}`}
      disabled={disabled}
      title={title}
      onPointerEnter={(e) => e.pointerType === 'mouse' && e.currentTarget.focus({ preventScroll: true })}
      onClick={() => {
        if (!keep) close();
        onSelect();
      }}
    >
      {icon && <Icon name={icon} />}
      <span className="row-t">{children}</span>
      {note !== undefined && <small>{note}</small>}
      {checked && <Icon name="check" size="sm" />}
    </button>
  );
}

/** 菜单里再开一层。鼠标移上去就开，触屏和窄屏在原地展开。 */
export function SubMenu({ icon, label, title, children }: { icon?: IconName; label: ReactNode; title?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const close = useContext(CloseMenu);
  const parentOpen = useContext(LayerOpen);
  if (!parentOpen && open) setOpen(false);
  const inline = typeof window !== 'undefined' && window.innerWidth <= 640;

  useEffect(() => () => clearTimeout(timer.current), []);
  const later = (next: boolean, ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(next), ms);
  };
  const hover = inline
    ? {}
    : {
        onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && later(true, 90),
        onPointerLeave: (e: React.PointerEvent) => e.pointerType === 'mouse' && later(false, 220),
      };

  const enter = () => {
    clearTimeout(timer.current);
    setOpen(true);
    focusFirst();
  };
  const back = () => {
    setOpen(false);
    btn.current?.focus();
  };

  return (
    <div ref={ref} {...hover}>
      <button
        ref={btn}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        className="row"
        title={title}
        onClick={(e) => {
          // 回车、空格也走这里，那时没有点击次数
          if (!inline && e.detail === 0) return enter();
          clearTimeout(timer.current);
          setOpen((v) => !v || !inline);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' || inline) return;
          e.preventDefault();
          enter();
        }}
      >
        {icon && <Icon name={icon} />}
        <span className="row-t">{label}</span>
        <Icon name={inline && open ? 'down' : 'next'} size="sm" />
      </button>
      {inline ? (
        open && <div className="submenu-inline">{children}</div>
      ) : (
        <Popover
          open={open}
          onClose={back}
          anchor={btn}
          owner={ref}
          side="right"
          align="start"
          offset={2}
          sheet={false}
          role="menu"
          className="menu submenu"
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              back();
            } else moveFocus(e, close);
          }}
        >
          <div {...hover}>
            <CloseMenu value={close}>{children}</CloseMenu>
          </div>
        </Popover>
      )}
    </div>
  );
}

export const MenuLine = () => <div className="hr" role="separator" />;
export const MenuLabel = ({ children }: { children: ReactNode }) => <div className="menu-label">{children}</div>;

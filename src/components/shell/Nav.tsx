import { useRef, useState } from 'react';
import { openSettings } from '../../lib/nav';
import { toggleMode, useTheme } from '../../theme/runtime';
import { useTabs } from '../../store/tabs';
import { Icon, type IconName } from '../../ui/Icon';
import { AppStatus } from './AppStatus';
import { DocsMenu } from './DocsMenu';
import { LookButton } from './LookButton';
import { TabStrip } from './TabStrip';
import { useOpenDocs } from './useOpenDocs';

function Logo() {
  return (
    <svg className="logo" viewBox="0 0 64 64" aria-hidden="true">
      <path d="M8 15a4 4 0 014-4h15a4 4 0 014 4v34a4 4 0 01-4 4H12a4 4 0 01-4-4zM33 15a4 4 0 014-4h15a4 4 0 014 4v34a4 4 0 01-4 4H37a4 4 0 01-4-4z" />
      <path className="logo-arc" d="M18 34C18 18 46 18 46 34" />
    </svg>
  );
}

function NavItem({ icon, label, on, tip, onClick }: { icon: IconName; label: string; on?: boolean; tip?: string; onClick: () => void }) {
  return (
    <button type="button" className="navitem" aria-current={on ? 'page' : undefined} data-tip={tip} onClick={onClick}>
      <u>
        <Icon name={icon} on={on} />
      </u>
      <span>{label}</span>
    </button>
  );
}

/** 单栏导航里回到论文的入口：点名字回去，点箭头换一篇。 */
function OpenDocsButton() {
  const docs = useOpenDocs();
  const lastDocId = useTabs((s) => s.lastDocId);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const last = docs.find((d) => d.id === lastDocId) ?? docs.at(-1);
  if (!last) return null;
  return (
    <div className="opendoc">
      <button type="button" className="navitem" title={last.title} onClick={() => useTabs.getState().activateDoc(last.id)}>
        <Icon name="book" size="sm" />
        <span className="clip">{last.title}</span>
      </button>
      {docs.length > 1 && (
        <button ref={ref} type="button" className="tool sm" aria-label={`已打开 ${docs.length} 篇文献`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <Icon name="down" size="sm" />
        </button>
      )}
      <DocsMenu open={open} onClose={() => setOpen(false)} anchor={ref} align="end" />
    </div>
  );
}

function TabsMenuButton() {
  const count = useTabs((s) => s.tabs.length);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  if (!count) return null;
  return (
    <>
      <button ref={ref} type="button" className="tool" data-tip="已打开的文献" aria-label={`已打开 ${count} 篇文献`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="num">{count}</span>
        <Icon name="down" size="sm" />
      </button>
      <DocsMenu open={open} onClose={() => setOpen(false)} anchor={ref} align="end" />
    </>
  );
}

function ModeButton() {
  const dark = useTheme((s) => s.dark);
  return (
    <button type="button" className="tool" data-tip={dark ? '切换为浅色模式' : '切换为深色模式'} aria-label={dark ? '切换为浅色模式' : '切换为深色模式'} onClick={toggleMode}>
      <Icon name={dark ? 'moon' : 'sun'} />
    </button>
  );
}

export function Nav() {
  const nav = useTheme((s) => s.layout.nav);
  const kind = useTabs((s) => s.active.kind);
  const lastDocId = useTabs((s) => s.lastDocId);
  const { activateLibrary, activateNotes, activateDoc } = useTabs.getState();
  return (
    <header className="nav zone-top" data-tip-side={nav === 'rail' ? 'right' : undefined}>
      <Logo />
      <nav aria-label="主导航">
        <NavItem icon="library" label="文库" on={kind === 'library'} onClick={activateLibrary} />
        {nav === 'rail' && <NavItem icon="book" label="阅读" on={kind === 'doc'} onClick={() => (lastDocId ? activateDoc(lastDocId) : activateLibrary())} />}
        <NavItem icon="notes" label="笔记" on={kind === 'notes'} onClick={activateNotes} />
      </nav>
      {nav === 'tabs' ? <TabStrip /> : nav === 'bar' ? <OpenDocsButton /> : null}
      <div className="nav-end">
        <AppStatus />
        {nav === 'tabs' && <TabsMenuButton />}
        {nav === 'tabs' && <ModeButton />}
        {kind !== 'doc' && <LookButton />}
        <button type="button" className="tool dual" data-tip={nav === 'rail' ? undefined : '设置'} aria-label="设置" onClick={() => openSettings('providers')}>
          <Icon name="settings" />
          <span className="t">设置</span>
        </button>
      </div>
    </header>
  );
}

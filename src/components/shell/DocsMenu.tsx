import { useTabs } from '../../store/tabs';
import { Icon } from '../../ui/Icon';
import { Menu, MenuItem, MenuLine } from '../../ui/Menu';
import type { Anchor } from '../../ui/Popover';
import { useOpenDocs, type OpenDoc } from './useOpenDocs';

export function DocJob({ doc }: { doc: OpenDoc }) {
  if (doc.job === 'running') return <span className="spin" role="img" aria-label="正在翻译" />;
  return <Icon name={doc.job === 'paused' ? 'pause' : 'file'} size="sm" />;
}

/** 已打开的论文：切换、关闭。 */
export function DocsMenu({ open, onClose, anchor, align = 'start' }: { open: boolean; onClose: () => void; anchor: Anchor; align?: 'start' | 'end' }) {
  const docs = useOpenDocs();
  const current = docs.find((d) => d.active);
  const { activateDoc, activateLibrary, closeTab, closeOthers, closeAll } = useTabs.getState();
  return (
    <Menu open={open && docs.length > 0} onClose={onClose} anchor={anchor} align={align} label="已打开的论文" className="docs-menu">
      {docs.map((d) => (
        <div key={d.id} className="docs-row">
          <button
            type="button"
            role="menuitemradio"
            aria-checked={d.active}
            aria-current={d.active || undefined}
            className="row"
            title={d.title}
            onClick={() => {
              activateDoc(d.id);
              onClose();
            }}
          >
            <DocJob doc={d} />
            <span className="row-t">{d.title}</span>
          </button>
          <button type="button" className="tool sm" aria-label={`关闭 ${d.title}`} data-tip="关闭" onClick={() => closeTab(d.id)}>
            <Icon name="close" size="sm" />
          </button>
        </div>
      ))}
      <MenuLine />
      <MenuItem icon="library" onSelect={activateLibrary}>
        从文库里打开
      </MenuItem>
      {current && docs.length > 1 && <MenuItem onSelect={() => closeOthers(current.id)}>只留下这一篇</MenuItem>}
      <MenuItem onSelect={closeAll}>全部关闭</MenuItem>
    </Menu>
  );
}

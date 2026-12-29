import { useRef, useState } from 'react';
import type { Collection, DocRecord, ReadStatus } from '../../db/db';
import { formatCitation } from '../../library/citation';
import { STATUS_LABEL } from '../../library/format';
import { addTags, deleteTrashed, removeFromCollection, restoreDocs, setStatus, trashDocs } from '../../library/service';
import { openDocTab } from '../../lib/nav';
import { useLibrary } from '../../store/library';
import { useTabs } from '../../store/tabs';
import { askText, confirmAction, toast } from '../../ui/feedback';
import { Icon } from '../../ui/Icon';
import { Menu, MenuItem, MenuLine } from '../../ui/Menu';
import { usePresence } from '../../ui/usePresence';
import { exportBib } from './cite';
import { CollectionItems } from './DocMenu';

/** 选中几篇以后，从底下浮出来的一条 */
export function BulkBar({ docs, collections, isTrash, busy, onDownload }: { docs: DocRecord[]; collections: Collection[]; isTrash: boolean; busy: boolean; onDownload: (docs: DocRecord[]) => void }) {
  const ids = useLibrary((s) => s.checked);
  const view = useLibrary((s) => s.view);
  const { setChecked } = useLibrary.getState();
  const { mounted, state } = usePresence(ids.length > 0);
  const [count, setCount] = useState(ids.length);
  if (ids.length && count !== ids.length) setCount(ids.length);
  const [menu, setMenu] = useState<'collection' | 'more' | null>(null);
  const colRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  if (!mounted) return null;

  const picked = docs.filter((d) => ids.includes(d.id));
  const withPdf = picked.filter((d) => d.hasPdf);
  const close = () => setMenu(null);

  const tag = async () => {
    const text = await askText({ title: `给 ${ids.length} 篇论文加标签`, label: '标签，几个标签用逗号分开', confirm: '加上' });
    if (text) void addTags(ids, text.split(/[,，]/)).then(() => toast('标签加上了'));
  };
  const cite = (style: 'gbt7714' | 'apa') => {
    void navigator.clipboard.writeText(picked.map((d, i) => (style === 'gbt7714' ? `[${i + 1}] ` : '') + formatCitation(d.meta, style)).join('\n'));
    toast(`${picked.length} 条引用已复制`);
  };
  const trash = async () => {
    for (const id of ids) useTabs.getState().closeTab(id);
    await trashDocs(ids);
    setChecked([]);
    toast(`${ids.length} 篇移到回收站了`, 'trash');
  };
  const destroy = async () => {
    if (!(await confirmAction({ title: `彻底删除 ${ids.length} 篇论文？`, body: 'PDF、笔记和翻译缓存一起删，找不回来。', confirm: '彻底删除', danger: true }))) return;
    await deleteTrashed(ids);
    setChecked([]);
  };

  return (
    <div className="bulkbar" role="toolbar" aria-label="选中的论文" data-state={state}>
      <b className="num">选了 {count} 篇</b>
      <i className="vr" />
      {isTrash ? (
        <>
          <button type="button" className="tool" onClick={() => void restoreDocs(ids).then(() => (setChecked([]), toast('放回文库了')))}>
            放回文库
          </button>
          <button type="button" className="tool" onClick={() => void destroy()}>
            彻底删除
          </button>
        </>
      ) : (
        <>
          <button type="button" className="tool" disabled={!withPdf.length} onClick={() => withPdf.forEach((d, i) => openDocTab(d.id, { title: d.title, background: i > 0 }))}>
            打开
          </button>
          <button ref={colRef} type="button" className="tool" aria-haspopup="menu" aria-expanded={menu === 'collection'} onClick={() => setMenu(menu === 'collection' ? null : 'collection')}>
            放进分类
          </button>
          <Menu open={menu === 'collection'} onClose={close} anchor={colRef} label="放进分类">
            <CollectionItems ids={ids} collections={collections} onDone={close} />
          </Menu>
          <button type="button" className="tool" onClick={() => void tag()}>
            加标签
          </button>
          <button ref={moreRef} type="button" className="tool" aria-label="更多" aria-haspopup="menu" aria-expanded={menu === 'more'} onClick={() => setMenu(menu === 'more' ? null : 'more')}>
            <Icon name="more" />
          </button>
          <Menu open={menu === 'more'} onClose={close} anchor={moreRef} align="end" label="更多">
            <MenuItem onSelect={() => setChecked(picked.length === docs.length ? [] : docs.map((d) => d.id))}>{picked.length === docs.length ? '全不选' : `全选这里的 ${docs.length} 篇`}</MenuItem>
            <MenuLine />
            {(['unread', 'reading', 'done'] as ReadStatus[]).map((s) => (
              <MenuItem key={s} onSelect={() => void setStatus(ids, s)}>
                标成“{STATUS_LABEL[s]}”
              </MenuItem>
            ))}
            <MenuLine />
            <MenuItem icon="download" disabled={busy || !withPdf.length} onSelect={() => onDownload(withPdf)}>
              下载 PDF
            </MenuItem>
            <MenuItem icon="quote" onSelect={() => cite('gbt7714')}>
              复制 GB/T 7714
            </MenuItem>
            <MenuItem icon="quote" onSelect={() => cite('apa')}>
              复制 APA
            </MenuItem>
            <MenuItem icon="quote" onSelect={() => exportBib(picked)}>
              下载 BibTeX
            </MenuItem>
            <MenuLine />
            {view.kind === 'collection' && view.id && (
              <MenuItem onSelect={() => void removeFromCollection(ids, view.id!).then(() => toast('从这个分类里拿出来了'))}>从这个分类里拿出来</MenuItem>
            )}
            <MenuItem icon="trash" danger onSelect={() => void trash()}>
              移到回收站
            </MenuItem>
          </Menu>
        </>
      )}
      <button type="button" className="tool" aria-label="不选了" data-tip="不选了" onClick={() => setChecked([])}>
        <Icon name="close" />
      </button>
    </div>
  );
}

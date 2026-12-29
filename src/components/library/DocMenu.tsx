import { useMemo, useState, type CSSProperties } from 'react';
import type { Collection, DocRecord, ReadStatus } from '../../db/db';
import { formatCitation } from '../../library/citation';
import { STATUS_LABEL } from '../../library/format';
import { addToCollection, createCollection, deleteTrashed, flattenCollectionTree, removeFromCollection, restoreDocs, setStarred, setStatus, trashDocs } from '../../library/service';
import { openDocTab } from '../../lib/nav';
import { useLibrary } from '../../store/library';
import { useTabs } from '../../store/tabs';
import { askText, confirmAction, toast } from '../../ui/feedback';
import { Icon } from '../../ui/Icon';
import { Menu, MenuItem, MenuLine, SubMenu } from '../../ui/Menu';
import { Seg } from '../../ui/Seg';
import { exportBib } from './cite';

export interface MenuAt {
  doc: DocRecord;
  x: number;
  y: number;
}

const many = (n: number) => (n > 1 ? `${n} 篇论文` : '这篇论文');

/** 选一个分类放进去，或者当场新建一个。单篇时已经在里面的打勾，再点一下拿出来。 */
export function CollectionItems({ ids, collections, inside, onDone }: { ids: string[]; collections: Collection[]; inside?: string[]; onDone: () => void }) {
  const [q, setQ] = useState('');
  const tree = useMemo(() => flattenCollectionTree(collections), [collections]);
  const shown = q.trim() ? tree.filter(({ col }) => col.name.toLowerCase().includes(q.trim().toLowerCase())) : tree;
  const put = async (col: Collection) => {
    onDone();
    if (inside?.includes(col.id)) {
      await removeFromCollection(ids, col.id);
      toast(`已从「${col.name}」移除`);
    } else {
      await addToCollection(ids, col.id);
      toast(`已将${many(ids.length)}加入「${col.name}」`);
    }
  };
  const create = async () => {
    onDone();
    const name = await askText({ title: '新建分类', label: '名称', confirm: '新建并加入' });
    if (!name) return;
    await addToCollection(ids, (await createCollection(name)).id);
    toast(`已将${many(ids.length)}加入「${name}」`);
  };
  return (
    <>
      {tree.length > 8 && (
        <div className="search menu-find">
          <Icon name="search" size="sm" />
          <input placeholder="筛选分类" aria-label="筛选分类" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        </div>
      )}
      {shown.map(({ col, depth }) => (
        <button key={col.id} type="button" role="menuitemcheckbox" aria-checked={!!inside?.includes(col.id)} className="row" style={{ '--depth': q ? 0 : Math.min(depth, 4) } as CSSProperties} onClick={() => void put(col)}>
          <Icon name="folder" />
          <span className="row-t">{col.name}</span>
          {inside?.includes(col.id) && <Icon name="check" size="sm" />}
        </button>
      ))}
      {tree.length > 0 && <MenuLine />}
      <button type="button" role="menuitem" className="row" onClick={() => void create()}>
        <Icon name="plus" />
        <span className="row-t">新建分类</span>
      </button>
    </>
  );
}

export function DocMenu({ at, docs, collections, onClose, onRename, onDownload }: {
  at: MenuAt | null;
  docs: DocRecord[];
  collections: Collection[];
  onClose: () => void;
  onRename: (id: string) => void;
  onDownload: (docs: DocRecord[]) => void;
}) {
  const checked = useLibrary((s) => s.checked);
  const view = useLibrary((s) => s.view);
  const { select } = useLibrary.getState();
  const doc = at?.doc;
  const targets = doc && checked.includes(doc.id) && checked.length > 1 ? docs.filter((d) => checked.includes(d.id)) : doc ? [doc] : [];
  const ids = targets.map((d) => d.id);
  const several = targets.length > 1;
  const withPdf = targets.filter((d) => d.hasPdf);
  const inCollection = view.kind === 'collection' ? view.id : undefined;

  const copy = (style: 'gbt7714' | 'apa') => {
    void navigator.clipboard.writeText(targets.map((d) => formatCitation(d.meta, style)).join('\n'));
    toast('引用已复制');
  };
  const trash = async () => {
    for (const id of ids) useTabs.getState().closeTab(id);
    if (ids.includes(useLibrary.getState().selectedId ?? '')) select(null);
    useLibrary.getState().setChecked([]);
    await trashDocs(ids);
    toast(`已将${many(ids.length)}移至回收站`, 'trash');
  };
  const destroy = async () => {
    if (!(await confirmAction({ title: `彻底删除${many(ids.length)}？`, body: '将永久删除 PDF、笔记与翻译缓存，此操作不可恢复。', confirm: '彻底删除', danger: true }))) return;
    if (ids.includes(useLibrary.getState().selectedId ?? '')) select(null);
    await deleteTrashed(ids);
  };

  return (
    <Menu open={!!at} onClose={onClose} anchor={at ?? { x: 0, y: 0 }} label="论文">
      {doc?.deletedAt ? (
        <>
          <MenuItem icon="restore" onSelect={() => void restoreDocs(ids).then(() => toast('已还原至文库'))}>
            还原至文库
          </MenuItem>
          <MenuItem icon="info" onSelect={() => select(doc.id)}>
            查看详情
          </MenuItem>
          <MenuLine />
          <MenuItem icon="trash" danger onSelect={() => void destroy()}>
            彻底删除
          </MenuItem>
        </>
      ) : (
        doc && (
          <>
            {withPdf.length > 0 && (
              <>
                <MenuItem icon="book" onSelect={() => withPdf.forEach((d, i) => openDocTab(d.id, { title: d.title, background: i > 0 }))}>
                  {several ? `打开这 ${withPdf.length} 篇` : '打开'}
                </MenuItem>
                {!several && <MenuItem onSelect={() => openDocTab(doc.id, { title: doc.title, background: true })}>在后台打开</MenuItem>}
              </>
            )}
            {!several && (
              <MenuItem icon="info" onSelect={() => select(doc.id)}>
                查看详情
              </MenuItem>
            )}
            {!several && (
              <MenuItem icon="edit" onSelect={() => onRename(doc.id)}>
                重命名
              </MenuItem>
            )}
            <MenuLine />
            <SubMenu icon="folder" label="添加到分类">
              <CollectionItems ids={ids} collections={collections} inside={several ? undefined : doc.collectionIds} onDone={onClose} />
            </SubMenu>
            {inCollection && (
              <MenuItem onSelect={() => void removeFromCollection(ids, inCollection).then(() => toast('已从当前分类移除'))}>从当前分类移除</MenuItem>
            )}
            <MenuItem icon="star" onSelect={() => void setStarred(ids, !doc.starred)}>
              {doc.starred ? '取消星标' : '添加星标'}
            </MenuItem>
            <div className="menu-tools">
              <Seg<ReadStatus>
                label="阅读状态"
                value={doc.status}
                onChange={(s) => {
                  void setStatus(ids, s);
                  onClose();
                }}
                options={(['unread', 'reading', 'done'] as const).map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
              />
            </div>
            <MenuLine />
            <SubMenu icon="quote" label="引用">
              <MenuItem onSelect={() => copy('gbt7714')}>复制 GB/T 7714</MenuItem>
              <MenuItem onSelect={() => copy('apa')}>复制 APA</MenuItem>
              <MenuItem onSelect={() => exportBib(targets)}>下载 BibTeX</MenuItem>
            </SubMenu>
            {withPdf.length > 0 && (
              <MenuItem icon="download" onSelect={() => onDownload(withPdf)}>
                下载 PDF
              </MenuItem>
            )}
            <MenuLine />
            <MenuItem icon="trash" danger onSelect={() => void trash()}>
              移至回收站
            </MenuItem>
          </>
        )
      )}
    </Menu>
  );
}

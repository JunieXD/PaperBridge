import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Collection, DocRecord } from '../../db/db';
import { scanDataTransfer, type FolderScanResult } from '../../library/folder';
import {
  addToCollection,
  createCollection,
  deleteCollection,
  deleteCollectionAndDocs,
  flattenCollectionTree,
  getDescendantCollectionIds,
  moveCollection,
  renameCollection,
  renameTag,
} from '../../library/service';
import { useLibrary, type LibraryView } from '../../store/library';
import { TAG_COLORS, useSettings } from '../../store/settings';
import { askText, confirmAction, toast } from '../../ui/feedback';
import { Icon, type IconName } from '../../ui/Icon';
import { Menu, MenuItem, MenuLabel, MenuLine } from '../../ui/Menu';
import { COLLECTION_TYPE, DOCS_TYPE } from './drag';
import { isRecentDoc } from './filter';

const TAGS_SHOWN = 10;
const FILTER_FROM = 8;
type At = { x: number; y: number };

interface Props {
  docs: DocRecord[];
  trashed: number;
  duplicates: number;
  collections: Collection[];
  /** 选了以后要不要收起（窄屏上它盖着列表） */
  onPicked: () => void;
  onDropFolder: (scan: Promise<FolderScanResult>, parentId: string | null) => void;
  onAdd: () => void;
}

function NameInput({ initial = '', label, onDone }: { initial?: string; label: string; onDone: (name: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const done = (name: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(name);
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollIntoView({ block: 'nearest' });
    el.focus({ preventScroll: true });
    el.select();
  }, []);
  return (
    <input
      ref={ref}
      className="input sm side-name"
      autoFocus
      aria-label={label}
      placeholder={label}
      defaultValue={initial}
      onBlur={(e) => done(e.target.value.trim() || null)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          done(e.currentTarget.value.trim() || null);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          done(null);
        }
      }}
    />
  );
}

export function Sidebar({ docs, trashed, duplicates, collections, onPicked, onDropFolder, onAdd }: Props) {
  const { view, expandedCols } = useLibrary();
  const { setColExpanded, setView: rawSetView } = useLibrary.getState();
  const tagColors = useSettings((s) => s.tagColors ?? {});
  const setTagColor = useSettings((s) => s.setTagColor);
  /** 正在哪里新建：null 是最上层，字符串是某个分类下面，undefined 是没在建 */
  const [adding, setAdding] = useState<string | null | undefined>(undefined);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [allTags, setAllTags] = useState(false);
  const [colMenu, setColMenu] = useState<({ col: Collection } & At) | null>(null);
  const [tagMenu, setTagMenu] = useState<({ tag: string } & At) | null>(null);

  const go = (v: LibraryView) => {
    rawSetView(v);
    onPicked();
  };
  const isOn = (v: LibraryView) => view.kind === v.kind && view.id === v.id;

  const tree = useMemo(() => flattenCollectionTree(collections), [collections]);
  const shown = useMemo(() => {
    const parent = new Map(collections.map((c) => [c.id, c.parentId ?? null]));
    const up = (id: string) => {
      const chain: string[] = [];
      for (let cur = parent.get(id) ?? null; cur && !chain.includes(cur); cur = parent.get(cur) ?? null) chain.push(cur);
      return chain;
    };
    const q = filter.trim().toLowerCase();
    if (!q) return tree.filter(({ col }) => up(col.id).every((id) => expandedCols[id] !== false));
    // 找到的分类连同上面几层一起留着，看得出它在哪
    const keep = new Set(collections.filter((c) => c.name.toLowerCase().includes(q)).flatMap((c) => [c.id, ...up(c.id)]));
    return tree.filter(({ col }) => keep.has(col.id));
  }, [tree, collections, expandedCols, filter]);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of collections) {
      const ids = getDescendantCollectionIds(collections, c.id);
      m.set(c.id, docs.filter((d) => d.collectionIds.some((id) => ids.has(id))).length);
    }
    return m;
  }, [collections, docs]);

  const tags = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of docs) for (const t of d.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m].sort((a, b) => Number(!tagColors[a[0]]) - Number(!tagColors[b[0]]) || a[0].localeCompare(b[0], 'zh'));
  }, [docs, tagColors]);
  const word = filter.trim().toLowerCase();
  const shownTags = word ? tags.filter(([t]) => t.toLowerCase().includes(word)) : allTags ? tags : tags.slice(0, TAGS_SHOWN);

  const parents = tree.filter((t) => t.hasChildren).map((t) => t.col.id);
  const allFolded = parents.every((id) => expandedCols[id] === false);

  const startAdding = (parentId: string | null) => {
    if (parentId) setColExpanded(parentId, true);
    setAdding(parentId);
  };
  const finishAdding = async (name: string | null) => {
    const parentId = adding ?? null;
    setAdding(undefined);
    if (name) go({ kind: 'collection', id: (await createCollection(name, parentId)).id });
  };
  const askRenameTag = async (tag: string) => {
    const name = await askText({ title: '重命名标签', label: '名称', value: tag, confirm: '保存' });
    if (name && name !== tag) void renameTag(tag, name);
  };
  const removeCollection = async (col: Collection, withDocs: boolean) => {
    const n = counts.get(col.id) ?? 0;
    const ok = await confirmAction(
      withDocs
        ? { title: `删除「${col.name}」及其中的文献？`, body: `${n ? `${n} 篇文献将一并移至回收站，可随时还原。` : ''}子分类也会同步删除。`, confirm: '删除', danger: true }
        : { title: `删除分类「${col.name}」？`, body: '分类内的文献不会被删除，子分类将同步删除。', confirm: '删除' },
    );
    if (!ok) return;
    const gone = getDescendantCollectionIds(collections, col.id);
    void (withDocs ? deleteCollectionAndDocs(col.id) : deleteCollection(col.id));
    if (view.kind === 'collection' && view.id && gone.has(view.id)) go({ kind: 'all' });
  };

  /** 能接住论文、别的分类、从电脑里拖来的文件夹 */
  const dropInto = (id: string | null) => ({
    'data-drop': over === (id ?? '') || undefined,
    onDragOver: (e: React.DragEvent) => {
      if (![DOCS_TYPE, COLLECTION_TYPE, 'Files'].some((t) => e.dataTransfer.types.includes(t))) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(id ?? '');
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => {
      setOver(null);
      const dragged = e.dataTransfer.getData(DOCS_TYPE);
      const moved = e.dataTransfer.getData(COLLECTION_TYPE);
      if (dragged && id) {
        const ids = JSON.parse(dragged) as string[];
        void addToCollection(ids, id).then(() => toast(ids.length > 1 ? `已将 ${ids.length} 篇文献加入分类` : '已加入分类'));
      } else if (moved && moved !== id) {
        void moveCollection(moved, id);
        if (id) setColExpanded(id, true);
      } else if (e.dataTransfer.files.length || e.dataTransfer.items?.length) {
        onDropFolder(scanDataTransfer(e.dataTransfer), id);
      } else return;
      e.preventDefault();
      e.stopPropagation();
    },
  });

  const system = (v: LibraryView, icon: IconName, label: string, count: number, extra: object = {}) => (
    <button type="button" className="row" aria-current={isOn(v) || undefined} onClick={() => go(v)} {...extra}>
      <Icon name={icon} />
      <span className="row-t">{label}</span>
      <small>{count}</small>
    </button>
  );

  return (
    <>
      <div className="side-fixed">
        <button type="button" className="fab" onClick={onAdd}>
          <Icon name="plus" />
          添加论文
        </button>
        {system({ kind: 'all' }, 'library', '全部论文', docs.length, dropInto(null))}
        {system({ kind: 'recent' }, 'clock', '最近读过', docs.filter(isRecentDoc).length)}
        {system({ kind: 'unfiled' }, 'inbox', '未分类', docs.filter((d) => !d.collectionIds.length).length)}
        {(duplicates > 0 || view.kind === 'duplicates') && system({ kind: 'duplicates' }, 'copy', '重复条目', duplicates)}
      </div>

      <div className="side-list scroll">
        <div className="cap">
          <span className="grow">分类</span>
          {parents.length > 0 && (
            <button type="button" className="tool sm" aria-label={allFolded ? '全部展开' : '全部收起'} data-tip={allFolded ? '全部展开' : '全部收起'} onClick={() => parents.forEach((id) => setColExpanded(id, allFolded))}>
              <Icon name={allFolded ? 'next' : 'down'} size="sm" />
            </button>
          )}
          <button type="button" className="tool sm" aria-label="新建分类" data-tip="新建分类" onClick={() => startAdding(null)}>
            <Icon name="plus" size="sm" />
          </button>
        </div>
        {collections.length + tags.length >= FILTER_FROM && (
          <div className="search side-find">
            <Icon name="search" size="sm" />
            <input placeholder="找分类和标签" aria-label="找分类和标签" value={filter} onChange={(e) => setFilter(e.target.value)} />
            {filter && (
              <button type="button" className="tool" aria-label="清空" onClick={() => setFilter('')}>
                <Icon name="close" size="sm" />
              </button>
            )}
          </div>
        )}
        {adding === null && <NameInput label="新分类的名字" onDone={(n) => void finishAdding(n)} />}
        {shown.map(({ col: c, depth, hasChildren }) => {
          const open = !!word || expandedCols[c.id] !== false;
          const v: LibraryView = { kind: 'collection', id: c.id };
          return (
            <div key={c.id} style={{ '--depth': Math.min(depth, 5) } as CSSProperties}>
              {renaming === c.id ? (
                <NameInput
                  initial={c.name}
                  label="分类的名字"
                  onDone={(name) => {
                    setRenaming(null);
                    if (name && name !== c.name) void renameCollection(c.id, name);
                  }}
                />
              ) : (
                <div className="tree-row" {...dropInto(c.id)}>
                  {hasChildren && (
                    <button type="button" className="toc-fold" aria-label={open ? '收起' : '展开'} aria-expanded={open} onClick={() => setColExpanded(c.id, !open)}>
                      <Icon name="next" size="sm" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="row"
                    title={c.name}
                    aria-current={isOn(v) || undefined}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(COLLECTION_TYPE, c.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onClick={() => go(v)}
                    onDoubleClick={() => setRenaming(c.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setColMenu({ col: c, x: e.clientX, y: e.clientY });
                    }}
                  >
                    <Icon name="folder" />
                    <span className="row-t">{c.name}</span>
                    <small>{counts.get(c.id) ?? 0}</small>
                  </button>
                  <button
                    type="button"
                    className="tool sm row-more"
                    aria-label={`${c.name} 的更多操作`}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setColMenu({ col: c, x: r.left, y: r.bottom + 4 });
                    }}
                  >
                    <Icon name="more" size="sm" />
                  </button>
                </div>
              )}
              {adding === c.id && (
                <div className="tree-in">
                  <NameInput label="子分类的名字" onDone={(n) => void finishAdding(n)} />
                </div>
              )}
            </div>
          );
        })}
        {!collections.length && adding === undefined && <p className="hint side-note">可按课题建立分类，同一文献支持同时关联多个分类。</p>}
        {word && !shown.length && !shownTags.length && <p className="hint side-note">没有找到</p>}

        {shownTags.length > 0 && <div className="cap">标签</div>}
        {shownTags.map(([t, n]) => {
          const v: LibraryView = { kind: 'tag', id: t };
          return (
            <button
              key={t}
              type="button"
              className="row"
              title={t}
              aria-current={isOn(v) || undefined}
              onClick={() => go(isOn(v) ? { kind: 'all' } : v)}
              onDoubleClick={() => void askRenameTag(t)}
              onContextMenu={(e) => {
                e.preventDefault();
                setTagMenu({ tag: t, x: e.clientX, y: e.clientY });
              }}
            >
              <span className="tag-mark">
                <i className="dot" data-c={tagColors[t]} />
              </span>
              <span className="row-t">{t}</span>
              <small>{n}</small>
            </button>
          );
        })}
        {!word && tags.length > TAGS_SHOWN && (
          <button type="button" className="row dim" onClick={() => setAllTags((v) => !v)}>
            <span className="row-t">{allTags ? '收起部分标签' : `展开其余 ${tags.length - TAGS_SHOWN} 个标签`}</span>
          </button>
        )}
      </div>

      <div className="side-fixed">{system({ kind: 'trash' }, 'trash', '回收站', trashed)}</div>

      <Menu open={!!colMenu} onClose={() => setColMenu(null)} anchor={colMenu ?? { x: 0, y: 0 }} label="分类">
        {colMenu && (
          <>
            <MenuItem icon="plus" onSelect={() => startAdding(colMenu.col.id)}>
              新建子分类
            </MenuItem>
            <MenuItem icon="edit" onSelect={() => setRenaming(colMenu.col.id)}>
              改名
            </MenuItem>
            {colMenu.col.parentId && <MenuItem onSelect={() => void moveCollection(colMenu.col.id, null)}>移到最上层</MenuItem>}
            <MenuLine />
            <MenuItem icon="trash" onSelect={() => void removeCollection(colMenu.col, false)}>
              仅删除分类（保留文献）
            </MenuItem>
            <MenuItem icon="trash" danger onSelect={() => void removeCollection(colMenu.col, true)}>
              删除分类及文献
            </MenuItem>
          </>
        )}
      </Menu>
      <Menu open={!!tagMenu} onClose={() => setTagMenu(null)} anchor={tagMenu ?? { x: 0, y: 0 }} label="标签">
        {tagMenu && (
          <>
            <MenuLabel>颜色</MenuLabel>
            <div className="menu-tools">
              {TAG_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="swatch"
                  data-c={c.id}
                  aria-label={c.label}
                  data-tip={c.label}
                  aria-pressed={tagColors[tagMenu.tag] === c.id}
                  onClick={() => {
                    setTagColor(tagMenu.tag, tagColors[tagMenu.tag] === c.id ? null : c.id);
                    setTagMenu(null);
                  }}
                />
              ))}
            </div>
            <MenuLine />
            <MenuItem icon="edit" onSelect={() => void askRenameTag(tagMenu.tag)}>
              改名
            </MenuItem>
          </>
        )}
      </Menu>
    </>
  );
}

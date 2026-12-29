import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { listCollectionsSorted, listDocsSafe, listNoteDocIds, type DocRecord } from '../../db/db';
import { scanDataTransfer, type FolderScanResult } from '../../library/folder';
import { STATUS_LABEL } from '../../library/format';
import { deleteTrashed, findDuplicateGroups, getDescendantCollectionIds, importFolderPdfs, importPdfFile, indexAll, restoreDocs, searchFullText, type TextHit } from '../../library/service';
import { openSettings } from '../../lib/nav';
import { useAndroidBack } from '../../lib/useAndroidBack';
import { exportDocsPdfBatch } from '../../services/export';
import { useLibrary, type SortKey, type StatusFilter } from '../../store/library';
import { useSettings } from '../../store/settings';
import { useTabs } from '../../store/tabs';
import { useTheme } from '../../theme/runtime';
import { confirmAction, toast } from '../../ui/feedback';
import { Icon } from '../../ui/Icon';
import { Menu, MenuItem, MenuLine } from '../../ui/Menu';
import { Pane } from '../../ui/Pane';
import { Seg } from '../../ui/Seg';
import { NARROW, TOUCH, useMedia } from '../../ui/useMedia';
import { usePaneWidth } from '../../ui/usePaneWidth';
import { BulkBar } from './BulkBar';
import { DocDetail } from './DocDetail';
import { DocList } from './DocList';
import { DocMenu, type MenuAt } from './DocMenu';
import { isRecentDoc, matchesQuery, reuseUnchanged, SORTS } from './filter';
import { ImportDialog } from './ImportDialog';
import { Sidebar } from './Sidebar';

function SortMenu() {
  const sort = useLibrary((s) => s.sort);
  const desc = useLibrary((s) => s.sortDesc);
  const { setSort } = useLibrary.getState();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button" className="tool sorter" aria-haspopup="menu" aria-expanded={open} aria-label={`按${SORTS[sort].label}排`} onClick={() => setOpen((v) => !v)}>
        {SORTS[sort].label}
        <Icon name={desc ? 'down' : 'up'} size="sm" />
      </button>
      <Menu open={open} onClose={() => setOpen(false)} anchor={ref} align="end" label="排序">
        {(Object.keys(SORTS) as SortKey[]).map((k) => (
          <MenuItem key={k} checked={sort === k} onSelect={() => sort !== k && setSort(k)}>
            {SORTS[k].label}
          </MenuItem>
        ))}
        <MenuLine />
        <MenuItem icon="sort" onSelect={() => setSort(sort)}>
          倒过来排
        </MenuItem>
      </Menu>
    </>
  );
}

export function LibraryPage() {
  const [reuse] = useState(() => reuseUnchanged<DocRecord>());
  const docs = useLiveQuery(() => listDocsSafe().then(reuse), []);
  const collections = useLiveQuery(() => listCollectionsSorted(), []);
  const noteDocIds = useLiveQuery(() => listNoteDocIds(), []);
  const lib = useLibrary();
  const openTabs = useTabs((s) => s.tabs);
  /** 去看论文时这一页只是藏起来，没有卸下 */
  const visible = useTabs((s) => s.active.kind === 'library');
  const hasProvider = useSettings((s) => s.providers.length > 0);
  const dense = useTheme((s) => s.layout.nav === 'tabs');
  const narrow = useMedia(NARROW);
  const touch = useMedia(TOUCH);
  const [importOpen, setImportOpen] = useState(false);
  const [dropOver, setDropOver] = useState(false);
  const [busy, setBusy] = useState('');
  const [indexing, setIndexing] = useState('');
  const [hits, setHits] = useState<Map<string, TextHit[]> | null>(null);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const side = usePaneWidth({ key: 'paperbridge.libSideWidth', min: 170, max: 440, initial: 236, edge: 'right' });
  const info = usePaneWidth({ key: 'paperbridge.detailWidth', min: 300, max: () => Math.min(560, window.innerWidth - side.width - 420), initial: 372, edge: 'left' });

  const openDocIds = useMemo(() => new Set(openTabs.map((t) => t.docId)), [openTabs]);
  const docsWithNotes = useMemo(() => new Set(noteDocIds ?? []), [noteDocIds]);
  const colNames = useMemo(() => new Map((collections ?? []).map((c) => [c.id, c.name])), [collections]);
  const activeDocs = useMemo(() => (docs ?? []).filter((d) => !d.deletedAt), [docs]);
  const trashedDocs = useMemo(() => (docs ?? []).filter((d) => !!d.deletedAt), [docs]);
  const dupGroupIndex = useMemo(() => new Map(findDuplicateGroups(activeDocs).flatMap((g, i) => g.map((d) => [d.id, i + 1] as const))), [activeDocs]);

  // 勾着的论文被放回、移走或者同步删掉以后，就不再勾着
  useEffect(() => {
    if (!docs) return;
    const here = new Set((lib.view.kind === 'trash' ? trashedDocs : activeDocs).map((d) => d.id));
    const left = lib.checked.filter((id) => here.has(id));
    if (left.length !== lib.checked.length) useLibrary.getState().setChecked(left);
  }, [docs, activeDocs, trashedDocs, lib.view.kind, lib.checked]);

  useAndroidBack(() => setDrawer(false), drawer && visible);

  // 搜正文：停一下再查
  const q = lib.query.trim();
  useEffect(() => {
    if (!lib.fullText || q.length < 2) return;
    let off = false;
    const t = setTimeout(() => void searchFullText(q).then((h) => !off && setHits(h)), 300);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [q, lib.fullText, docs?.length]);

  const toggleFullText = async () => {
    const on = !lib.fullText;
    lib.setFullText(on);
    if (!on) return;
    setIndexing('正在准备搜索');
    await indexAll((d, t) => setIndexing(t ? `正在读正文，${d} / ${t} 篇` : ''));
    setIndexing('');
  };

  const isTrash = lib.view.kind === 'trash';
  const activeHits = lib.fullText && q.length >= 2 ? hits : null;

  // Base set of docs in the currently selected sidebar view (before stackable filter strip)
  const viewBase = useMemo(() => {
    const v = lib.view;
    if (v.kind === 'trash') return trashedDocs;
    if (v.kind === 'recent') return activeDocs.filter(isRecentDoc);
    if (v.kind === 'unfiled') return activeDocs.filter((d) => d.collectionIds.length === 0);
    if (v.kind === 'duplicates') return activeDocs.filter((d) => dupGroupIndex.has(d.id));
    if (v.kind === 'collection' && v.id) {
      const ids = getDescendantCollectionIds(collections ?? [], v.id);
      return activeDocs.filter((d) => d.collectionIds.some((c) => ids.has(c)));
    }
    if (v.kind === 'tag' && v.id) return activeDocs.filter((d) => d.tags.includes(v.id!));
    return activeDocs;
  }, [activeDocs, trashedDocs, lib.view, collections, dupGroupIndex]);

  const hasFilters = !isTrash && (lib.statusFilter !== 'all' || lib.onlyStarred || lib.onlyWithNotes || lib.onlyNoPdf);

  const shown = useMemo(() => {
    let list = viewBase.filter((d) => {
      if (!isTrash) {
        if (lib.statusFilter !== 'all' && d.status !== lib.statusFilter) return false;
        if (lib.onlyStarred && !d.starred) return false;
        if (lib.onlyWithNotes && !docsWithNotes.has(d.id)) return false;
        if (lib.onlyNoPdf && d.hasPdf) return false;
      }
      return matchesQuery(d, q) || !!activeHits?.get(d.id)?.length;
    });
    if (lib.view.kind === 'duplicates') {
      list = [...list].sort((a, b) => (dupGroupIndex.get(a.id) ?? 0) - (dupGroupIndex.get(b.id) ?? 0) || a.addedAt - b.addedAt);
    } else {
      list = [...list].sort(SORTS[lib.sort].compare);
      if (lib.sortDesc) list.reverse();
    }
    return list;
  }, [
    viewBase,
    isTrash,
    lib.statusFilter,
    lib.onlyStarred,
    lib.onlyWithNotes,
    lib.onlyNoPdf,
    docsWithNotes,
    q,
    activeHits,
    lib.view.kind,
    dupGroupIndex,
    lib.sort,
    lib.sortDesc,
  ]);

  const selected = docs?.find((d) => d.id === lib.selectedId) ?? null;
  // 收起的动画里还显示刚才那一篇
  const [shownDoc, setShownDoc] = useState(selected);
  if (selected && shownDoc !== selected) setShownDoc(selected);
  const closeInfo = () => useLibrary.getState().select(null);
  useAndroidBack(closeInfo, !!selected && narrow && visible);

  const downloadPdfs = async (targets: DocRecord[]) => {
    setBusy('正在准备 PDF');
    try {
      const { count, skipped } = await exportDocsPdfBatch(targets, setBusy);
      toast(`${count > 1 ? `${count} 篇打成一个包，开始下载了` : '开始下载了'}${skipped ? `，${skipped} 篇没有 PDF，跳过了` : ''}`, 'download');
    } catch (e) {
      toast(`没下载成：${e instanceof Error ? e.message : String(e)}`, 'err');
    } finally {
      setBusy('');
    }
  };

  const importFiles = async (files: File[]) => {
    const pdfs = files.filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
    if (!pdfs.length) return;
    const cid = lib.view.kind === 'collection' ? lib.view.id : undefined;
    let lastId = '';
    let lastLinkedTitle = '';
    let lastExistingTitle = '';
    let added = 0;
    let linked = 0;
    let alreadyHere = 0;
    for (let i = 0; i < pdfs.length; i++) {
      setBusy(`正在导入 ${i + 1} / ${pdfs.length}`);
      try {
        const res = await importPdfFile(pdfs[i], cid);
        lastId = res.docId;
        if (!res.duplicate) {
          added++;
        } else if (res.linkedToCollection) {
          linked++;
          lastLinkedTitle = res.title;
        } else {
          alreadyHere++;
          lastExistingTitle = res.title;
        }
      } catch (e) {
        toast(`${pdfs[i].name} 没导入成：${(e as Error).message}`, 'err');
      }
    }
    setBusy('');
    if (lastId) useLibrary.getState().select(lastId);
    if (added === 0 && linked === 1 && alreadyHere === 0) {
      toast(`文库里已经有「${lastLinkedTitle}」，也放进这个分类了`);
    } else if (added === 0 && linked > 0 && alreadyHere === 0) {
      toast(`${linked} 篇文库里已经有，也放进这个分类了`);
    } else if (added === 0 && linked === 0 && alreadyHere > 0) {
      toast(`${alreadyHere === 1 ? `「${lastExistingTitle}」` : `${alreadyHere} 篇`}本来就在${cid ? '这个分类' : '文库'}里`);
    } else if (added > 0) {
      toast([`导入了 ${added} 篇`, linked > 0 && `${linked} 篇本来就有，也放进这个分类了`, alreadyHere > 0 && `${alreadyHere} 篇本来就在这里`].filter(Boolean).join('，'));
    }
  };

  const importFolderScan = async (scanPromise: Promise<FolderScanResult>, explicitParentId?: string | null) => {
    setBusy('正在找文件夹里的 PDF');
    try {
      const scan = await scanPromise;
      if (!scan.items.length) {
        setBusy('');
        if (scan.ignoredCount > 0) toast(`里面没有 PDF，${scan.ignoredCount} 个别的文件跳过了`, 'info');
        return;
      }
      // Folder drops/uploads default to top-level (sibling with existing folders) unless a target parent
      // was explicitly chosen (via ImportDialog dropdown or dropping directly onto a sidebar folder).
      // Loose PDF drops still go into the currently open collection.
      const parentId =
        explicitParentId !== undefined
          ? explicitParentId
          : scan.hasFolders
            ? null
            : lib.view.kind === 'collection'
              ? lib.view.id ?? null
              : null;
      const summary = await importFolderPdfs(scan.items, {
        parentCollectionId: parentId,
        ignoredCount: scan.ignoredCount,
        onProgress: setBusy,
      });
      for (const cid of summary.touchedCollectionIds) {
        useLibrary.getState().setColExpanded(cid, true);
      }
      if (summary.lastDocId) useLibrary.getState().select(summary.lastDocId);
      setBusy('');
      toast(
        [
          (summary.added > 0 || (!summary.linked && !summary.alreadyHere)) && `导入了 ${summary.added} 篇`,
          summary.collectionsCreated > 0 && `新建了 ${summary.collectionsCreated} 个分类`,
          summary.linked > 0 && `${summary.linked} 篇本来就有，也放进对应的分类了`,
          summary.alreadyHere > 0 && `${summary.alreadyHere} 篇本来就在这里`,
          summary.ignored > 0 && `${summary.ignored} 个不是 PDF，跳过了`,
          summary.failed > 0 && `${summary.failed} 篇没导入成`,
        ]
          .filter(Boolean)
          .join('，'),
        summary.failed > 0 ? 'warn' : 'check',
      );
    } catch (e) {
      setBusy('');
      toast(`文件夹没导入成：${(e as Error).message}`, 'err');
    }
  };

  // Counts for stackable filter pills inside the current view
  const filterCounts = useMemo(() => {
    let unread = 0;
    let reading = 0;
    let done = 0;
    let starred = 0;
    let withNotes = 0;
    let noPdf = 0;
    for (const d of viewBase) {
      if (d.status === 'unread') unread++;
      else if (d.status === 'reading') reading++;
      else if (d.status === 'done') done++;
      if (d.starred) starred++;
      if (docsWithNotes.has(d.id)) withNotes++;
      if (!d.hasPdf) noPdf++;
    }
    return { unread, reading, done, starred, withNotes, noPdf };
  }, [viewBase, docsWithNotes]);

  const viewName = {
    all: '全部论文',
    recent: '最近读过',
    unfiled: '还没分类',
    duplicates: '可能重复',
    trash: '回收站',
    tag: lib.view.id ?? '',
    collection: colNames.get(lib.view.id ?? '') ?? '分类',
  }[lib.view.kind];

  const table = !narrow && (lib.layout === 'auto' ? dense : lib.layout === 'table');
  const setTable = (want: boolean) => lib.setLayout(want === dense ? 'auto' : want ? 'table' : 'list');
  const onRenamed = useCallback(() => setRenaming(null), []);
  const onMenu = useCallback((doc: DocRecord, x: number, y: number) => setMenu({ doc, x, y }), []);

  const empty = (
    <div className="empty">
      {!docs ? (
        <span className="spin" />
      ) : !activeDocs.length && !isTrash ? (
        <>
          <Icon name="upload" size="lg" />
          <p>
            {touch ? '选几个 PDF，或者一整个文件夹，放进文库。' : '把 PDF 或者整个文件夹拖进来。'}
            <br />
            文件夹里的子文件夹会变成分类。
          </p>
          <button type="button" className="btn primary" onClick={() => setImportOpen(true)}>
            添加论文
          </button>
        </>
      ) : isTrash ? (
        <p>回收站是空的</p>
      ) : lib.view.kind === 'duplicates' ? (
        <p>没有重复的论文</p>
      ) : hasFilters || q ? (
        <>
          <p>没有符合条件的论文</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              lib.clearFilters();
              lib.setQuery('');
            }}
          >
            清空条件
          </button>
        </>
      ) : lib.view.kind === 'unfiled' ? (
        <p>论文都分好类了</p>
      ) : (
        <p>{touch ? '这里还没有论文。在论文的菜单里选“放进分类”，就放进来了。' : '这里还没有论文。把它们拖到左边的分类上，就放进来了。'}</p>
      )}
    </div>
  );

  return (
    <div className="library" style={{ '--trail-w': `${info.width}px` } as CSSProperties}>
      <Pane side="lead" label="分类和标签" className="libside" open={!narrow || drawer} width={side.width} dragging={side.dragging} paneRef={side.paneRef} onDismiss={() => setDrawer(false)}>
        <Sidebar
          docs={activeDocs}
          trashed={trashedDocs.length}
          duplicates={dupGroupIndex.size}
          collections={collections ?? []}
          onPicked={() => setDrawer(false)}
          onDropFolder={(scan, parentId) => void importFolderScan(scan, parentId)}
          onAdd={() => setImportOpen(true)}
        />
        <div {...side.handle} />
      </Pane>

      <section
        className="libmain"
        data-drop={dropOver || undefined}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setDropOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOver(false);
        }}
        onDrop={(e) => {
          setDropOver(false);
          if (!e.dataTransfer.files.length && !e.dataTransfer.items?.length) return;
          e.preventDefault();
          void importFolderScan(scanDataTransfer(e.dataTransfer));
        }}
      >
        <div className="libbar">
          {narrow && (
            <button type="button" className="btn libbar-view" onClick={() => setDrawer(true)}>
              <span className="clip">{viewName}</span>
              <Icon name="down" size="sm" />
            </button>
          )}
          <div className="search libbar-find">
            <Icon name="search" />
            <input type="search" placeholder={lib.fullText ? '搜标题、作者、正文、译文、笔记' : '搜标题、作者、出处、标签'} aria-label="搜索" value={lib.query} onChange={(e) => lib.setQuery(e.target.value)} />
            {lib.query && (
              <button type="button" className="tool" aria-label="清空" onClick={() => lib.setQuery('')}>
                <Icon name="close" size="sm" />
              </button>
            )}
            <button type="button" className="tool" aria-pressed={lib.fullText} data-tip="连正文、译文和笔记一起搜" onClick={() => void toggleFullText()}>
              搜正文
            </button>
          </div>
          <button type="button" className="btn primary libbar-add" onClick={() => setImportOpen(true)}>
            <Icon name="plus" />
            <span>添加论文</span>
          </button>
          {!isTrash && (
            <div className="libbar-row">
              <Seg<StatusFilter>
                label="阅读状态"
                value={lib.statusFilter}
                onChange={lib.setStatusFilter}
                options={[
                  { value: 'all', label: '全部' },
                  ...(['unread', 'reading', 'done'] as const).map((s) => ({
                    value: s,
                    label: (
                      <>
                        {STATUS_LABEL[s]}
                        {filterCounts[s] > 0 && <small>{filterCounts[s]}</small>}
                      </>
                    ),
                  })),
                ]}
              />
              <button type="button" className="chip" aria-pressed={lib.onlyStarred} onClick={lib.toggleOnlyStarred}>
                星标{filterCounts.starred > 0 && <small>{filterCounts.starred}</small>}
              </button>
              <button type="button" className="chip" aria-pressed={lib.onlyWithNotes} onClick={lib.toggleOnlyWithNotes}>
                有笔记{filterCounts.withNotes > 0 && <small>{filterCounts.withNotes}</small>}
              </button>
              {(filterCounts.noPdf > 0 || lib.onlyNoPdf) && (
                <button type="button" className="chip" aria-pressed={lib.onlyNoPdf} onClick={lib.toggleOnlyNoPdf}>
                  缺 PDF<small>{filterCounts.noPdf}</small>
                </button>
              )}
              <span className="grow" />
              <span className="hint num libbar-count">{shown.length} 篇</span>
              <SortMenu />
              {!narrow && (
                <Seg
                  className="libbar-layout"
                  label="列表样式"
                  value={table ? 'table' : 'rows'}
                  onChange={(v) => setTable(v === 'table')}
                  options={[
                    { value: 'rows', label: <Icon name="list" size="sm" />, name: '两行', tip: '两行一篇' },
                    { value: 'table', label: <Icon name="table" size="sm" />, name: '表格', tip: '表格' },
                  ]}
                />
              )}
            </div>
          )}
        </div>

        {!hasProvider && (
          <div className="note-box libnote">
            <Icon name="translate" />
            <div>翻译和问答要用到 API，还没有添加。Key 只存在本机。</div>
            <button type="button" className="btn sm" onClick={() => openSettings('providers')}>
              去添加
            </button>
          </div>
        )}
        {isTrash && trashedDocs.length > 0 && (
          <div className="note-box libnote">
            <Icon name="trash" />
            <div>这里的论文随时能放回去。清空以后，PDF、笔记和翻译缓存才真的删掉。</div>
            <button type="button" className="btn sm" onClick={() => void restoreDocs(trashedDocs.map((d) => d.id)).then(() => toast('都放回文库了'))}>
              全部放回
            </button>
            <button
              type="button"
              className="btn sm danger"
              onClick={async () => {
                const ids = trashedDocs.map((d) => d.id);
                if (!(await confirmAction({ title: '清空回收站？', body: `${ids.length} 篇论文，连同笔记和翻译缓存一起删，找不回来。`, confirm: '清空', danger: true }))) return;
                await deleteTrashed(ids);
                lib.select(null);
                lib.setChecked([]);
              }}
            >
              清空
            </button>
          </div>
        )}
        {lib.view.kind === 'duplicates' && dupGroupIndex.size > 0 && (
          <div className="note-box libnote">
            <Icon name="copy" />
            <div>DOI、arXiv 编号或者标题一样的排在一起。多出来的，右键移到回收站。</div>
          </div>
        )}
        {(busy || indexing) && (
          <p className="line hint libnote">
            <span className="spin" />
            {busy || indexing}
          </p>
        )}

        <DocList
          docs={shown}
          table={table}
          empty={empty}
          row={(d) => ({
            narrow,
            isOpen: openDocIds.has(d.id),
            hasNotes: docsWithNotes.has(d.id),
            renaming: renaming === d.id,
            duplicateGroup: lib.view.kind === 'duplicates' ? dupGroupIndex.get(d.id) : undefined,
            collections: d.collectionIds.map((id) => colNames.get(id)).filter(Boolean).join('、'),
            hits: activeHits?.get(d.id),
            onRenamed,
            onMenu,
          })}
        />
        <BulkBar docs={shown} collections={collections ?? []} isTrash={isTrash} busy={!!busy} onDownload={(d) => void downloadPdfs(d)} />
      </section>

      <Pane side="trail" label="详情" className="libinfo" open={!!selected} width={info.width} dragging={info.dragging} paneRef={info.paneRef} onDismiss={closeInfo}>
        {shownDoc && <DocDetail key={shownDoc.id} doc={shownDoc} open={!!selected} collections={collections ?? []} onClose={closeInfo} />}
        <div {...info.handle} />
      </Pane>

      <DocMenu at={menu} docs={docs ?? []} collections={collections ?? []} onClose={() => setMenu(null)} onRename={setRenaming} onDownload={(d) => void downloadPdfs(d)} />
      <ImportDialog
        open={importOpen}
        collectionId={lib.view.kind === 'collection' ? lib.view.id : undefined}
        collections={collections ?? []}
        onFiles={(f) => void importFiles(f)}
        onFolderScan={(scan, parentId) => void importFolderScan(scan, parentId)}
        onClose={() => setImportOpen(false)}
        onImported={(id) => lib.select(id)}
      />
    </div>
  );
}

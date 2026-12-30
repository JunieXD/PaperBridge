import { memo, useEffect, useRef, type ReactNode } from 'react';
import type { DocRecord } from '../../db/db';
import { authorsShort, formatFullDateTime, formatShortTime } from '../../library/format';
import { renameDoc, setStarred, type TextHit } from '../../library/service';
import { openDocTab } from '../../lib/nav';
import { useLibrary, type SortKey } from '../../store/library';
import { useSettings } from '../../store/settings';
import { Icon } from '../../ui/Icon';
import { DOCS_TYPE } from './drag';
import { progressOf } from './progress';

function RenameInput({ doc, onDone }: { doc: DocRecord; onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.select(), []);
  return (
    <input
      ref={ref}
      className="input sm"
      aria-label="标题"
      defaultValue={doc.title}
      autoFocus
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => {
        const title = e.target.value.trim();
        if (title && title !== doc.title) void renameDoc(doc.id, title);
        onDone();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') e.currentTarget.value = doc.title;
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
      }}
    />
  );
}

/** 正文、译文、笔记里找到的一处。只有它要知道搜的词有多长，别的行打字时不用重画 */
function Hit({ hit: { source, page, snippet, at } }: { hit: TextHit }) {
  const length = useLibrary((s) => s.query.trim().length);
  return (
    <p className="item-hit">
      <span>{source === 'original' ? `第 ${page + 1} 页` : source === 'translation' ? '译文' : '笔记'}</span>
      {snippet.slice(0, at)}
      <mark>{snippet.slice(at, at + length)}</mark>
      {snippet.slice(at + length)}
    </p>
  );
}

interface RowProps {
  d: DocRecord;
  table: boolean;
  isOpen: boolean;
  hasNotes: boolean;
  renaming: boolean;
  duplicateGroup?: number;
  /** 放在哪几个分类里，用顿号连好。连成字符串，行没变就不用重画 */
  collections: string;
  hits?: TextHit[];
  onRenamed: () => void;
  onMenu: (d: DocRecord, x: number, y: number) => void;
}

const DocRow = memo(function DocRow({ d, table, isOpen, hasNotes, renaming, duplicateGroup, collections, hits, onRenamed, onMenu }: RowProps) {
  const selected = useLibrary((s) => s.selectedId === d.id);
  const checked = useLibrary((s) => s.checked.includes(d.id));
  const picking = useLibrary((s) => s.checked.length > 0);
  const tagColors = useSettings((s) => s.tagColors ?? {});
  const { select, toggleCheck } = useLibrary.getState();
  const readable = d.hasPdf && !d.deletedAt;
  const open = (background = false) => (readable ? openDocTab(d.id, { title: d.title, background }) : select(d.id));
  const progress = progressOf(d);
  const authors = authorsShort(d.meta.authors);

  const marks: ReactNode = (
    <>
      {isOpen && (
        <span className="item-open" title="已在标签页打开">
          <Icon name="book" size="sm" />
        </span>
      )}
      {duplicateGroup !== undefined && <span className="badge warn">重复，第 {duplicateGroup} 组</span>}
      {!d.hasPdf && <span className="badge">缺 PDF</span>}
    </>
  );
  const tags = d.tags.length > 0 && (
    <span className="item-tags">
      {d.tags.slice(0, 4).map((t) => (
        <span key={t} title={t}>
          <i className="dot" data-c={tagColors[t]} />
          <span>{t}</span>
        </span>
      ))}
      {d.tags.length > 4 && !table && <span>等 {d.tags.length} 个</span>}
    </span>
  );
  const title = renaming ? (
    <RenameInput doc={d} onDone={onRenamed} />
  ) : (
    <button
      type="button"
      className="item-title clip"
      title={d.title}
      tabIndex={-1}
      onClick={(e) => {
        e.stopPropagation();
        open(e.ctrlKey || e.metaKey);
      }}
    >
      {d.title}
    </button>
  );
  const star = (
    <button
      type="button"
      className="tool sm star"
      aria-label={d.starred ? '取消星标' : '添加星标'}
      data-tip={d.starred ? '取消星标' : '添加星标'}
      aria-pressed={d.starred}
      onClick={(e) => {
        e.stopPropagation();
        void setStarred([d.id], !d.starred);
      }}
    >
      <Icon name="star" size="sm" on={d.starred} />
    </button>
  );

  return (
    <div
      className="item"
      role="row"
      tabIndex={0}
      aria-selected={selected}
      data-id={d.id}
      data-checked={checked || undefined}
      data-picking={picking || undefined}
      draggable={!d.deletedAt && !renaming}
      onDragStart={(e) => {
        const picked = useLibrary.getState().checked;
        e.dataTransfer.setData(DOCS_TYPE, JSON.stringify(picked.includes(d.id) ? picked : [d.id]));
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={(e) => {
        if (renaming) return;
        open(e.ctrlKey || e.metaKey);
      }}
      onAuxClick={(e) => {
        if (e.button !== 1 || !readable) return;
        e.preventDefault();
        open(true);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(d, e.clientX, e.clientY);
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter') open(e.ctrlKey || e.metaKey);
        else if (e.key === ' ') {
          e.preventDefault();
          toggleCheck(d.id);
        }
      }}
    >
      <span className="item-lead">
        <span className="item-icon" aria-hidden="true">
          <Icon name={d.hasPdf ? 'file' : 'nofile'} size="sm" />
        </span>
        <input type="checkbox" className="tick" checked={checked} aria-label="选中这篇" onClick={(e) => e.stopPropagation()} onChange={() => toggleCheck(d.id)} />
      </span>
      <div className="item-main">
        <div className="item-head">
          {title}
          {marks}
        </div>
        <div className="item-sub">
          {!table && <span className="clip">{[authors, [d.meta.venue, d.meta.year].filter(Boolean).join(' ')].filter(Boolean).join('，') || d.fileName}</span>}
          {tags}
          {hasNotes && (
            <span className="item-notes" title="有划线或笔记">
              <Icon name="notes" size="sm" />
            </span>
          )}
          {!table && collections.includes('、') && <span title={collections}>{collections.split('、').length} 个分类</span>}
        </div>
        {hits?.map((h, i) => (
          <Hit key={i} hit={h} />
        ))}
      </div>
      {table && (
        <>
          <span className="item-author clip">{authors}</span>
          <span className="item-venue clip" title={d.meta.venue}>
            {d.meta.venue}
          </span>
          <span className="item-year">{d.meta.year}</span>
          <span className="item-added clip" title={formatFullDateTime(d.addedAt)}>
            {formatShortTime(d.addedAt)}
          </span>
        </>
      )}
      <span className="item-prog">
        {progress.text}
        <span className="bar-line">
          <i style={{ width: `${Math.round(progress.ratio * 100)}%` }} />
        </span>
      </span>
      <span className="item-time clip" title={d.lastOpenedAt ? `最近打开：${formatFullDateTime(d.lastOpenedAt)}` : '尚未打开'}>
        {d.lastOpenedAt ? formatShortTime(d.lastOpenedAt) : ''}
      </span>
      <span className="item-actions">
        {star}
        <button
          type="button"
          className="tool sm item-more"
          aria-label="更多操作"
          onClick={(e) => {
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            onMenu(d, r.right, r.bottom + 4);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Icon name="more" size="sm" />
        </button>
      </span>
    </div>
  );
});

function Head({ label, k }: { label: string; k: SortKey }) {
  const on = useLibrary((s) => s.sort === k);
  const desc = useLibrary((s) => s.sortDesc);
  return (
    <button type="button" aria-pressed={on} onClick={() => useLibrary.getState().setSort(k)}>
      {label}
      {on && <Icon name={desc ? 'down' : 'up'} size="sm" />}
    </button>
  );
}

export function DocList({ docs, table, empty, row }: { docs: DocRecord[]; table: boolean; empty: ReactNode; row: (d: DocRecord) => Omit<RowProps, 'd' | 'table'> }) {
  const checked = useLibrary((s) => s.checked);
  const all = docs.length > 0 && docs.every((d) => checked.includes(d.id));
  return (
    <div className="items scroll" data-table={table || undefined} role="grid" aria-label="论文">
      {table && docs.length > 0 && (
        <div className="item-headrow" role="row" data-picking={checked.length > 0 || undefined}>
          <span className="item-lead">
            <input type="checkbox" className="tick" aria-label="全选" checked={all} onChange={() => useLibrary.getState().setChecked(all ? [] : docs.map((d) => d.id))} />
          </span>
          <Head label="标题" k="title" />
          <span className="item-author">
            <Head label="作者" k="author" />
          </span>
          <span className="item-venue">出处</span>
          <span className="item-year">
            <Head label="年份" k="year" />
          </span>
          <span className="item-added">
            <Head label="添加" k="added" />
          </span>
          <span className="item-prog">进度</span>
          <span className="item-time">
            <Head label="最近打开" k="lastOpened" />
          </span>
          <span />
        </div>
      )}
      <div
        onKeyDown={(e) => {
          const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
          const here = (e.target as HTMLElement).closest('.item');
          if (!step || e.target !== here) return;
          e.preventDefault();
          ((step > 0 ? here.nextElementSibling : here.previousElementSibling) as HTMLElement | null)?.focus();
        }}
      >
        {docs.map((d) => (
          <DocRow key={d.id} d={d} table={table} {...row(d)} />
        ))}
      </div>
      {!docs.length && empty}
    </div>
  );
}

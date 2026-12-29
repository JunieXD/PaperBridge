import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db, type HighlightColor, type NoteRecord } from '../../db/db';
import { authorsShort } from '../../library/format';
import { openDocTab } from '../../lib/nav';
import { useAndroidBack } from '../../lib/useAndroidBack';
import { download } from '../../services/export';
import { Icon } from '../../ui/Icon';
import { Pane } from '../../ui/Pane';
import { NARROW, useMedia } from '../../ui/useMedia';
import { usePaneWidth } from '../../ui/usePaneWidth';
import { ColorFilter } from '../panels/NotesPanel';

export function NotesOverview() {
  const notes = useLiveQuery(() => db.notes.toArray(), []);
  const docs = useLiveQuery(() => db.docs.toArray(), []);
  const [q, setQ] = useState('');
  const [color, setColor] = useState<HighlightColor | null>(null);
  const [onlyCommented, setOnlyCommented] = useState(false);
  const [only, setOnly] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const narrow = useMedia(NARROW);
  const side = usePaneWidth({ key: 'paperbridge.libSideWidth', min: 170, max: 440, initial: 236, edge: 'right' });
  useAndroidBack(() => setDrawer(false), drawer);
  const pick = (id: string | null) => {
    setOnly(id);
    setDrawer(false);
  };

  const docMap = useMemo(() => new Map((docs ?? []).filter((d) => !d.deletedAt).map((d) => [d.id, d])), [docs]);
  const groups = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const filtered = (notes ?? []).filter(
      (n) =>
        docMap.has(n.docId) &&
        (!color || n.color === color) &&
        (!onlyCommented || n.comment.trim()) &&
        (!ql || `${n.quote}\n${n.comment}\n${n.translation ?? ''}\n${docMap.get(n.docId)?.title ?? ''}`.toLowerCase().includes(ql)),
    );
    const m = new Map<string, NoteRecord[]>();
    for (const n of filtered) m.set(n.docId, [...(m.get(n.docId) ?? []), n]);
    return [...m.entries()]
      .map(([docId, list]) => ({
        docId,
        list: list.sort((a, b) => a.pageIndex - b.pageIndex || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0)),
        latest: Math.max(...list.map((n) => n.createdAt)),
      }))
      .sort((a, b) => b.latest - a.latest);
  }, [notes, color, onlyCommented, q, docMap]);

  const total = groups.reduce((n, g) => n + g.list.length, 0);
  const one = only ? groups.filter((g) => g.docId === only) : groups;

  const exportShown = () => {
    const out: string[] = ['# 笔记汇总', ''];
    for (const g of one) {
      const d = docMap.get(g.docId);
      out.push(`## ${d?.title ?? '（已删除的文献）'}`, '');
      for (const n of g.list) {
        out.push(`> ${n.quote.replace(/\n/g, '\n> ')}`, `> — p.${n.pageIndex + 1}`, '');
        if (n.translation) out.push(`**译文**：${n.translation}`, '');
        if (n.comment) out.push(n.comment, '');
      }
    }
    download('笔记汇总.md', out.join('\n'));
  };

  return (
    <div className="library notes-view">
      <Pane side="lead" label="有笔记的论文" className="libside" open={!narrow || drawer} width={side.width} dragging={side.dragging} paneRef={side.paneRef} onDismiss={() => setDrawer(false)}>
        <div className="side-list scroll">
          <button type="button" className="row" aria-current={!only || undefined} onClick={() => pick(null)}>
            <Icon name="notes" />
            <span className="row-t">全部笔记</span>
            <small>{total}</small>
          </button>
          <div className="cap">论文</div>
          {groups.map((g) => (
            <button key={g.docId} type="button" className="row" title={docMap.get(g.docId)?.title} aria-current={only === g.docId || undefined} onClick={() => pick(g.docId)}>
              <span className="row-t">{docMap.get(g.docId)?.title}</span>
              <small>{g.list.length}</small>
            </button>
          ))}
        </div>
        <div {...side.handle} />
      </Pane>
      <section className="libmain">
        <div className="libbar">
          {narrow && (
            <button type="button" className="btn libbar-view" onClick={() => setDrawer(true)}>
              <span className="clip">{(only && docMap.get(only)?.title) || '全部笔记'}</span>
              <Icon name="down" size="sm" />
            </button>
          )}
          <div className="search libbar-find">
            <Icon name="search" />
            <input type="search" placeholder="搜原句、译文、想法" aria-label="搜笔记" value={q} onChange={(e) => setQ(e.target.value)} />
            {q && (
              <button type="button" className="tool" aria-label="清空" onClick={() => setQ('')}>
                <Icon name="close" size="sm" />
              </button>
            )}
          </div>
          <button type="button" className="btn libbar-add" disabled={!one.length} onClick={exportShown}>
            <Icon name="download" />
            <span>导出 Markdown</span>
          </button>
          <div className="libbar-row">
            <ColorFilter value={color} onChange={setColor} />
            <button type="button" className="chip" aria-pressed={onlyCommented} onClick={() => setOnlyCommented((v) => !v)}>
              写了想法的
            </button>
          </div>
        </div>
        <div className="flow scroll">
          {notes && !one.length && (
            <div className="empty">
              <Icon name="highlight" size="lg" />
              <p>{notes.length ? '没有符合条件的笔记' : '还没有笔记。读的时候选中一句话，点一种颜色，就会记到这里。'}</p>
            </div>
          )}
          {one.map((g) => {
            const d = docMap.get(g.docId)!;
            const go = (page?: number) => d.hasPdf && openDocTab(d.id, { title: d.title, page });
            return (
              <section key={g.docId}>
                <header>
                  <h2>{d.title}</h2>
                  <p className="hint">{[authorsShort(d.meta.authors), d.meta.year].filter(Boolean).join('，')}</p>
                  <button type="button" className="link" onClick={() => go()}>
                    打开
                  </button>
                </header>
                {g.list.map((n) => (
                  <article key={n.id} className="note" data-c={n.color}>
                    <button type="button" className="quote" title="打开论文，跳到这里" onClick={() => go(n.pageIndex + 1)}>
                      {n.quote}
                    </button>
                    {n.translation && <p className="note-tr">{n.translation}</p>}
                    {n.comment && <p className="note-mine">{n.comment}</p>}
                    <small>第 {n.pageIndex + 1} 页</small>
                  </article>
                ))}
              </section>
            );
          })}
        </div>
      </section>
    </div>
  );
}

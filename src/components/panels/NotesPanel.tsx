import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, type HighlightColor, type NoteRecord } from '../../db/db';
import { HIGHLIGHTS } from '../../lib/highlights';
import { exportNotes } from '../../services/export';
import { describeError, translateText } from '../../services/translate';
import { useReader } from '../../store/reader';
import { toast } from '../../ui/feedback';
import { Icon } from '../../ui/Icon';

export function ColorFilter({ value, onChange }: { value: HighlightColor | null; onChange: (c: HighlightColor | null) => void }) {
  return (
    <div className="line colors" role="group" aria-label="只看一种颜色">
      {HIGHLIGHTS.map((h) => (
        <button key={h.id} type="button" className="swatch" data-c={h.id} aria-label={`只看${h.name}`} data-tip={`只看${h.name}`} aria-pressed={value === h.id} onClick={() => onChange(value === h.id ? null : h.id)} />
      ))}
    </div>
  );
}

export function NotesPanel() {
  const docId = useReader((s) => s.docId);
  const title = useReader((s) => s.title);
  const [color, setColor] = useState<HighlightColor | null>(null);
  const notes = useLiveQuery(async () => {
    if (!docId) return [];
    const all = await db.notes.where('docId').equals(docId).toArray();
    return all.sort((a, b) => a.pageIndex - b.pageIndex || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0));
  }, [docId]);
  if (!docId) return null;
  const shown = (notes ?? []).filter((n) => !color || n.color === color);
  return (
    <>
      <div className="panel-opts">
        <ColorFilter value={color} onChange={setColor} />
        <span className="grow" />
        <button type="button" className="btn quiet sm" disabled={!notes?.length} onClick={() => void exportNotes(docId, title)}>
          导出 Markdown
        </button>
      </div>
      <div className="panel-body scroll">
        {notes && !shown.length && (
          <div className="empty">
            <Icon name="highlight" size="lg" />
            <p>{notes.length ? '没有这个颜色的笔记' : '选中论文里的一句话，点一种颜色，就划了线，也能在这里写想法。'}</p>
          </div>
        )}
        {shown.map((n) => (
          <NoteItem key={n.id} note={n} />
        ))}
      </div>
    </>
  );
}

function NoteItem({ note }: { note: NoteRecord }) {
  const docId = useReader((s) => s.docId) ?? undefined;
  /** 正在写、还没存进去的想法。没在写的时候显示存着的那份，别的设备改了也跟得上 */
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === note.comment) setDraft(null);
  const [busy, setBusy] = useState(false);
  const layer = note.layer ?? 'original';
  const save = (patch: Partial<NoteRecord>) => db.notes.update(note.id, { ...patch, updatedAt: Date.now() });

  const jump = async () => {
    const st = useReader.getState();
    if (!st.pdf) return;
    if (st.viewMode !== 'dual' && st.viewMode !== layer) st.setViewMode('dual');
    const page = await st.pdf.getPage(note.pageIndex + 1);
    st.scrollTo(note.pageIndex, (note.rects[0]?.y ?? 0) * page.getViewport({ scale: 1 }).height);
  };
  const translate = async () => {
    setBusy(true);
    try {
      await save({ translation: await translateText(note.quote, { docId }) });
    } catch (e) {
      toast(describeError(e), 'err');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    await db.notes.delete(note.id);
    toast('笔记已删除', 'trash');
  };

  return (
    <article className="note" data-c={note.color}>
      <button type="button" className="quote" title="回到论文上的这一处" onClick={() => void jump()}>
        {note.quote}
      </button>
      {note.translation && <p className="note-tr">{note.translation}</p>}
      <textarea
        className="note-mine"
        placeholder="写下想法"
        aria-label="想法"
        rows={1}
        value={draft ?? note.comment}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== null && void save({ comment: draft })}
      />
      <footer>
        <button type="button" className="link" onClick={() => void jump()}>
          第 {note.pageIndex + 1} 页{layer === 'translated' ? '，译文' : ''}
        </button>
        <span className="note-acts">
          {HIGHLIGHTS.filter((h) => h.id !== note.color).map((h) => (
            <button key={h.id} type="button" className="swatch" data-c={h.id} aria-label={`换成${h.name}`} data-tip={`换成${h.name}`} onClick={() => void save({ color: h.id })} />
          ))}
          <button type="button" className="tool sm" aria-label="翻译这段" data-tip="翻译这段" disabled={busy} onClick={() => void translate()}>
            {busy ? <span className="spin" /> : <Icon name="translate" size="sm" />}
          </button>
          <button type="button" className="tool sm" aria-label="删除这条笔记" data-tip="删除" onClick={() => void remove()}>
            <Icon name="trash" size="sm" />
          </button>
        </span>
      </footer>
    </article>
  );
}

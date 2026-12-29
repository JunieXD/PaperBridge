import { db, uid, type HighlightColor } from '../../db/db';
import { HIGHLIGHTS } from '../../lib/highlights';
import { useReader, type SelectionInfo } from '../../store/reader';
import { useSettings } from '../../store/settings';
import { FloatingBar, TapButton } from '../../ui/FloatingBar';
import { Icon } from '../../ui/Icon';

export function SelectionBar() {
  const sel = useReader((s) => s.selection);
  const docId = useReader((s) => s.docId);
  const action = useSettings((s) => s.selectionAction);
  if (!sel || !docId || action === 'none') return null;
  return <Bar sel={sel} docId={docId} />;
}

function Bar({ sel, docId }: { sel: SelectionInfo; docId: string }) {
  const { startJob, handoffTo, setSelection } = useReader.getState();
  const then = (run: () => void) => () => {
    run();
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  };
  const pin = { pageIndex: sel.pageIndex, rects: sel.rects, layer: sel.layer };
  const highlight = (color: HighlightColor) => {
    const now = Date.now();
    void db.notes.add({
      id: uid(),
      docId,
      pageIndex: sel.pageIndex,
      ...(sel.layer === 'translated' ? { layer: 'translated' as const } : {}),
      rects: sel.rects,
      quote: sel.text,
      color,
      comment: '',
      createdAt: now,
      updatedAt: now,
    });
  };
  return (
    <FloatingBar x={sel.anchor.x} top={sel.anchor.y} bottom={sel.anchor.bottom ?? sel.anchor.y} label="选中的文字">
      <TapButton className="tool" onTap={then(() => startJob(sel.text, 'translate', sel.pageIndex, sel.rects, sel.layer))}>
        翻译
      </TapButton>
      <TapButton className="tool" onTap={then(() => startJob(sel.text, 'explain', sel.pageIndex, sel.rects, sel.layer))}>
        解释
      </TapButton>
      <TapButton className="tool" onTap={then(() => handoffTo('chat', sel.text, pin))}>
        提问
      </TapButton>
      <i className="vr" />
      {sel.multiPage ? (
        <span className="hint">跨页的不能划线，分两次选</span>
      ) : (
        HIGHLIGHTS.map((h) => <TapButton key={h.id} className="swatch" data-c={h.id} aria-label={`划线，${h.name}`} data-tip={h.name} onTap={then(() => highlight(h.id))} />)
      )}
      <i className="vr" />
      <TapButton className="tool" aria-label="加入术语表" data-tip="加入术语表" onTap={then(() => handoffTo('glossary', sel.text, pin))}>
        <Icon name="tag" />
      </TapButton>
      <TapButton className="tool" aria-label="复制" data-tip="复制" onTap={then(() => void navigator.clipboard.writeText(sel.text))}>
        <Icon name="copy" />
      </TapButton>
    </FloatingBar>
  );
}

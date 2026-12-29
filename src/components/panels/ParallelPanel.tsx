import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { isTranslatable } from '../../pdf/paragraphs';
import type { Paragraph } from '../../pdf/types';
import { summarizeDiagnostics, type DiagnosticIssue, type IssueKind } from '../../pdfout/diagnostics';
import { exportBilingual } from '../../services/export';
import {
  editDiagIssue,
  getRawParagraphTranslation,
  hydratePageFromCache,
  locateDiagIssue,
  pauseFullText,
  resumeFullText,
  retranslateAllRetryableIssues,
  retranslatePage,
  retryDiagIssue,
  retryParagraph,
  runFullText,
  setManualParagraphTranslation,
  stopFullText,
  unlockParagraphTranslation,
} from '../../services/fulltext';
import { useReader } from '../../store/reader';
import { toast } from '../../ui/feedback';
import { Icon } from '../../ui/Icon';
import { Menu, MenuItem, MenuLine } from '../../ui/Menu';
import { LangBar } from './TranslatePanel';

export function ParallelPanel() {
  const pdf = useReader((s) => s.pdf);
  const docId = useReader((s) => s.docId);
  const title = useReader((s) => s.title);
  const currentPage = useReader((s) => s.currentPage);
  const running = useReader((s) => s.fullTextRunning);
  const paused = useReader((s) => s.fullTextPaused);
  const paraStates = useReader((s) => s.paraStates);
  const pageDiags = useReader((s) => s.pageDiags);
  const [follow, setFollow] = useState(true);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [drafts, setDrafts] = useState<IssueDrafts>({});
  const moreRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const summary = useMemo(() => summarizeDiagnostics(Object.values(pageDiags)), [pageDiags]);
  const issues = useMemo(() => new Map(summary.issues.map((i) => [i.paraId, i])), [summary.issues]);

  const states = Object.values(paraStates);
  const total = states.length;
  const done = states.filter((s) => s.status === 'done').length;
  const failed = states.filter((s) => s.status === 'error').length;

  // 论文翻到哪一页，这边跟到哪一页
  useEffect(() => {
    const list = listRef.current;
    const section = follow && list?.querySelector<HTMLElement>(`[data-page-section="${currentPage}"]`);
    if (list && section) list.scrollTo({ top: section.offsetTop - list.offsetTop - 4 });
  }, [currentPage, follow]);

  if (!pdf || !docId) return null;

  const exportAs = async (mode: 'bilingual' | 'translation') => {
    const missing = await exportBilingual(pdf, docId, title, mode);
    toast(missing ? `已导出（${missing} 段未译，已保留原文）` : '已导出');
  };
  const again = async () => {
    setBusy(true);
    try {
      await retranslatePage(currentPage);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <LangBar />
      <div className="panel-opts">
        {running ? (
          <>
            <button type="button" className={`btn sm${paused ? ' primary' : ''}`} onClick={() => (paused ? resumeFullText() : pauseFullText())}>
              <Icon name={paused ? 'play' : 'pause'} size="sm" />
              {paused ? '继续' : '暂停'}
            </button>
            <button type="button" className="btn sm" onClick={() => stopFullText()}>
              停止
            </button>
          </>
        ) : (
          <button type="button" className={`btn sm${done && done === total ? '' : ' primary'}`} onClick={() => void runFullText()}>
            {done && done < total ? '继续翻译' : '翻译全文'}
          </button>
        )}
        {total > 0 && (
          <div className="grow progress">
            <span className="bar-line">
              <i style={{ width: `${(done / total) * 100}%` }} />
            </span>
            <small className="num">
              {done} / {total} 段{failed ? `，${failed} 段失败` : ''}
            </small>
          </div>
        )}
        {!total && <span className="grow" />}
        <button ref={moreRef} type="button" className="tool" aria-label="更多" data-tip="更多" aria-haspopup="menu" aria-expanded={more} onClick={() => setMore((v) => !v)}>
          {busy ? <span className="spin" /> : <Icon name="more" />}
        </button>
        <Menu open={more} onClose={() => setMore(false)} anchor={moreRef} align="end" label="更多">
          <MenuItem disabled={running} onSelect={() => void runFullText({ from: currentPage, to: currentPage })}>
            仅翻译本页
          </MenuItem>
          <MenuItem disabled={running || busy} title="使用当前模型与术语重新翻译（保留已手动锁定的段落）" onSelect={() => void again()}>
            重译本页
          </MenuItem>
          <MenuLine />
          <MenuItem checked={follow} onSelect={() => setFollow((v) => !v)}>
            跟随阅读页码
          </MenuItem>
          <MenuLine />
          <MenuItem icon="download" onSelect={() => void exportAs('bilingual')}>
            导出双语对照
          </MenuItem>
          <MenuItem icon="download" onSelect={() => void exportAs('translation')}>
            只导出译文
          </MenuItem>
        </Menu>
      </div>
      <div className="panel-body scroll" ref={listRef}>
        {(summary.issueCount > 0 || Object.keys(drafts).length > 0) && <QualityCenter summary={summary} drafts={drafts} setDrafts={setDrafts} />}
        {Array.from({ length: pdf.numPages }, (_, i) => (
          <PageSection key={i} pageIndex={i} root={listRef} issues={issues} />
        ))}
      </div>
    </>
  );
}

function PageSection({ pageIndex, root, issues }: { pageIndex: number; root: React.RefObject<HTMLDivElement | null>; issues: Map<string, DiagnosticIssue> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<{ v: number; paras: Paragraph[]; error?: string } | null>(null);
  const [visible, setVisible] = useState(false);
  const transVersion = useReader((s) => s.transVersion);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { root: root.current, rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    if (!visible || loaded?.v === transVersion) return;
    let off = false;
    hydratePageFromCache(pageIndex).then(
      (p) => !off && setLoaded({ v: transVersion, paras: p }),
      (e) => !off && setLoaded({ v: transVersion, paras: [], error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      off = true;
    };
  }, [visible, loaded, pageIndex, transVersion]);

  const paras = loaded?.paras.filter(isTranslatable);
  return (
    <section ref={ref} className="pair-page" data-page-section={pageIndex} data-waiting={!loaded || undefined}>
      <h3>第 {pageIndex + 1} 页</h3>
      {!loaded && visible && <span className="spin" />}
      {loaded?.error && <div className="note-box err">本页文字解析失败：{loaded.error}</div>}
      {paras?.length === 0 && !loaded?.error && <p className="hint">本页暂无可翻译文本，可能是扫描件或纯图片页。</p>}
      {paras?.map((p) => (
        <ParaItem key={p.id} p={p} issue={issues.get(p.id)} />
      ))}
    </section>
  );
}

const KINDS: { id: IssueKind; name: string }[] = [
  { id: 'overflow', name: '排版溢出' },
  { id: 'placeholder', name: '公式不对' },
  { id: 'numbers', name: '数字不对' },
  { id: 'short', name: '太短' },
];

interface EditProps {
  /** 正在改的字由外面拿着，这一条临时从列表里消失也不会丢。null 是还没取到现在的译文 */
  text: string | null;
  onText: (text: string) => void;
  load: () => Promise<string>;
  save: (text: string) => Promise<void>;
  onDone: () => void;
}

/** 改一段译文：两处都用它 */
function EditBox({ text, onText, load, save, onDone }: EditProps) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (text !== null) return;
    let off = false;
    void load().then((t) => !off && onText(t));
    return () => {
      off = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="edit-box">
      <textarea className="textarea" aria-label="改译文" rows={3} autoFocus disabled={text === null} value={text ?? ''} onChange={(e) => onText(e.target.value)} />
      <p className="hint">{'{v0}'} 为公式占位符，请勿删除。手动修改的段落将自动锁定，批量重译时不会被覆盖。</p>
      <div className="line">
        <button
          type="button"
          className="btn sm primary"
          disabled={busy || !text?.trim()}
          onClick={async () => {
            setBusy(true);
            try {
              await save(text!);
              onDone();
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? '正在保存' : '保存'}
        </button>
        <button type="button" className="btn quiet sm" onClick={onDone}>
          取消
        </button>
      </div>
    </div>
  );
}

/** 正在改的几段：是哪一段、改到哪了。text 是 null 时还没取到现在的译文 */
type IssueDrafts = Record<string, { issue: DiagnosticIssue; text: string | null }>;
const keyOf = (iss: DiagnosticIssue) => `${iss.pageIndex}:${iss.blockId}`;

function QualityCenter({ summary, drafts, setDrafts }: { summary: ReturnType<typeof summarizeDiagnostics>; drafts: IssueDrafts; setDrafts: Dispatch<SetStateAction<IssueDrafts>> }) {
  const [filter, setFilter] = useState<IssueKind | null>(null);
  const setDraft = (issue: DiagnosticIssue, text: string | null) => setDrafts((d) => ({ ...d, [keyOf(issue)]: { issue, text } }));
  const drop = (key: string) => setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== key)));
  const [busy, setBusy] = useState(false);
  // 正改着的那几段，哪怕已经不算问题了、或者不在这一类里，也留到保存或者取消
  const listed = new Set(summary.issues.map(keyOf));
  const gone = Object.values(drafts).flatMap((d) => (listed.has(keyOf(d.issue)) ? [] : [d.issue]));
  const shown = [...gone, ...summary.issues.filter((i) => !filter || i.status === filter || keyOf(i) in drafts)];
  const retryAll = async () => {
    setBusy(true);
    try {
      await retranslateAllRetryableIssues();
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="fold quality">
      <summary>
        <Icon name="next" size="sm" />
        <span>{summary.issueCount ? `译文有 ${summary.issueCount} 段要看一眼` : '有改到一半的译文'}</span>
        <small className="num">{summary.drawn} 段已经排好</small>
      </summary>
      <div className="line wrap">
        {KINDS.filter((k) => summary.byStatus[k.id] > 0).map((k) => (
          <button key={k.id} type="button" className="chip" aria-pressed={filter === k.id} onClick={() => setFilter(filter === k.id ? null : k.id)}>
            {k.name} <small>{summary.byStatus[k.id]}</small>
          </button>
        ))}
        <span className="grow" />
        {summary.retryableCount > 0 && (
          <button type="button" className="btn sm primary" disabled={busy} onClick={() => void retryAll()}>
            {busy ? '正在重译' : `重译能修的 ${summary.retryableCount} 段`}
          </button>
        )}
      </div>
      {shown.map((iss) => {
        const key = keyOf(iss);
        const editing = key in drafts;
        return (
          <article key={key} className="issue">
            <p className="clip dim" title={iss.source}>
              {iss.source}
            </p>
            {editing ? (
              <EditBox
                text={drafts[key].text}
                onText={(text) => setDraft(iss, text)}
                load={async () => (await getRawParagraphTranslation(iss.pageIndex, iss.paraId)) ?? iss.translation ?? ''}
                save={(text) => editDiagIssue(iss.pageIndex, iss.paraId, text)}
                onDone={() => drop(key)}
              />
            ) : (
              iss.translation && <p>{iss.translation}</p>
            )}
            <footer>
              <span className="badge warn" title={iss.reason}>
                {iss.label}
              </span>
              <button type="button" className="link" onClick={() => void locateDiagIssue(iss.pageIndex, iss.paraId)}>
                第 {iss.pageIndex + 1} 页
              </button>
              <button type="button" className="link" onClick={() => void retryDiagIssue(iss.pageIndex, iss.paraId)}>
                重译
              </button>
              {!editing && (
                <button type="button" className="link" onClick={() => setDraft(iss, null)}>
                  改译文
                </button>
              )}
            </footer>
          </article>
        );
      })}
    </details>
  );
}

function ParaItem({ p, issue }: { p: Paragraph; issue?: DiagnosticIssue }) {
  const st = useReader((s) => s.paraStates[p.id]);
  const focused = useReader((s) => s.focusParagraph?.id === p.id);
  const { setFocusParagraph, scrollTo } = useReader.getState();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const stopEditing = () => {
    setEditing(false);
    setDraft(null);
  };
  const done = st?.status === 'done';
  const retry = () => void retryParagraph(p, { bypassCache: true });
  return (
    <article
      className={`pair${p.kind === 'heading' ? ' heading' : ''}`}
      data-focus={focused || undefined}
      onPointerEnter={() => setFocusParagraph({ id: p.id, pageIndex: p.pageIndex })}
      onPointerLeave={() => setFocusParagraph(null)}
    >
      <p className="quote">{p.text}</p>
      {editing ? (
        <EditBox text={draft} onText={setDraft} load={async () => (await getRawParagraphTranslation(p.pageIndex, p.id)) || st?.translation || ''} save={(text) => setManualParagraphTranslation(p, text)} onDone={stopEditing} />
      ) : (
        done && <p className="pair-tr">{st.translation}</p>
      )}
      {st?.status === 'error' && <p className="err-text">{st.error}</p>}
      {!editing && (
        <footer>
          <button type="button" className="link" onClick={() => scrollTo(p.pageIndex, p.bbox.y)}>
            定位
          </button>
          {done && (
            <button type="button" className="link" onClick={() => setEditing(true)}>
              改译文
            </button>
          )}
          {done && !st.manual && (
            <button type="button" className="link" onClick={retry}>
              重译
            </button>
          )}
          {st?.status === 'error' && (
            <button type="button" className="link" onClick={retry}>
              重试
            </button>
          )}
          {done && st.manual && (
            <button type="button" className="link" title="解锁以后用回自动的译文" onClick={() => void unlockParagraphTranslation(p)}>
              用回自动译文
            </button>
          )}
          {(st?.status === 'running' || st?.status === 'pending') && (
            <span className="line">
              {st.status === 'running' && <span className="spin" />}
              {st.status === 'running' ? '正在翻译' : '排队中'}
            </span>
          )}
          {done && st.manual && <span>已手动修改</span>}
          {done && !st.manual && st.staleReason === 'glossary' && <span title="翻译后术语表已变更">术语已更新</span>}
          {done && !st.manual && st.staleReason === 'model' && <span title="这段是别的模型或服务译的">换过模型</span>}
          {issue && (
            <span className="badge warn" title={issue.reason}>
              {issue.label}
            </span>
          )}
        </footer>
      )}
    </article>
  );
}

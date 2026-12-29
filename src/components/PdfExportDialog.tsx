import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../db/db';
import { summarizeDiagnostics } from '../pdfout/diagnostics';
import type { PdfMode } from '../pdfout/translatePdf';
import { download, exportDocPdf } from '../services/export';
import { locateDiagIssue } from '../services/fulltext';
import { describeError } from '../services/translate';
import { usePdfExport } from '../store/pdfExport';
import { useReader } from '../store/reader';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';

type Range = 'all' | 'current' | 'custom';

const safeName = (s: string) => s.replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 80) || 'paper';

export function PdfExportDialog({ open, docId, onClose }: { open: boolean; docId: string; onClose: () => void }) {
  const readerDocId = useReader((s) => s.docId);
  const readerTitle = useReader((s) => s.title);
  const readerPdf = useReader((s) => s.pdf);
  const readerCurrent = useReader((s) => s.currentPage);
  const doc = useLiveQuery(() => db.docs.get(docId), [docId]);
  const noteCount = useLiveQuery(() => db.notes.where('docId').equals(docId).count(), [docId]) ?? 0;
  const inkCount = useLiveQuery(() => db.inks.where('docId').equals(docId).count(), [docId]) ?? 0;
  const commentCount = useLiveQuery(
    async () => (await db.notes.where('docId').equals(docId).toArray()).filter((n) => n.comment?.trim()).length,
    [docId],
  ) ?? 0;

  const isReaderDoc = readerDocId === docId;
  const title = (isReaderDoc ? readerTitle : doc?.title) || doc?.title || '未命名文献';
  const numPages = Math.max(1, (isReaderDoc ? readerPdf?.numPages : undefined) ?? doc?.pageCount ?? 1);
  const current = Math.min(numPages - 1, Math.max(0, isReaderDoc ? readerCurrent : (doc?.lastPage ?? 0)));

  const job = usePdfExport((s) => s.jobs[docId]);
  const running = job?.status === 'running';

  const [mode, setMode] = useState<PdfMode>(job?.mode ?? 'mono');
  const [range, setRange] = useState<Range>(job ? 'custom' : 'all');
  const [from, setFrom] = useState(job ? job.from + 1 : 1);
  const [customTo, setCustomTo] = useState<number | null>(job ? job.to + 1 : null);
  const [downloadingOrig, setDownloadingOrig] = useState(false);
  const [origMsg, setOrigMsg] = useState('');
  const [origError, setOrigError] = useState('');
  const [includeHighlights, setIncludeHighlights] = useState(job?.annotations?.includeHighlights ?? true);
  const [includeInk, setIncludeInk] = useState(job?.annotations?.includeInk ?? true);
  const [includeComments, setIncludeComments] = useState(job?.annotations?.includeComments ?? false);

  const annOpts = { includeHighlights, includeInk, includeComments };

  const to = Math.min(numPages, Math.max(1, customTo ?? numPages));
  /** 选的是从哪页到哪页，从 0 数 */
  const [first, last] = range === 'all' ? [0, numPages - 1] : range === 'current' ? [current, current] : [Math.min(from, to) - 1, Math.max(from, to) - 1];

  const downloadOriginal = async () => {
    setDownloadingOrig(true);
    setOrigMsg('');
    setOrigError('');
    try {
      const record = doc ?? (await db.docs.get(docId));
      await exportDocPdf(
        record ?? { id: docId, title, fileName: `${safeName(title)}.pdf`, hasPdf: true, hash: '' },
        (m) => setOrigMsg(m),
        { annotations: annOpts },
      );
      setOrigMsg('开始下载了');
    } catch (e) {
      setOrigMsg('');
      setOrigError(describeError(e));
    } finally {
      setDownloadingOrig(false);
    }
  };

  const start = (autoDownload: boolean) => {
    setOrigError('');
    void usePdfExport.getState().startExport({
      docId,
      title,
      mode,
      from: first,
      to: last,
      autoDownload,
      annotations: annOpts,
    });
  };

  const error = origError || job?.error || '';
  // 生成完又改了选项，那一份就对不上现在选的了，不摆在这里
  const fits = job?.mode === mode && job.from === first && job.to === last && JSON.stringify(job.annotations) === JSON.stringify(annOpts);
  const result = job?.status === 'done' && fits ? job.result : undefined;
  const diagSummary = useMemo(
    () => (result?.diagnostics?.length ? summarizeDiagnostics(result.diagnostics) : null),
    [result],
  );

  const counts = { highlight: noteCount, ink: inkCount, comment: commentCount };
  const pct = Math.round((job?.frac ?? 0) * 100);
  const { cancelExport, setAutoDownload } = usePdfExport.getState();

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="导出 PDF"
      className="export"
      footer={
        running ? (
          <>
            <div className="grow progress">
              <span className="bar-line">
                <i style={{ width: `${pct}%` }} />
              </span>
              <small className="num">
                {job.msg}，{pct}%
              </small>
            </div>
            <button type="button" className="btn" onClick={() => cancelExport(docId)}>
              停止
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setAutoDownload(docId, true);
                onClose();
              }}
            >
              放到后台，好了自动下载
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={() => start(false)}>
              {result ? '重新生成' : '生成后先看看'}
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                start(true);
                onClose();
              }}
            >
              生成并下载
            </button>
          </>
        )
      }
    >
      <div className="form">
        <div className="line">
          <div className="grow">
            <b>原文</b>
            <p className="hint">{origMsg || '就是现在这份 PDF，可以带上划线和手写。'}</p>
          </div>
          <button type="button" className="btn" disabled={downloadingOrig || running} onClick={() => void downloadOriginal()}>
            {downloadingOrig ? '正在准备' : '下载原文'}
          </button>
        </div>
      </div>

      <fieldset className="form" disabled={running}>
        <legend>译文</legend>
        <p className="hint">图、表、公式和排版都不动，只把正文换成译文。阅读时译过的页直接拿来用，不再花 token。</p>
        <div className="picks" role="radiogroup" aria-label="怎么排">
          {(
            [
              ['mono', '只有译文', '每页都是译文'],
              ['side', '左右对照', '原文和译文拼在一页'],
              ['dual', '双语交替', '每页原文后紧跟对应译文页'],
            ] as const
          ).map(([k, name, note]) => (
            <button key={k} type="button" role="radio" aria-checked={mode === k} className="pick" data-kind={k} onClick={() => setMode(k)}>
              <span className="pick-art" aria-hidden="true">
                <i />
                <i />
              </span>
              <b>{name}</b>
              <small>{note}</small>
            </button>
          ))}
        </div>
        <div className="line wrap">
          <label className="check">
            <input type="radio" name="pb-range" checked={range === 'all'} onChange={() => setRange('all')} />
            全部 {numPages} 页
          </label>
          <label className="check">
            <input type="radio" name="pb-range" checked={range === 'current'} onChange={() => setRange('current')} />
            第 {current + 1} 页
          </label>
          <label className="check">
            <input type="radio" name="pb-range" checked={range === 'custom'} onChange={() => setRange('custom')} />
            <span className="line">
              第
              <input
                className="input sm page-range"
                type="number"
                min={1}
                max={numPages}
                value={from}
                aria-label="从第几页"
                onFocus={() => setRange('custom')}
                onChange={(e) => setFrom(Math.max(1, Math.min(numPages, Number(e.target.value) || 1)))}
              />
              到
              <input
                className="input sm page-range"
                type="number"
                min={1}
                max={numPages}
                value={to}
                aria-label="到第几页"
                onFocus={() => setRange('custom')}
                onChange={(e) => setCustomTo(Math.max(1, Math.min(numPages, Number(e.target.value) || 1)))}
              />
              页
            </span>
          </label>
        </div>
        {mode === 'mono' && range !== 'all' && <p className="hint">范围外的页面将保留原文。</p>}
      </fieldset>

      <fieldset className="form" disabled={running}>
        <legend>带上什么</legend>
        <div className="line wrap">
          {(
            [
              ['highlight', '划线', includeHighlights, setIncludeHighlights],
              ['ink', '手写', includeInk, setIncludeInk],
              ['comment', '想法', includeComments, setIncludeComments],
            ] as const
          ).map(([k, name, on, set]) => (
            <label key={k} className="check">
              <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
              {name}
              {counts[k] > 0 && ` ${counts[k]}`}
            </label>
          ))}
        </div>
      </fieldset>

      {error && (
        <div className="note-box err">
          <Icon name="err" />
          <div>{error}</div>
        </div>
      )}
      {result && job && (
        <div className="note-box ok">
          <Icon name="ok" />
          <div>
            生成好了，译了 {result.stats.pages} 页，{(result.blob.size / 1048576).toFixed(1)} MB。
            {result.stats.overflow > 0 && `有 ${result.stats.overflow} 段译文排版溢出，已保留原文。`}
            {result.stats.skippedPages.length > 0 && `第 ${result.stats.skippedPages.map((p) => p + 1).join('、')} 页为横向页面，已保留原文。`}
            {job.autoDownload && '已开始下载，若未自动弹出请点击下方按钮。'}
            <div className="line">
              <button type="button" className="btn sm primary" onClick={() => download(job.fileName, result.blob, 'application/pdf')}>
                下载
              </button>
              <a className="btn sm" href={result.url} target="_blank" rel="noreferrer">
                打开看看
              </a>
            </div>
          </div>
        </div>
      )}
      {diagSummary && diagSummary.issueCount > 0 && (
        <details className="fold">
          <summary>
            <Icon name="next" size="sm" />
            <span>{diagSummary.issueCount} 段要看一眼</span>
          </summary>
          {diagSummary.issues.map((iss) => (
            <article key={`${iss.pageIndex}-${iss.blockId}`} className="issue">
              <p>{iss.translation || iss.source}</p>
              <footer>
                <span className="badge warn">{iss.label}</span>
                {isReaderDoc ? (
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      void locateDiagIssue(iss.pageIndex, iss.paraId);
                      onClose();
                    }}
                  >
                    第 {iss.pageIndex + 1} 页
                  </button>
                ) : (
                  <span>第 {iss.pageIndex + 1} 页</span>
                )}
              </footer>
            </article>
          ))}
        </details>
      )}
    </Dialog>
  );
}

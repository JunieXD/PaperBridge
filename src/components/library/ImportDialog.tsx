import { useMemo, useRef, useState } from 'react';
import type { Collection } from '../../db/db';
import { extractPdfsFromFileList, scanDataTransfer, type FolderScanResult } from '../../library/folder';
import { flattenCollectionTree, importFromIdentifier, importReferencesText } from '../../library/service';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Tabs } from '../../ui/Seg';
import { TOUCH, useMedia } from '../../ui/useMedia';

type Tab = 'pdf' | 'link' | 'bibtex';

interface Line {
  input: string;
  state: 'pending' | 'running' | 'ok' | 'dup' | 'error';
  text?: string;
  docId?: string;
}

function importedText(r: { added: number; linked: number; skipped: number }): string {
  const parts = [r.added > 0 && `导入了 ${r.added} 条`, r.linked > 0 && `${r.linked} 条本来就有，也放进这个分类了`, r.skipped > 0 && `${r.skipped} 条重复的跳过了`].filter(Boolean);
  return parts.length ? `${parts.join('，')}。` : '里面没有认得的题录。';
}

export function ImportDialog({
  open,
  collectionId,
  collections = [],
  onFiles,
  onFolderScan,
  onClose,
  onImported,
}: {
  open: boolean;
  collectionId?: string;
  collections?: Collection[];
  onFiles: (f: File[]) => void;
  onFolderScan: (scan: Promise<FolderScanResult>, parentCollectionId?: string | null) => void;
  onClose: () => void;
  onImported: (docId: string) => void;
}) {
  const [tab, setTab] = useState<Tab>('pdf');
  const touch = useMedia(TOUCH);
  // Default folder import to top-level (sibling with existing folders) so uploaded folders don't accidentally nest
  const [folderTargetId, setFolderTargetId] = useState<string>('');
  const [text, setText] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [running, setRunning] = useState(false);
  const [bibText, setBibText] = useState('');
  const [bibMsg, setBibMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [over, setOver] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const pdfRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const bibRef = useRef<HTMLInputElement>(null);
  const colTree = useMemo(() => flattenCollectionTree(collections), [collections]);

  const runLinks = async () => {
    const inputs = text
      .split(/[\n\r]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!inputs.length) return;
    const c = new AbortController();
    ctrl.current = c;
    setRunning(true);
    const state: Line[] = inputs.map((input) => ({ input, state: 'pending' }));
    setLines([...state]);
    for (let i = 0; i < state.length && !c.signal.aborted; i++) {
      state[i] = { ...state[i], state: 'running' };
      setLines([...state]);
      try {
        const idx = i;
        const r = await importFromIdentifier(state[i].input, {
          collectionId,
          signal: c.signal,
          onProgress: (msg) => {
            state[idx] = { ...state[idx], text: msg };
            setLines([...state]);
          },
        });
        const linked = r.duplicate && r.linkedToCollection;
        state[i] = {
          ...state[i],
          state: r.duplicate && !linked ? 'dup' : 'ok',
          text: linked
            ? `文库里已经有，也放进这个分类了：${r.title}`
            : r.duplicate
              ? `本来就在${collectionId ? '这个分类' : '文库'}里：${r.title}`
              : `${r.title}${r.note ? `（${r.note}）` : ''}`,
          docId: r.docId,
        };
        if (!r.duplicate || linked) onImported(r.docId);
      } catch (e) {
        if ((e as Error).name === 'AbortError') {
          // 停在半路的这条还没导入，留着下次接着来
          state[i] = { input: state[i].input, state: 'pending' };
          setLines([...state]);
          break;
        }
        state[i] = { ...state[i], state: 'error', text: (e as Error).message };
      }
      setLines([...state]);
    }
    setRunning(false);
    setText(state.filter((l) => l.state === 'error' || l.state === 'pending').map((l) => l.input).join('\n'));
  };

  const importRefs = async (from: string | File) => {
    setRunning(true);
    setBibMsg(null);
    try {
      const r = await importReferencesText(typeof from === 'string' ? from : await from.text(), collectionId);
      setBibMsg({ tone: r.docIds.length ? 'ok' : 'err', text: importedText(r) });
      setBibText('');
      if (r.docIds[0]) onImported(r.docIds[0]);
    } catch (e) {
      setBibMsg({ tone: 'err', text: `没导入成：${(e as Error).message}` });
    } finally {
      setRunning(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} locked={running} title="添加论文" className="import">
      <Tabs<Tab>
        label="从哪里来"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'pdf', label: 'PDF' },
          { value: 'link', label: 'DOI 或链接' },
          { value: 'bibtex', label: '题录' },
        ]}
      />
      {tab === 'pdf' && (
        <div className="form">
          <div
            className="drop"
            data-over={over || undefined}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              onFolderScan(scanDataTransfer(e.dataTransfer), folderTargetId || undefined);
              onClose();
            }}
          >
            <Icon name="upload" size="lg" />
            <p>{touch ? '选几个 PDF，或者一整个文件夹' : '把 PDF 或者整个文件夹拖到这里'}</p>
            <div className="line wrap">
              <button type="button" className="btn primary" data-autofocus="" onClick={() => pdfRef.current?.click()}>
                选 PDF
              </button>
              <button type="button" className="btn" onClick={() => folderRef.current?.click()}>
                选文件夹
              </button>
            </div>
            <p className="hint">文件夹里的子文件夹会变成分类，不是 PDF 的自动跳过。</p>
          </div>
          {colTree.length > 0 && (
            <label className="field">
              <span>文件夹放在哪里</span>
              <select className="select" value={folderTargetId} onChange={(e) => setFolderTargetId(e.target.value)}>
                <option value="">最上层，和现有的分类并列</option>
                {colTree.map(({ col, depth }) => (
                  <option key={col.id} value={col.id}>
                    {'　'.repeat(depth)}
                    {col.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <input
            ref={pdfRef}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) onFiles([...e.target.files]);
              e.target.value = '';
              onClose();
            }}
          />
          <input
            ref={folderRef}
            type="file"
            multiple
            hidden
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={(e) => {
              if (e.target.files?.length) onFolderScan(Promise.resolve(extractPdfsFromFileList(e.target.files)), folderTargetId || null);
              e.target.value = '';
              onClose();
            }}
          />
        </div>
      )}
      {tab === 'link' && (
        <div className="form">
          <label className="field">
            <span>一行一个，DOI、arXiv 编号、论文网址都行</span>
            <textarea
              className="textarea mono"
              rows={5}
              placeholder={'10.1145/3292500.3330701\narXiv:1810.04805\nhttps://example.org/paper.pdf'}
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={running}
            />
          </label>
          <p className="hint">arXiv 的会连 PDF 一起下载。DOI 先取题录，再找能免费下载的 PDF，找不到就只留题录。</p>
          <div className="line">
            {running ? (
              <button type="button" className="btn" onClick={() => ctrl.current?.abort()}>
                停下
              </button>
            ) : (
              <button type="button" className="btn primary" disabled={!text.trim()} onClick={() => void runLinks()}>
                添加
              </button>
            )}
          </div>
          {lines.length > 0 && (
            <ul className="import-lines">
              {lines.map((l, i) => (
                <li key={i} data-state={l.state}>
                  {l.state === 'running' ? <span className="spin" /> : <Icon name={{ pending: 'clock', ok: 'ok', dup: 'info', error: 'err' }[l.state] as 'clock'} />}
                  <div>
                    <p>{l.text || l.input}</p>
                    {l.text && <p className="hint">{l.input}</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {tab === 'bibtex' && (
        <div className="form">
          <label className="field">
            <span>把知网、EndNote、BibTeX、RIS 的题录贴进来</span>
            <textarea
              className="textarea"
              rows={6}
              placeholder="[1] 徐凯翔, 王永贵. 变与不变：……[J]. 西北工业大学学报(社会科学版), 2026(06): 42-49."
              value={bibText}
              onChange={(e) => setBibText(e.target.value)}
              disabled={running}
            />
          </label>
          <p className="hint">知网的关键词会变成标签。以后把知网下载的 PDF 拖进来，会按标题自动对上。</p>
          <div className="line wrap">
            <button type="button" className="btn primary" disabled={running || !bibText.trim()} onClick={() => void importRefs(bibText)}>
              添加
            </button>
            <button type="button" className="btn" disabled={running} onClick={() => bibRef.current?.click()}>
              选题录文件
            </button>
          </div>
          <input
            ref={bibRef}
            type="file"
            accept=".bib,.bibtex,.ris,.enw,.net,.txt"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void importRefs(f);
            }}
          />
          {bibMsg && (
            <div className={`note-box ${bibMsg.tone}`} role="status">
              <Icon name={bibMsg.tone} />
              <div>{bibMsg.text}</div>
            </div>
          )}
          <p className="hint">
            常在网页上找论文的话，装上{' '}
            <a href="https://github.com/royhang/PaperBridge/releases/latest" target="_blank" rel="noreferrer">
              浏览器扩展
            </a>
            ，在知网、arXiv、IEEE 的页面上点一下就存进来。
          </p>
        </div>
      )}
    </Dialog>
  );
}

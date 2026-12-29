import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState, type ReactNode } from 'react';
import { db, type Collection, type DocRecord, type ReadStatus } from '../../db/db';
import { formatCitation } from '../../library/citation';
import { authorName, authorsToText, formatFullDateTime, STATUS_LABEL, textToAuthors } from '../../library/format';
import { addTags, attachPdfFile, deleteTrashed, enrichMetadata, fetchPdfForDoc, removeFromCollection, removeTag, restoreDocs, setStarred, setStatus, trashDocs, updateMeta } from '../../library/service';
import type { ItemType, PaperMeta } from '../../library/types';
import { openDocTab } from '../../lib/nav';
import { LAYER_PANEL, useEscape } from '../../lib/useEscape';
import { exportDocPdf } from '../../services/export';
import { useSettings } from '../../store/settings';
import { useTabs } from '../../store/tabs';
import { confirmAction, toast } from '../../ui/feedback';
import { Icon } from '../../ui/Icon';
import { Menu, MenuItem, MenuLine } from '../../ui/Menu';
import { Seg } from '../../ui/Seg';
import { exportBib } from './cite';
import { CollectionItems } from './DocMenu';

const TYPE_LABEL: Record<ItemType, string> = {
  article: '期刊论文',
  conference: '会议论文',
  preprint: '预印本',
  book: '书',
  chapter: '图书章节',
  thesis: '学位论文',
  report: '报告',
  other: '其他',
};
const SOURCE_LABEL = { pdf: 'PDF 元数据识别', crossref: 'Crossref', arxiv: 'arXiv', bibtex: '导入题录', manual: '手动编辑' };

export function DocDetail({ doc, open, collections, onClose }: { doc: DocRecord; open: boolean; collections: Collection[]; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  useEscape(
    () => {
      if ((document.activeElement as HTMLElement | null)?.closest('input, textarea, select')) return;
      if (editing) setEditing(false);
      else onClose();
    },
    LAYER_PANEL,
    open,
  );
  return editing ? <Editor doc={doc} onDone={() => setEditing(false)} /> : <Summary doc={doc} collections={collections} onEdit={() => setEditing(true)} onClose={onClose} />;
}

function Summary({ doc, collections, onEdit, onClose }: { doc: DocRecord; collections: Collection[]; onEdit: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState('');
  const [menu, setMenu] = useState<'cite' | 'more' | 'collection' | null>(null);
  const [tag, setTag] = useState('');
  const citeRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const colRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const isOpen = useTabs((s) => s.tabs.some((t) => t.docId === doc.id));
  const tagColors = useSettings((s) => s.tagColors ?? {});
  const allTags = useLiveQuery(async () => [...new Set((await db.docs.toArray()).filter((d) => !d.deletedAt).flatMap((d) => d.tags))].sort(), []);
  const notes = useLiveQuery(() => db.notes.where('docId').equals(doc.id).sortBy('pageIndex'), [doc.id]);
  const { meta } = doc;
  const inside = collections.filter((c) => doc.collectionIds.includes(c.id));
  const toggle = (m: typeof menu) => setMenu((now) => (now === m ? null : m));

  /** 要等一会儿的事：按钮上方显示在做什么，做完或出错都有提示 */
  const run = async (what: string, fn: () => Promise<string>) => {
    setBusy(what);
    try {
      toast(await fn());
    } catch (e) {
      toast(`${what}失败：${(e as Error).message}`, 'err');
    } finally {
      setBusy('');
    }
  };
  const getPdf = () =>
    run('下载 PDF', async () => {
      if (!(await fetchPdfForDoc(doc.id, undefined, setBusy))) throw new Error('未找到可直接下载的 PDF，请手动附加');
      return 'PDF 下载完成';
    });
  const copy = (style: 'gbt7714' | 'apa' | 'bibtex') => {
    void navigator.clipboard.writeText(formatCitation(meta, style));
    toast('引用已复制');
  };
  const addTag = () => {
    if (!tag.trim()) return;
    void addTags([doc.id], tag.split(/[,，]/));
    setTag('');
  };
  const trash = async () => {
    useTabs.getState().closeTab(doc.id);
    onClose();
    await trashDocs([doc.id]);
    toast('已移至回收站', 'trash');
  };
  const destroy = async () => {
    if (!(await confirmAction({ title: '彻底删除此文献？', body: `将永久删除「${doc.title}」的 PDF、笔记与翻译缓存，此操作不可恢复。`, confirm: '彻底删除', danger: true }))) return;
    onClose();
    await deleteTrashed([doc.id]);
  };
  const start = doc.status === 'unread' ? '开始阅读' : doc.status === 'done' ? '重新阅读' : isOpen ? '继续阅读' : `继续阅读（第 ${doc.lastPage + 1} 页）`;
  const facts: [string, ReactNode][] = [
    ['类型', TYPE_LABEL[meta.type]],
    ['卷期页', [meta.volume && `${meta.volume} 卷`, meta.issue && `${meta.issue} 期`, meta.pages && `${meta.pages} 页`].filter(Boolean).join('，')],
    ['出版', meta.publisher],
    [
      'DOI',
      meta.doi && (
        <a href={`https://doi.org/${meta.doi}`} target="_blank" rel="noreferrer">
          {meta.doi}
        </a>
      ),
    ],
    [
      'arXiv',
      meta.arxivId && (
        <a href={`https://arxiv.org/abs/${meta.arxivId}`} target="_blank" rel="noreferrer">
          {meta.arxivId}
        </a>
      ),
    ],
    [
      '网址',
      meta.url && /^https?:/i.test(meta.url) ? (
        <a href={meta.url} target="_blank" rel="noreferrer">
          {meta.url}
        </a>
      ) : (
        meta.url
      ),
    ],
    ['文件', doc.hasPdf && `${doc.fileName || 'PDF'}，${(doc.size / 1048576).toFixed(1)} MB`],
    ['添加', formatFullDateTime(doc.addedAt)],
    ['最近打开', doc.lastOpenedAt ? formatFullDateTime(doc.lastOpenedAt) : '尚未打开'],
    ['题录', SOURCE_LABEL[doc.metaSource]],
  ];

  return (
    <>
      <header className="pane-head">
        <Seg<ReadStatus> label="阅读状态" value={doc.status} onChange={(s) => void setStatus([doc.id], s)} options={(['unread', 'reading', 'done'] as const).map((s) => ({ value: s, label: STATUS_LABEL[s] }))} />
        <span className="grow" />
        <button type="button" className="tool star" aria-label={doc.starred ? '取消星标' : '添加星标'} data-tip={doc.starred ? '取消星标' : '添加星标'} aria-pressed={doc.starred} onClick={() => void setStarred([doc.id], !doc.starred)}>
          <Icon name="star" on={doc.starred} />
        </button>
        <button type="button" className="tool" aria-label="收起详情" data-tip="收起 (Esc)" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <div className="info scroll">
        <h2>{doc.title}</h2>
        <p className="dim">{[meta.authors.map(authorName).join('、'), [meta.venue, meta.year].filter(Boolean).join(' '), doc.pageCount > 0 && `${doc.pageCount} 页`].filter(Boolean).join('，')}</p>
        <div className="line info-go">
          {doc.deletedAt ? (
            <button type="button" className="btn primary grow" onClick={() => void restoreDocs([doc.id]).then(onClose)}>
              还原至文库
            </button>
          ) : doc.hasPdf ? (
            <button type="button" className="btn primary grow" onClick={(e) => openDocTab(doc.id, { title: doc.title, background: e.ctrlKey || e.metaKey })}>
              {start}
            </button>
          ) : (
            <>
              <button type="button" className="btn primary grow" disabled={!!busy || !(meta.doi || meta.arxivId || meta.url)} onClick={() => void getPdf()}>
                下载 PDF
              </button>
              <button type="button" className="btn" disabled={!!busy} onClick={() => fileRef.current?.click()}>
                附加 PDF
              </button>
            </>
          )}
          <button ref={citeRef} type="button" className="btn" aria-haspopup="menu" aria-expanded={menu === 'cite'} onClick={() => toggle('cite')}>
            引用
          </button>
          <button ref={moreRef} type="button" className="tool" aria-label="更多" data-tip="更多" aria-haspopup="menu" aria-expanded={menu === 'more'} onClick={() => toggle('more')}>
            <Icon name="more" />
          </button>
        </div>
        <Menu open={menu === 'cite'} onClose={() => setMenu(null)} anchor={citeRef} align="end" label="引用">
          <MenuItem icon="copy" onSelect={() => copy('gbt7714')}>
            复制 GB/T 7714
          </MenuItem>
          <MenuItem icon="copy" onSelect={() => copy('apa')}>
            复制 APA
          </MenuItem>
          <MenuItem icon="copy" onSelect={() => copy('bibtex')}>
            复制 BibTeX
          </MenuItem>
          <MenuItem icon="download" onSelect={() => exportBib([doc])}>
            下载 BibTeX
          </MenuItem>
          <MenuLine />
          <p className="menu-cite">{formatCitation(meta, 'gbt7714')}</p>
        </Menu>
        <Menu open={menu === 'more'} onClose={() => setMenu(null)} anchor={moreRef} align="end" label="更多">
          <MenuItem icon="edit" onSelect={onEdit}>
            编辑题录
          </MenuItem>
          <MenuItem
            icon="refresh"
            disabled={!!busy || !(meta.doi || meta.arxivId)}
            title="按 DOI 或 arXiv 编号重新获取，将覆盖当前内容"
            onSelect={() =>
              void run('获取题录', async () => {
                if (!(await enrichMetadata(doc.id, { force: true }))) throw new Error('未检索到更多信息');
                return '题录已更新';
              })
            }
          >
            联网更新题录
          </MenuItem>
          <MenuLine />
          <MenuItem icon="upload" onSelect={() => fileRef.current?.click()}>
            {doc.hasPdf ? '替换 PDF' : '附加 PDF'}
          </MenuItem>
          {doc.hasPdf && (
            <MenuItem icon="download" disabled={!!busy} onSelect={() => void run('下载 PDF', async () => (await exportDocPdf(doc, setBusy), '已开始下载'))}>
              下载 PDF
            </MenuItem>
          )}
          <MenuLine />
          {doc.deletedAt ? (
            <MenuItem icon="trash" danger onSelect={() => void destroy()}>
              彻底删除
            </MenuItem>
          ) : (
            <MenuItem icon="trash" danger onSelect={() => void trash()}>
              移至回收站
            </MenuItem>
          )}
        </Menu>
        {busy && (
          <p className="line hint">
            <span className="spin" />
            {busy}
          </p>
        )}

        {meta.abstract && (
          <details className="fold" open>
            <summary>
              <Icon name="next" size="sm" />
              <span>摘要</span>
            </summary>
            <p className="prose">{meta.abstract}</p>
          </details>
        )}

        <h3>标签</h3>
        <div className="chips">
          {doc.tags.map((t) => (
            <span key={t} className="chip">
              <i className="dot" data-c={tagColors[t]} />
              {t}
              <button type="button" aria-label={`移除标签 ${t}`} onClick={() => void removeTag([doc.id], t)}>
                <Icon name="close" size="sm" />
              </button>
            </span>
          ))}
          <input
            className="chip chip-new"
            list="pb-tags"
            aria-label="加标签"
            placeholder="加标签"
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            onBlur={addTag}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== ',')) return;
              e.preventDefault();
              addTag();
            }}
          />
          <datalist id="pb-tags">{allTags?.filter((t) => !doc.tags.includes(t)).map((t) => <option key={t} value={t} />)}</datalist>
        </div>

        <h3>分类</h3>
        <div className="chips">
          {inside.map((c) => (
            <span key={c.id} className="chip">
              {c.name}
              <button type="button" aria-label={`从分类「${c.name}」移除`} onClick={() => void removeFromCollection([doc.id], c.id)}>
                <Icon name="close" size="sm" />
              </button>
            </span>
          ))}
          <button ref={colRef} type="button" className="chip chip-new" aria-haspopup="menu" aria-expanded={menu === 'collection'} onClick={() => toggle('collection')}>
            添加到分类
          </button>
          <Menu open={menu === 'collection'} onClose={() => setMenu(null)} anchor={colRef} label="添加到分类">
            <CollectionItems ids={[doc.id]} collections={collections} inside={doc.collectionIds} onDone={() => setMenu(null)} />
          </Menu>
        </div>

        <h3>笔记{notes && notes.length > 0 && <small className="num">{notes.length}</small>}</h3>
        {notes?.length ? (
          <div className="stack">
            {notes.map((n) => (
              <button key={n.id} type="button" className="note" data-c={n.color} title="打开论文，跳到这里" onClick={() => openDocTab(doc.id, { title: doc.title, page: n.pageIndex + 1 })}>
                <span className="quote">{n.quote}</span>
                {n.translation && <span className="note-tr">{n.translation}</span>}
                {n.comment && <span className="note-mine">{n.comment}</span>}
                <small>第 {n.pageIndex + 1} 页</small>
              </button>
            ))}
          </div>
        ) : (
          <p className="hint">暂无笔记。阅读时选中正文即可高亮或添加批注。</p>
        )}

        <h3>题录</h3>
        <dl className="facts">
          {facts
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>
        <button type="button" className="btn quiet sm" onClick={onEdit}>
          编辑题录
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void run('附加 PDF', async () => (await attachPdfFile(doc.id, f), '已附加 PDF'));
        }}
      />
    </>
  );
}

const FIELDS: { key: 'venue' | 'volume' | 'issue' | 'pages' | 'publisher' | 'doi' | 'arxivId' | 'url'; label: string; wide?: boolean }[] = [
  { key: 'venue', label: '期刊或会议', wide: true },
  { key: 'volume', label: '卷' },
  { key: 'issue', label: '期' },
  { key: 'pages', label: '页码' },
  { key: 'publisher', label: '出版社' },
  { key: 'doi', label: 'DOI' },
  { key: 'arxivId', label: 'arXiv 编号' },
  { key: 'url', label: '网址', wide: true },
];

function Editor({ doc, onDone }: { doc: DocRecord; onDone: () => void }) {
  // 只记改过的几项。没改的一直跟着这篇论文走：正改着的时候，上网查到的、别的设备同步来的新题录不会被旧的盖回去
  const [edits, setEdits] = useState<Partial<PaperMeta>>({});
  const [authorsEdit, setAuthors] = useState<string | null>(null);
  const draft: PaperMeta = { ...doc.meta, ...edits };
  const authors = authorsEdit ?? authorsToText(doc.meta.authors);
  const patch = (p: Partial<PaperMeta>) => setEdits((d) => ({ ...d, ...p }));
  return (
    <form
      className="info-edit"
      onSubmit={(e) => {
        e.preventDefault();
        const trimmed = Object.fromEntries(FIELDS.filter((f) => f.key in edits).map((f) => [f.key, edits[f.key]?.trim() || undefined]));
        void updateMeta(doc.id, { ...edits, ...trimmed, ...(authorsEdit !== null && { authors: textToAuthors(authorsEdit) }) }).then(() => {
          toast('题录已保存');
          onDone();
        });
      }}
    >
      <header className="pane-head">
        <b>编辑题录</b>
      </header>
      <div className="info scroll form">
        <label className="field">
          <span>标题</span>
          <textarea className="textarea" rows={3} value={draft.title} onChange={(e) => patch({ title: e.target.value })} />
        </label>
        <label className="field">
          <span>作者（格式：姓, 名；多位用分号分隔）</span>
          <textarea className="textarea" rows={3} value={authors} onChange={(e) => setAuthors(e.target.value)} />
        </label>
        <div className="cols">
          <label className="field">
            <span>类型</span>
            <select className="select" value={draft.type} onChange={(e) => patch({ type: e.target.value as ItemType })}>
              {Object.entries(TYPE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>年份</span>
            <input className="input" inputMode="numeric" value={draft.year ?? ''} onChange={(e) => patch({ year: Number(e.target.value.replace(/\D/g, '')) || undefined })} />
          </label>
          {FIELDS.map((f) => (
            <label key={f.key} className={`field${f.wide ? ' wide' : ''}`}>
              <span>{f.label}</span>
              <input className="input" value={draft[f.key] ?? ''} onChange={(e) => patch({ [f.key]: e.target.value || undefined })} />
            </label>
          ))}
        </div>
        <label className="field">
          <span>摘要</span>
          <textarea className="textarea" rows={7} value={draft.abstract ?? ''} onChange={(e) => patch({ abstract: e.target.value || undefined })} />
        </label>
      </div>
      <footer className="line">
        <button type="submit" className="btn primary">
          保存
        </button>
        <button type="button" className="btn quiet" onClick={onDone}>
          取消
        </button>
      </footer>
    </form>
  );
}

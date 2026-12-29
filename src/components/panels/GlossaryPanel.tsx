import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { db, uid, type GlossaryEntry } from '../../db/db';
import { csvCell, parseGlossary } from '../../lib/csv';
import { download } from '../../services/export';
import { countGlossaryAffected, retranslateGlossaryTerms } from '../../services/fulltext';
import { describeError, translateText } from '../../services/translate';
import { useReader } from '../../store/reader';
import { toast } from '../../ui/feedback';
import { Icon } from '../../ui/Icon';
import { Menu, MenuItem } from '../../ui/Menu';
import { Seg } from '../../ui/Seg';

export function GlossaryPanel() {
  const docId = useReader((s) => s.docId);
  const entries = useLiveQuery(
    () => db.glossary.where('scope').anyOf(docId ? ['global', docId] : ['global']).sortBy('source'),
    [docId],
  );
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [scope, setScope] = useState<'global' | 'doc'>('global');
  const [query, setQuery] = useState('');
  const [suggesting, setSuggesting] = useState(false);
  const [changedTerms, setChangedTerms] = useState<string[]>([]);
  const [affected, setAffected] = useState<{ count: number; pages: number[] } | null>(null);
  const [retranslating, setRetranslating] = useState(false);
  const [more, setMore] = useState(false);
  const sourceRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);

  const trackChangedTerm = (term: string) => {
    const t = term.trim();
    if (!t || !docId) return;
    setChangedTerms((prev) => (prev.some((x) => x.toLowerCase() === t.toLowerCase()) ? prev : [...prev, t]));
  };

  useEffect(() => {
    if (!docId || !changedTerms.length) return;
    let cancelled = false;
    void countGlossaryAffected(changedTerms).then((res) => {
      if (!cancelled) setAffected(res.count > 0 ? res : null);
    });
    return () => {
      cancelled = true;
    };
  }, [docId, changedTerms]);

  const visibleAffected = docId && changedTerms.length > 0 ? affected : null;

  useEffect(() => {
    let alive = true;
    const apply = () => {
      if (!alive) return;
      const h = useReader.getState().handoff;
      if (h?.target !== 'glossary') return;
      setSource(h.text.slice(0, 120));
      setTarget('');
      useReader.getState().consumeHandoff();
      setTimeout(() => targetRef.current?.focus(), 0);
    };
    const unsub = useReader.subscribe(apply);
    queueMicrotask(apply);
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  const add = async () => {
    if (!source.trim() || !target.trim()) return;
    const termSource = source.trim();
    const sc = scope === 'doc' && docId ? docId : 'global';
    const now = Date.now();
    const dup = await db.glossary.where('scope').equals(sc).filter((g) => g.source.toLowerCase() === termSource.toLowerCase()).first();
    if (dup) await db.glossary.update(dup.id, { target: target.trim(), updatedAt: now });
    else await db.glossary.add({ id: uid(), source: termSource, target: target.trim(), scope: sc, createdAt: now, updatedAt: now });
    trackChangedTerm(termSource);
    setSource('');
    setTarget('');
  };

  const suggest = async () => {
    if (!source.trim()) return;
    setSuggesting(true);
    try {
      const name = await translateText(source.trim(), { docId: docId ?? undefined });
      // 等的时候原文换了，或者自己填了译名，就不动
      setTarget((now) => (now === target && sourceRef.current?.value === source ? name : now));
    } catch (e) {
      toast(describeError(e), 'err');
    } finally {
      setSuggesting(false);
    }
  };

  const shown = (entries ?? []).filter(
    (e) => !query || e.source.toLowerCase().includes(query.toLowerCase()) || e.target.includes(query),
  );

  const importFile = async (f: File) => {
    const sc = scope === 'doc' && docId ? docId : 'global';
    try {
      const rows = parseGlossary(await f.text());
      const now = Date.now();
      await db.glossary.bulkAdd(rows.map((r) => ({ ...r, id: uid(), scope: sc, createdAt: now, updatedAt: now })));
      for (const r of rows) trackChangedTerm(r.source);
      toast(`导入了 ${rows.length} 条术语`);
    } catch (e) {
      toast(`没导入成：${(e as Error).message}`, 'err');
    }
  };
  const exportFile = () =>
    download(
      'glossary.csv',
      'source,target,note\n' + (entries ?? []).map((e) => [e.source, e.target, e.note ?? ''].map(csvCell).join(',')).join('\n'),
      'text/csv;charset=utf-8',
    );
  const retranslate = async () => {
    setRetranslating(true);
    try {
      const res = await retranslateGlossaryTerms(changedTerms);
      setChangedTerms([]);
      setAffected(null);
      toast(`重译了 ${res.retranslated} 段${res.skippedManual ? `，你改过的 ${res.skippedManual} 段没动` : ''}`);
    } catch (e) {
      toast(describeError(e), 'err');
    } finally {
      setRetranslating(false);
    }
  };

  return (
    <>
      <div className="panel-opts">
        <div className="search grow">
          <Icon name="search" size="sm" />
          <input placeholder="搜术语" aria-label="搜术语" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <button ref={moreRef} type="button" className="tool" aria-label="导入和导出" data-tip="导入和导出" aria-haspopup="menu" aria-expanded={more} onClick={() => setMore((v) => !v)}>
          <Icon name="more" />
        </button>
        <Menu open={more} onClose={() => setMore(false)} anchor={moreRef} align="end" label="导入和导出">
          <MenuItem icon="upload" title="CSV 或 TSV，每行：原文,译名[,备注]" onSelect={() => fileRef.current?.click()}>
            导入 CSV
          </MenuItem>
          <MenuItem icon="download" disabled={!entries?.length} onSelect={exportFile}>
            导出 CSV
          </MenuItem>
        </Menu>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.tsv,.txt"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void importFile(f);
          }}
        />
      </div>
      <div className="panel-body scroll">
        {visibleAffected && visibleAffected.count > 0 && (
          <div className="note-box">
            <Icon name="info" />
            <div>
              术语改了，影响这篇里已经译好的 {visibleAffected.count} 段（第 {visibleAffected.pages.slice(0, 6).join('、')}
              {visibleAffected.pages.length > 6 ? ' 等' : ''} 页）。
              <div className="line">
                <button type="button" className="btn sm primary" disabled={retranslating} onClick={() => void retranslate()}>
                  {retranslating ? '正在重译' : '只重译这几段'}
                </button>
                <button type="button" className="btn quiet sm" disabled={retranslating} onClick={() => setChangedTerms([])}>
                  不用
                </button>
              </div>
            </div>
          </div>
        )}
        {shown.length ? (
          <div className="terms">
            {shown.map((e) => (
              <GlossaryRow key={e.id} e={e} onChanged={trackChangedTerm} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <p>{entries?.length ? '没有找到' : '还没有术语。加进来以后，用大模型翻译时会照着这里的译名。'}</p>
          </div>
        )}
      </div>
      <form
        className="panel-foot terms-new"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input ref={sourceRef} className="input" aria-label="原文" placeholder="原文，比如 attention head" value={source} onChange={(e) => setSource(e.target.value)} />
        <div className="line">
          <input ref={targetRef} className="input" aria-label="译名" placeholder="译名" value={target} onChange={(e) => setTarget(e.target.value)} />
          <button type="button" className="tool" aria-label="让翻译服务给个译名" data-tip="让翻译服务给个译名" onClick={() => void suggest()} disabled={suggesting || !source}>
            {suggesting ? <span className="spin" /> : <Icon name="translate" />}
          </button>
        </div>
        <div className="line">
          <Seg
            label="用在哪里"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'global', label: '所有论文' },
              { value: 'doc', label: '只这一篇' },
            ]}
          />
          <span className="grow" />
          <button type="submit" className="btn primary" disabled={!source.trim() || !target.trim()}>
            添加
          </button>
        </div>
      </form>
    </>
  );
}

function GlossaryRow({ e, onChanged }: { e: GlossaryEntry; onChanged: (source: string) => void }) {
  /** 正在改、还没存进去的译名。没在改的时候显示存着的那份，别处改了也跟得上 */
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === e.target) setDraft(null);
  return (
    <div className="term">
      <span>
        {e.source}
        {e.scope !== 'global' && <span className="badge">这一篇</span>}
      </span>
      <input
        aria-label={`${e.source} 的译名`}
        value={draft ?? e.target}
        onChange={(ev) => setDraft(ev.target.value)}
        onKeyDown={(ev) => ev.key === 'Enter' && ev.currentTarget.blur()}
        onBlur={() => {
          if (draft === null) return;
          const target = draft.trim();
          setDraft(target || null);
          if (!target || target === e.target) return;
          void db.glossary.update(e.id, { target, updatedAt: Date.now() });
          onChanged(e.source);
        }}
      />
      <button
        type="button"
        className="tool sm"
        aria-label={`删除 ${e.source}`}
        data-tip="删除"
        onClick={() => {
          void db.glossary.delete(e.id);
          onChanged(e.source);
        }}
      >
        <Icon name="trash" size="sm" />
      </button>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { describeError, fillTemplate, getChatLLM, getTranslator, langLabel, translateText } from '../../services/translate';
import { useReader, type TranslateJob } from '../../store/reader';
import { useSettings } from '../../store/settings';
import { openSettings } from '../../lib/nav';
import { LANGUAGES, type LangCode } from '../../providers/types';
import { createStreamSmoother, type StreamSmoother } from '../../lib/chatStream';
import { Icon } from '../../ui/Icon';
import { Markdown, StreamingMarkdown } from '../Markdown';

interface Entry {
  job: TranslateJob;
  output: string;
  status: 'running' | 'done' | 'error';
  error?: string;
  provider?: string;
}

async function explain(text: string, signal: AbortSignal, onDelta: (s: string) => void) {
  const { cfg, provider } = getChatLLM();
  const s = useSettings.getState();
  const title = useReader.getState().title;
  let out = '';
  for await (const d of provider.chat({
    signal,
    temperature: cfg.temperature ?? 0.3,
    messages: [
      { role: 'system', content: fillTemplate(s.prompts.explainSystem, { to: langLabel(s.targetLang) }) },
      { role: 'user', content: `Paper: ${title}\n\nSelected passage:\n"""\n${text}\n"""` },
    ],
  })) {
    out += d;
    onDelta(out);
  }
  return out;
}

export function TranslatePanel() {
  const job = useReader((s) => s.job);
  const docId = useReader((s) => s.docId) ?? undefined;
  const title = useReader((s) => s.title);
  const [history, setHistory] = useState<Entry[]>([]);
  const [manual, setManual] = useState('');
  const ctrlRef = useRef<AbortController | null>(null);
  const smootherRef = useRef<StreamSmoother | null>(null);

  const run = (j: TranslateJob, bypassCache = false) => {
    ctrlRef.current?.abort();
    smootherRef.current?.stop();
    smootherRef.current = null;
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    let providerName = '';
    try {
      providerName = j.mode === 'explain' ? getChatLLM().cfg.name : getTranslator().cfg.name;
    } catch {
      /* reported below */
    }
    const entry: Entry = { job: j, output: '', status: 'running', provider: providerName };
    setHistory((h) => [entry, ...h.filter((e) => e.job.id !== j.id)].slice(0, 30));
    const update = (patch: Partial<Entry>) =>
      setHistory((h) => h.map((e) => (e.job.id === j.id ? { ...e, ...patch } : e)));
    const smoother = createStreamSmoother((output) => update({ output }));
    smootherRef.current = smoother;
    const onDelta = (full: string) => smoother.setTarget(full);
    const p =
      j.mode === 'explain'
        ? explain(j.text, ctrl.signal, onDelta)
        : translateText(j.text, { docId, docTitle: title, signal: ctrl.signal, onDelta, bypassCache });
    p.then(
      (output) => {
        smoother.stop();
        if (smootherRef.current === smoother) smootherRef.current = null;
        update({ output, status: 'done' });
      },
      (e) => {
        smoother.stop();
        if (smootherRef.current === smoother) smootherRef.current = null;
        update({ status: 'error', error: describeError(e) });
      },
    );
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void (job && run(job)), [job?.id]);
  useEffect(
    () => () => {
      ctrlRef.current?.abort();
      smootherRef.current?.stop();
      smootherRef.current = null;
    },
    [],
  );

  const [current, ...older] = history;
  const submit = () => {
    if (!manual.trim()) return;
    useReader.getState().startJob(manual.trim(), 'translate');
    setManual('');
  };

  return (
    <>
      <LangBar />
      <div className="panel-body scroll">
        {current ? (
          [current, ...older].map((e, i) => <EntryView key={e.job.id} entry={e} folded={i > 0} onRetry={() => run({ ...e.job, id: Date.now() }, true)} />)
        ) : (
          <div className="empty">
            <Icon name="translate" size="lg" />
            <p>在论文上选中一段，点“翻译”或“解释”，结果会出现在这里。</p>
          </div>
        )}
      </div>
      <div className="panel-foot">
        <div className="composer">
          <textarea
            placeholder="输入或粘贴要翻译的文字，Ctrl+Enter 翻译"
            aria-label="要翻译的文字"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div>
            <button type="button" className="send" aria-label="翻译" data-tip="翻译 (Ctrl/Cmd+Enter)" disabled={!manual.trim()} onClick={submit}>
              <Icon name="send" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

/** 跳到论文上这段话所在的地方，并把它重新标出来。译文那一侧没显示时，切到双栏。 */
function locate({ pageIndex, layer = 'original', rects }: TranslateJob) {
  if (pageIndex === undefined) return;
  const st = useReader.getState();
  if (st.viewMode !== 'dual' && st.viewMode !== layer) st.setViewMode('dual');
  if (rects?.length) st.setPinnedSelection({ pageIndex, rects, layer });
  st.scrollTo(pageIndex);
}

function EntryView({ entry, folded, onRetry }: { entry: Entry; folded: boolean; onRetry: () => void }) {
  const { job, output, status, error, provider } = entry;
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <article className="entry">
      {/* 前面翻过的，原文先只露两行，点一下看全 */}
      {folded ? (
        <button type="button" className="quote quote-more" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className={open ? undefined : 'fold'}>{job.text}</span>
        </button>
      ) : (
        <blockquote className="quote">{job.text}</blockquote>
      )}
      {output && (job.mode === 'translate' ? <div className="prose keep">{output}</div> : status === 'running' ? <StreamingMarkdown text={output} /> : <Markdown text={output} />)}
      {status === 'running' && !output && (
        <p className="line hint">
          <span className="spin" />
          {job.mode === 'explain' ? '正在解释' : '正在翻译'}
        </p>
      )}
      {status === 'error' && (
        <div className="note-box err">
          <Icon name="err" />
          <div>
            {error}
            {/尚未配置/.test(error ?? '') && (
              <button type="button" className="btn sm" onClick={() => openSettings('providers')}>
                去设置
              </button>
            )}
          </div>
        </div>
      )}
      <footer>
        {job.pageIndex !== undefined && (
          <button type="button" className="link" onClick={() => locate(job)}>
            第 {job.pageIndex + 1} 页
          </button>
        )}
        <button type="button" className="link" disabled={!output} onClick={copy}>
          {copied ? '已复制' : '复制'}
        </button>
        <button type="button" className="link" disabled={status === 'running'} title="不用缓存，重新请求一次" onClick={onRetry}>
          {job.mode === 'explain' ? '重新解释' : '重新翻译'}
        </button>
        {provider && <span className="clip">{provider}</span>}
      </footer>
    </article>
  );
}

/** 从什么语言译成什么语言，用哪个服务。 */
export function LangBar() {
  const s = useSettings();
  const translator = s.providers.find((p) => p.id === s.translateProviderId);
  const languages = (list: readonly { code: LangCode; label: string }[]) =>
    list.map((l) => (
      <option key={l.code} value={l.code}>
        {l.label}
      </option>
    ));
  return (
    <div className="panel-opts">
      <select className="select ghost" value={s.sourceLang} onChange={(e) => s.set({ sourceLang: e.target.value as LangCode })} aria-label="原文语言">
        {languages(LANGUAGES)}
      </select>
      <span className="dim">译成</span>
      <select className="select ghost" value={s.targetLang} onChange={(e) => s.set({ targetLang: e.target.value as LangCode })} aria-label="译文语言">
        {languages(LANGUAGES.filter((l) => l.code !== 'auto'))}
      </select>
      <span className="grow" />
      <select
        className="select ghost"
        value={translator?.id ?? ''}
        onChange={(e) => {
          if (e.target.value === '__add') openSettings('providers');
          else s.set({ translateProviderId: e.target.value || null });
        }}
        aria-label="翻译服务"
      >
        {!translator && <option value="">还没选翻译服务</option>}
        {s.providers.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        <option value="__add">添加服务</option>
      </select>
    </div>
  );
}

import { useSettings } from '../../store/settings';
import { isLLM } from './kinds';

export function TranslateSection() {
  const s = useSettings();
  return (
    <>
      <section className="form">
        <h3>用哪个服务</h3>
        <div className="cols">
          <label className="field">
            <span>翻译</span>
            <select className="select" value={s.translateProviderId ?? ''} onChange={(e) => s.set({ translateProviderId: e.target.value || null })}>
              <option value="">还没选</option>
              {s.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>解释和问答</span>
            <select className="select" value={s.chatProviderId ?? ''} onChange={(e) => s.set({ chatProviderId: e.target.value || null })}>
              <option value="">还没选</option>
              {s.providers
                .filter((p) => isLLM(p.kind))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
      </section>

      <section className="form">
        <h3>翻译</h3>
        <label className="field">
          <span>选中文字以后</span>
          <select className="select" value={s.selectionAction} onChange={(e) => s.set({ selectionAction: e.target.value as typeof s.selectionAction })}>
            <option value="popup">浮出工具条</option>
            <option value="auto-translate">马上翻译，同时浮出工具条</option>
            <option value="none">什么都不做</option>
          </select>
        </label>
        <div className="cols">
          <label className="field">
            <span>全文翻译时，同时发几个请求：{s.concurrency}</span>
            <input type="range" min={1} max={3} value={Math.min(3, s.concurrency)} onChange={(e) => s.set({ concurrency: Number(e.target.value) })} />
            <span className="hint">最多 3 个，再多容易被接口限流。</span>
          </label>
          <label className="field">
            <span>一个请求里放几段：{s.batchSize}</span>
            <input type="range" min={1} max={20} value={s.batchSize} onChange={(e) => s.set({ batchSize: Number(e.target.value) })} />
            <span className="hint">放得多省 token，小模型建议 1 到 4 段。</span>
          </label>
        </div>
        <label className="check switch">
          <input type="checkbox" checked={s.autoTerms !== false} onChange={(e) => s.set({ autoTerms: e.target.checked })} />
          翻译全文前先定好术语
          <span className="hint">大模型先读前两页，列出这篇论文的术语，全文译名就一致了。可以在“术语”里改。</span>
        </label>
      </section>

      <section className="form">
        <h3>问答</h3>
        <label className="field">
          <span>怎么回答</span>
          <select className="select" value={s.chatMode ?? 'extended'} onChange={(e) => s.set({ chatMode: e.target.value as typeof s.chatMode })}>
            <option value="extended">先依据原文，原文没讲的补充背景知识</option>
            <option value="strict">只依据原文</option>
          </select>
        </label>
        <label className="field">
          <span>提问时带上多少论文内容</span>
          <select className="select" value={s.chatContextMode ?? 'smart'} onChange={(e) => s.set({ chatContextMode: e.target.value as typeof s.chatContextMode })}>
            <option value="smart">只带最相关的几页，省 token</option>
            <option value="full">全文，太长时自动挑选</option>
            <option value="none">不带，只看引用的段落和前面的对话</option>
          </select>
          <span className="hint">最相关的几页在本机挑：首页、当前页，加上和问题最像的页。</span>
        </label>
        <label className="field">
          <span>对话长了，前面的问答怎么带上</span>
          <select className="select" value={s.chatCompactionMode} onChange={(e) => s.set({ chatCompactionMode: e.target.value as typeof s.chatCompactionMode })}>
            <option value="instant">在本机压成要点，不另外调用模型</option>
            <option value="llm">请模型在后台写摘要，更连贯</option>
          </select>
          <span className="hint">只影响发给模型的内容，完整的对话一直都在。</span>
        </label>
      </section>
    </>
  );
}

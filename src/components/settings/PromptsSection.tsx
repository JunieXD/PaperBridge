import { DEFAULT_PROMPTS, useSettings, type PromptTemplates } from '../../store/settings';

const FIELDS: { key: keyof PromptTemplates; label: string; vars: string; note?: string }[] = [
  { key: 'translateSystem', label: '翻译', vars: '{{from}} {{to}} {{glossary}} {{context}}', note: '改了以后，以前的翻译缓存不再使用。' },
  { key: 'explainSystem', label: '解释', vars: '{{to}}' },
  { key: 'chatSystem', label: '问答', vars: '{{to}} {{title}}', note: '“翻译与问答”里选的回答方式会自动接在后面。' },
];

export function PromptsSection() {
  const prompts = useSettings((s) => s.prompts);
  const set = useSettings((s) => s.set);
  return (
    <section className="form">
      {FIELDS.map((f) => (
        <div className="field" key={f.key}>
          <div className="line">
            <h3 className="grow">{f.label}</h3>
            <button type="button" className="btn quiet sm" disabled={prompts[f.key] === DEFAULT_PROMPTS[f.key]} onClick={() => set({ prompts: { ...prompts, [f.key]: DEFAULT_PROMPTS[f.key] } })}>
              恢复默认
            </button>
          </div>
          <textarea className="textarea mono" aria-label={`${f.label}提示词`} rows={7} value={prompts[f.key]} onChange={(e) => set({ prompts: { ...prompts, [f.key]: e.target.value } })} />
          <span className="hint">
            可以用的变量：<span className="mono">{f.vars}</span>
            {f.note && `。${f.note}`}
          </span>
        </div>
      ))}
    </section>
  );
}

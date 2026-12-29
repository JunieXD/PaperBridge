import { useState } from 'react';
import { uid } from '../../db/db';
import { desktop } from '../../lib/desktop';
import type { SettingsSection } from '../../lib/nav';
import { PROVIDER_PRESETS } from '../../providers';
import { parseApiSnippet } from '../../providers/quickParse';
import { useSettings } from '../../store/settings';
import { confirmAction, toast } from '../../ui/feedback';
import { Icon } from '../../ui/Icon';
import { useSettingsDraft } from './draft';
import { isLLM, KIND_LABEL } from './kinds';
import { ProviderEditor } from './ProviderEditor';
import { isLocalEndpoint } from './proxy';

const COMMON = ['DeepSeek', 'OpenAI', '通义千问 DashScope', '智谱 GLM', '硅基流动 SiliconFlow', 'Moonshot/Kimi', 'Anthropic Claude', 'Google Gemini', 'OpenRouter', 'Ollama local'];

export function ProvidersSection({ detectedProxy, onOpenSection }: { detectedProxy: string | null; onOpenSection: (s: SettingsSection) => void }) {
  const providers = useSettings((s) => s.providers);
  const proxyToken = useSettings((s) => s.proxyToken);
  const removeProvider = useSettings((s) => s.removeProvider);
  const upsertProvider = useSettings((s) => s.upsertProvider);
  const setSettings = useSettings((s) => s.set);
  const translateId = useSettings((s) => s.translateProviderId);
  const chatId = useSettings((s) => s.chatProviderId);
  const editing = useSettingsDraft((s) => s.editingProvider);
  const setEditing = useSettingsDraft((s) => s.setEditingProvider);
  const snippet = useSettingsDraft((s) => s.snippet);
  const setSnippet = useSettingsDraft((s) => s.setSnippet);
  const [pasteError, setPasteError] = useState('');

  const shouldDefaultProxy = (baseUrl?: string, force?: boolean) =>
    !desktop() && !isLocalEndpoint(baseUrl) && (!!detectedProxy || !!proxyToken || !!force);

  if (editing) return <ProviderEditor detectedProxy={detectedProxy} onDone={() => setEditing(null)} onOpenSection={onOpenSection} />;

  const startPreset = (label: string) => {
    const pr = PROVIDER_PRESETS.find((p) => p.label === label);
    if (!pr) return;
    setEditing({
      isPreset: true,
      makeDefault: true,
      cfg: {
        id: uid(),
        name: pr.label,
        kind: pr.kind,
        baseUrl: pr.baseUrl,
        apiKey: '',
        model: pr.model,
        useProxy: shouldDefaultProxy(pr.baseUrl, !!pr.note),
      },
    });
  };

  const handleSmartParse = (text = snippet) => {
    const parsed = parseApiSnippet(text);
    if (!parsed) {
      setPasteError('没认出 Key、网址或者配置，检查一下贴的内容。');
      return;
    }
    if (parsed.providers?.length) {
      for (const p of parsed.providers) {
        upsertProvider({ ...p, id: p.id || uid(), useProxy: p.useProxy ?? shouldDefaultProxy(p.baseUrl) });
      }
      setSnippet('');
      toast(parsed.summary);
      return;
    }
    setSnippet('');
    setPasteError('');
    setEditing({
      isPreset: false,
      makeDefault: true,
      cfg: {
        id: uid(),
        name: parsed.name ?? '自定义服务',
        kind: parsed.kind ?? 'openai',
        baseUrl: parsed.baseUrl,
        apiKey: parsed.apiKey ?? '',
        model: parsed.model,
        useProxy: shouldDefaultProxy(parsed.baseUrl, !!parsed.useProxy),
      },
    });
  };

  const copyConfigs = () => {
    const payload = JSON.stringify({ providers, translateProviderId: translateId, chatProviderId: chatId }, null, 2);
    void navigator.clipboard.writeText(payload);
    toast('配置已复制，里面有 Key，贴到另一台设备的同一个地方就能用');
  };

  const remove = async (id: string, name: string) => {
    if (await confirmAction({ title: `删除「${name}」？`, body: '保存在本机的 Key 会一起删掉。', confirm: '删除', danger: true })) removeProvider(id);
  };

  return (
    <>
      {providers.length > 0 && (
        <section className="form">
          <div className="line">
            <h3 className="grow">已经添加的</h3>
            <button type="button" className="btn quiet sm" onClick={copyConfigs}>
              复制全部配置
            </button>
          </div>
          <div className="cards">
            {providers.map((p) => (
              <div key={p.id} className="provider">
                <div className="grow">
                  <b className="clip">{p.name || KIND_LABEL[p.kind]}</b>
                  <p className="hint clip">
                    {p.model || KIND_LABEL[p.kind]}
                    {p.useProxy && !desktop() ? '，走代理' : ''}
                  </p>
                </div>
                <button type="button" className="chip" aria-pressed={translateId === p.id} onClick={() => setSettings({ translateProviderId: p.id })}>
                  {translateId === p.id ? '翻译在用' : '用来翻译'}
                </button>
                {isLLM(p.kind) && (
                  <button type="button" className="chip" aria-pressed={chatId === p.id} onClick={() => setSettings({ chatProviderId: p.id })}>
                    {chatId === p.id ? '问答在用' : '用来问答'}
                  </button>
                )}
                <button type="button" className="tool" aria-label={`编辑 ${p.name}`} data-tip="编辑" onClick={() => setEditing({ cfg: { ...p }, isPreset: false, makeDefault: false })}>
                  <Icon name="edit" />
                </button>
                <button type="button" className="tool" aria-label={`删除 ${p.name}`} data-tip="删除" onClick={() => void remove(p.id, p.name)}>
                  <Icon name="trash" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="form">
        <h3>添加服务</h3>
        <p className="hint">选一家，填上 Key 就能用。</p>
        <div className="presets">
          {COMMON.map((label) => {
            const pr = PROVIDER_PRESETS.find((p) => p.label === label);
            return (
              pr && (
                <button key={label} type="button" className="preset" onClick={() => startPreset(label)}>
                  <b className="clip">{pr.label}</b>
                  <small className="clip">{pr.model ?? KIND_LABEL[pr.kind]}</small>
                </button>
              )
            );
          })}
          <button
            type="button"
            className="preset"
            onClick={() => setEditing({ isPreset: false, makeDefault: true, cfg: { id: uid(), name: '', kind: 'openai', apiKey: '', model: '', useProxy: shouldDefaultProxy() } })}
          >
            <b>其他</b>
            <small className="clip">中转站、DeepL、百度、有道</small>
          </button>
        </div>
      </section>

      <section className="form">
        <h3>或者直接贴过来</h3>
        <textarea
          className="textarea mono"
          rows={3}
          aria-label="贴配置"
          placeholder={'https://api.deepseek.com/v1  sk-xxxx'}
          value={snippet}
          onChange={(e) => {
            setSnippet(e.target.value);
            setPasteError('');
          }}
        />
        <p className="hint">网址加 Key、.env、curl 命令，或者从别的设备复制来的配置都行。</p>
        {pasteError && (
          <div className="note-box err">
            <Icon name="err" />
            <div>{pasteError}</div>
          </div>
        )}
        <div className="line">
          <button type="button" className="btn primary" disabled={!snippet.trim()} onClick={() => handleSmartParse()}>
            识别
          </button>
        </div>
        <p className="hint">
          Key 只保存在本机。打开云同步时，会先在本机加密再上传。
          {!desktop() && detectedProxy && `已经找到代理 ${detectedProxy}，新加的服务会自动走它。`}
        </p>
      </section>
    </>
  );
}

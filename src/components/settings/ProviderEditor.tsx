import { useEffect, useRef, useState } from 'react';
import { desktop } from '../../lib/desktop';
import type { SettingsSection } from '../../lib/nav';
import { PROVIDER_PRESETS, createProvider, testProvider } from '../../providers';
import { makeContext } from '../../providers/http';
import { ensureOk } from '../../providers/sse';
import type { ProviderConfig, ProviderKind } from '../../providers/types';
import { describeError } from '../../services/translate';
import { defaultProxyUrl, useSettings } from '../../store/settings';
import { useSync } from '../../store/sync';
import { toast } from '../../ui/feedback';
import { Icon } from '../../ui/Icon';
import { Popover } from '../../ui/Popover';
import { useSettingsDraft } from './draft';
import { isLLM, KIND_LABEL } from './kinds';
import { detectAvailableProxy, isLocalEndpoint, isNetworkOrCorsError, isProxyHostError, isProxyTokenError, probeProxy } from './proxy';

type ProxyWizardState = {
  reason: 'token' | 'missing' | 'host';
  retryAction: 'models' | 'test' | 'testAndSave';
  detectedUrl?: string;
  host?: string;
};

const BASE_URLS: Partial<Record<ProviderKind, string>> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
};

/** 代理的地址和令牌：“更多选项”里有，找不到代理时的提示里也有 */
function ProxyFields({ hint, onEnter }: { hint?: string; onEnter?: () => void }) {
  const { proxyUrl, proxyToken, set } = useSettings();
  return (
    <div className="cols">
      <label className="field">
        <span>代理地址</span>
        <input className="input" value={proxyUrl} onChange={(e) => set({ proxyUrl: e.target.value.trim() })} placeholder={hint || 'http://127.0.0.1:8787'} />
      </label>
      <label className="field">
        <span>代理令牌（没有就空着）</span>
        <input className="input" type="password" autoComplete="off" value={proxyToken} onChange={(e) => set({ proxyToken: e.target.value.trim() })} onKeyDown={(e) => e.key === 'Enter' && onEnter?.()} />
      </label>
    </div>
  );
}

export function ProviderEditor({ detectedProxy, onDone, onOpenSection }: { detectedProxy: string | null; onDone: () => void; onOpenSection: (s: SettingsSection) => void }) {
  const upsert = useSettings((s) => s.upsertProvider);
  const proxyUrl = useSettings((s) => s.proxyUrl);
  const proxyToken = useSettings((s) => s.proxyToken);
  const setSettings = useSettings((s) => s.set);
  const syncLoggedIn = useSync((s) => !!(s.token && s.username));
  const editing = useSettingsDraft((s) => s.editingProvider)!;
  const patch = useSettingsDraft((s) => s.patchEditingCfg);
  const setMakeDefault = useSettingsDraft((s) => s.setEditingMakeDefault);
  const { cfg, isPreset, makeDefault } = editing;
  const existing = useSettings((s) => s.providers.find((p) => p.id === cfg.id));
  const isNew = !existing;
  const [showKey, setShowKey] = useState(false);
  const [test, setTest] = useState<{ state: 'idle' | 'running' | 'ok' | 'error'; msg?: string }>({ state: 'idle' });
  const [models, setModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelFiltering, setModelFiltering] = useState(false);
  const modelRef = useRef<HTMLDivElement>(null);
  const [proxyWizard, setProxyWizard] = useState<ProxyWizardState | null>(null);

  const [wizardBusy, setWizardBusy] = useState(false);
  const [wizardNote, setWizardNote] = useState('');
  const preset = PROVIDER_PRESETS.find((p) => p.label === cfg.name);
  const llm = isLLM(cfg.kind);
  const needsAppId = cfg.kind === 'baidu' || cfg.kind === 'youdao';
  const isDesktop = !!desktop();

  const draftCfg = () => useSettingsDraft.getState().editingProvider?.cfg;
  /** 改表单，返回改完的那一版 */
  const apply = (p: Partial<ProviderConfig>) => {
    patch(p);
    return draftCfg()!;
  };
  /** 正在测试的那一版表单。等网络的时候表单改了、取消了、换成别的服务了，就对不上了，回来的结果不算数 */
  const testing = useRef<ProviderConfig | null>(null);
  useEffect(() => {
    if (!testing.current || testing.current === cfg) return;
    testing.current = null;
    setTest({ state: 'idle' });
  }, [cfg]);
  useEffect(() => () => void (testing.current = null), []);

  const targetHost = (url?: string) => {
    try {
      return new URL(url || 'https://api.openai.com/v1').hostname;
    } catch {
      return '';
    }
  };

  const classifyProxyErr = (msg: string, retryAction: ProxyWizardState['retryAction'], url?: string): ProxyWizardState | null => {
    if (isDesktop) return null;
    if (isProxyTokenError(msg)) return { reason: 'token', retryAction, detectedUrl: url || proxyUrl || defaultProxyUrl() };
    if (isProxyHostError(msg)) return { reason: 'host', retryAction, detectedUrl: url || proxyUrl || defaultProxyUrl(), host: targetHost(cfg.baseUrl) };
    return null;
  };

  const applyPreset = (label: string) => {
    const pr = PROVIDER_PRESETS.find((p) => p.label === label);
    if (!pr) return;
    patch({
      name: pr.label,
      kind: pr.kind,
      baseUrl: pr.baseUrl,
      model: pr.model,
      useProxy: !isDesktop && !isLocalEndpoint(pr.baseUrl) && (!!detectedProxy || !!proxyToken || !!pr.note),
    });
    setModels([]);
  };

  const saveCfg = (c = cfg) => {
    const cleaned = { ...c, name: c.name.trim() || KIND_LABEL[c.kind] };
    upsert(cleaned);
    if (makeDefault) {
      setSettings({
        translateProviderId: cleaned.id,
        ...(isLLM(cleaned.kind) ? { chatProviderId: cleaned.id } : {}),
      });
    }
    onDone();
  };

  const runTest = async (override?: Partial<ProviderConfig>, saveOnOk = false, proxyOverride?: { proxyUrl?: string; proxyToken?: string }) => {
    let target = override ? apply(override) : cfg;
    const pUrl = proxyOverride?.proxyUrl ?? useSettings.getState().proxyUrl;
    const pTok = proxyOverride?.proxyToken ?? useSettings.getState().proxyToken;
    const retryAction: ProxyWizardState['retryAction'] = saveOnOk ? 'testAndSave' : 'test';
    const stale = () => testing.current !== target;
    /** 测试自己要改的，不算用户动过表单 */
    const change = (p: Partial<ProviderConfig>) => {
      target = apply(p);
      testing.current = target;
    };
    const passed = (msg: string) => {
      testing.current = null;
      setTest({ state: 'ok', msg });
      if (saveOnOk) saveCfg(target);
    };
    const failed = (msg: string, wizard?: ProxyWizardState | null) => {
      testing.current = null;
      setTest({ state: 'error', msg });
      if (wizard) setProxyWizard(wizard);
    };
    const noProxy = { reason: 'missing', retryAction, detectedUrl: pUrl || defaultProxyUrl() } as const;

    testing.current = target;
    setProxyWizard(null);
    setWizardNote('');
    setTest({ state: 'running', msg: '正在测试连接…' });
    try {
      const out = await testProvider(createProvider(target, makeContext(target, pUrl, pTok)));
      if (!stale()) passed(out.slice(0, 160));
    } catch (e) {
      if (stale()) return;
      const msg = describeError(e);
      if (!isDesktop && !target.useProxy && isNetworkOrCorsError(msg)) {
        setTest({ state: 'running', msg: '检测到浏览器跨域拦截，正在自动探测代理并重试…' });
        const found = await detectAvailableProxy(pUrl);
        if (stale()) return;
        if (!found) return failed(msg, noProxy);
        setSettings({ proxyUrl: found });
        change({ useProxy: true });
        try {
          const out2 = await testProvider(createProvider(target, makeContext(target, found, pTok)));
          if (!stale()) passed(`已自动开启代理并连接成功：${out2.slice(0, 140)}`);
        } catch (e2) {
          const msg2 = describeError(e2);
          if (!stale()) failed(msg2, classifyProxyErr(msg2, retryAction, found));
        }
        return;
      }
      if (!isDesktop && target.useProxy) {
        if (isProxyTokenError(msg) && !pTok) {
          try {
            const direct = { ...target, useProxy: false };
            const outDirect = await testProvider(createProvider(direct, makeContext(direct, pUrl, pTok)));
            if (stale()) return;
            change({ useProxy: false });
            return passed(outDirect.slice(0, 160));
          } catch {
            // Direct also failed (likely CORS), fall through to show the token wizard.
            if (stale()) return;
          }
        }
        const wiz = classifyProxyErr(msg, retryAction, pUrl);
        if (wiz) return failed(msg, wiz);
        if (isNetworkOrCorsError(msg) && !(await probeProxy(pUrl))) {
          if (!stale()) failed(`无法连接到代理服务（${pUrl || '未填写'}）`, noProxy);
          return;
        }
        if (stale()) return;
      }
      failed(msg);
    }
  };

  const requestModels = async (target: ProviderConfig, pUrl: string, pTok: string) => {
    const base = (target.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
    const res = await makeContext(target, pUrl, pTok).fetch(`${base}/models`, {
      headers: target.apiKey ? { Authorization: `Bearer ${target.apiKey}` } : {},
    });
    await ensureOk(res);
    const json = (await res.json()) as { data?: { id: string }[]; models?: { name: string }[] };
    return (json.data?.map((m) => m.id) ?? json.models?.map((m) => m.name) ?? []).sort();
  };

  const fetchModels = async (override?: Partial<ProviderConfig>, proxyOverride?: { proxyUrl?: string; proxyToken?: string }) => {
    const target = override ? apply(override) : cfg;
    const pUrl = proxyOverride?.proxyUrl ?? useSettings.getState().proxyUrl;
    const pTok = proxyOverride?.proxyToken ?? useSettings.getState().proxyToken;
    // 只有换了服务、地址或者 Key，取回来的列表才作废；改名字、自己填模型不碍事
    const stale = () => {
      const now = draftCfg();
      return !now || (['id', 'kind', 'baseUrl', 'apiKey'] as const).some((k) => now[k] !== target[k]);
    };
    const got = (ids: string[], msg: string) => {
      if (stale()) return;
      setModels(ids);
      if (!ids.length) {
        setTest({ state: 'error', msg: '没有返回模型列表' });
        return;
      }
      if (!draftCfg()!.model) patch({ model: ids[0] });
      setModelMenuOpen(true);
      setModelFiltering(false);
      setTest({ state: 'ok', msg });
    };
    const failed = (msg: string, wizard?: ProxyWizardState | null) => {
      if (stale()) return;
      setTest({ state: 'error', msg });
      if (wizard) setProxyWizard(wizard);
    };
    const noProxy = { reason: 'missing', retryAction: 'models', detectedUrl: pUrl || defaultProxyUrl() } as const;

    setFetchingModels(true);
    setProxyWizard(null);
    setWizardNote('');
    try {
      const ids = await requestModels(target, pUrl, pTok);
      got(ids, `已获取 ${ids.length} 个模型`);
    } catch (e) {
      if (stale()) return;
      const msg = describeError(e);
      if (!isDesktop && !target.useProxy && isNetworkOrCorsError(msg)) {
        setTest({ state: 'running', msg: '检测到浏览器跨域拦截，正在自动探测代理并重试获取模型…' });
        const found = await detectAvailableProxy(pUrl);
        if (stale()) return;
        if (!found) return failed(`获取模型列表失败：${msg}`, noProxy);
        setSettings({ proxyUrl: found });
        patch({ useProxy: true });
        try {
          const ids = await requestModels({ ...target, useProxy: true }, found, pTok);
          got(ids, `已自动开启代理，获取到 ${ids.length} 个模型`);
        } catch (e2) {
          const msg2 = describeError(e2);
          failed(`获取模型列表失败：${msg2}`, classifyProxyErr(msg2, 'models', found));
        }
        return;
      }
      if (!isDesktop && target.useProxy) {
        if (isProxyTokenError(msg) && !pTok) {
          try {
            const ids = await requestModels({ ...target, useProxy: false }, pUrl, pTok);
            if (stale()) return;
            patch({ useProxy: false });
            return got(ids, `已获取 ${ids.length} 个模型`);
          } catch {
            // Direct also failed (likely CORS), fall through to show the token wizard.
          }
        }
        const wiz = classifyProxyErr(msg, 'models', pUrl);
        if (wiz) return failed(`获取模型列表失败：${msg}`, wiz);
        if (isNetworkOrCorsError(msg) && !(await probeProxy(pUrl))) return failed(`无法连接到代理服务（${pUrl || '未填写'}）`, noProxy);
      }
      failed(`获取模型列表失败：${msg}`);
    } finally {
      setFetchingModels(false);
      // 半路作废的，别让“正在…”一直挂着
      if (stale() && !testing.current) setTest((t) => (t.state === 'running' ? { state: 'idle' } : t));
    }
  };

  const applyWizardAndRetry = async () => {
    if (!proxyWizard) return;
    setWizardBusy(true);
    setWizardNote('');
    try {
      const s = useSettings.getState();
      let candidate = s.proxyUrl.trim().replace(/\/+$/, '');
      if (proxyWizard.reason === 'missing') {
        const alive = candidate ? (await probeProxy(candidate) ? candidate : null) : await detectAvailableProxy();
        if (!alive) {
          setWizardNote(`暂时连不上 ${candidate || defaultProxyUrl()}，请确认代理已启动或填写正确的代理地址。`);
          return;
        }
        candidate = alive;
      } else if (!candidate) {
        candidate = proxyWizard.detectedUrl || defaultProxyUrl();
      }
      if (draftCfg()?.id !== cfg.id) return;
      setSettings({ proxyUrl: candidate });
      const action = proxyWizard.retryAction;
      setProxyWizard(null);
      if (action === 'models') {
        await fetchModels({ useProxy: true }, { proxyUrl: candidate, proxyToken: s.proxyToken });
      } else {
        await runTest({ useProxy: true }, action === 'testAndSave', { proxyUrl: candidate, proxyToken: s.proxyToken });
      }
    } finally {
      setWizardBusy(false);
    }
  };

  const localCmd = proxyWizard?.reason === 'host' && proxyWizard.host
    ? `ALLOWED_HOSTS=${proxyWizard.host} node proxy/server.mjs`
    : 'ALLOWED_HOSTS=* node proxy/server.mjs';

  const copyLocalCmd = () => {
    void navigator.clipboard.writeText(localCmd);
    toast('命令已复制');
  };

  const canSave = !!(cfg.name.trim() || preset) && (!llm || !!cfg.model?.trim());

  const ownUrl = cfg.kind !== 'baidu' && cfg.kind !== 'youdao';
  const urlField = (
    <label className="field">
      <span>接口地址{cfg.kind !== 'openai' && '（空着就用官方的）'}</span>
      <input className="input" value={cfg.baseUrl ?? ''} onChange={(e) => patch({ baseUrl: e.target.value.trim() || undefined })} placeholder={BASE_URLS[cfg.kind] ?? ''} />
    </label>
  );
  const filter = modelFiltering ? (cfg.model ?? '').trim().toLowerCase() : '';
  const shownModels = filter ? models.filter((m) => m.toLowerCase().includes(filter)) : models;
  const openModels = () => {
    if (!models.length) return;
    setModelMenuOpen(true);
    setModelFiltering(false);
  };

  return (
    <section className="form">
      <div className="line">
        <button type="button" className="tool" aria-label="返回" data-tip="返回" onClick={onDone}>
          <Icon name="back" />
        </button>
        <h3 className="clip">{isNew ? `添加 ${cfg.name || '服务'}` : `编辑 ${existing?.name || cfg.name}`}</h3>
      </div>

      {!isPreset && (
        <div className="cols">
          <label className="field">
            <span>名称</span>
            <input className="input" value={cfg.name} onChange={(e) => patch({ name: e.target.value })} placeholder="比如：学校接口" />
          </label>
          <label className="field">
            <span>接口类型</span>
            <select
              className="select"
              value={preset?.label ?? `kind:${cfg.kind}`}
              onChange={(e) => {
                if (e.target.value.startsWith('kind:')) patch({ kind: e.target.value.slice(5) as ProviderKind });
                else applyPreset(e.target.value);
              }}
            >
              <optgroup label="接口类型">
                {Object.entries(KIND_LABEL).map(([k, v]) => (
                  <option key={k} value={`kind:${k}`}>
                    {v}
                  </option>
                ))}
              </optgroup>
              <optgroup label="现成的">
                {PROVIDER_PRESETS.map((p) => (
                  <option key={p.label} value={p.label}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
        </div>
      )}
      {!isPreset && ownUrl && urlField}
      {needsAppId && (
        <label className="field">
          <span>{cfg.kind === 'baidu' ? 'APP ID' : '应用 ID（appKey）'}</span>
          <input className="input" value={cfg.appId ?? ''} onChange={(e) => patch({ appId: e.target.value.trim() })} />
        </label>
      )}
      <label className="field">
        <span>{cfg.kind === 'baidu' ? '密钥' : cfg.kind === 'youdao' ? '应用密钥' : 'API Key'}</span>
        <span className="line">
          <input
            className="input"
            data-autofocus={isNew ? '' : undefined}
            type={showKey ? 'text' : 'password'}
            autoComplete="off"
            value={cfg.apiKey}
            onChange={(e) => patch({ apiKey: e.target.value.trim() })}
            placeholder={cfg.kind === 'openai' ? '本机的 Ollama 可以空着' : ''}
          />
          <button type="button" className="tool" aria-label={showKey ? '藏起来' : '显示'} data-tip={showKey ? '藏起来' : '显示'} onClick={() => setShowKey((v) => !v)}>
            <Icon name={showKey ? 'eyeOff' : 'eye'} />
          </button>
        </span>
      </label>

      {llm && (
        <div className="field">
          <label htmlFor="pb-model">模型</label>
          <div className="line">
            <div ref={modelRef} className="grow">
              <input
                id="pb-model"
                className="input"
                autoComplete="off"
                value={cfg.model ?? ''}
                onFocus={openModels}
                onClick={openModels}
                onChange={(e) => {
                  patch({ model: e.target.value.trim() });
                  if (models.length) {
                    setModelMenuOpen(true);
                    setModelFiltering(true);
                  }
                }}
              />
            </div>
            {cfg.kind === 'openai' && (
              <button type="button" className="btn" disabled={fetchingModels} onClick={() => void fetchModels()}>
                {fetchingModels ? '正在取' : '取模型列表'}
              </button>
            )}
          </div>
          <Popover open={modelMenuOpen && shownModels.length > 0} onClose={() => setModelMenuOpen(false)} anchor={modelRef} sheet={false} role="listbox" label="模型" className="menu models" matchWidth>
            {shownModels.map((m) => (
              <button
                key={m}
                type="button"
                role="option"
                aria-selected={cfg.model === m}
                className="row"
                onMouseDown={(e) => {
                  e.preventDefault();
                  patch({ model: m });
                  setModelMenuOpen(false);
                }}
              >
                <span className="row-t">{m}</span>
              </button>
            ))}
          </Popover>
        </div>
      )}

      <label className="check">
        <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} />
        保存后就用它{llm ? '翻译和问答' : '翻译'}
      </label>

      <details className="fold">
        <summary>
          <Icon name="next" size="sm" />
          <span>更多选项</span>
          {!isDesktop && cfg.useProxy && <small>走代理</small>}
        </summary>
        {isPreset && ownUrl && urlField}
        {llm && (
          <label className="field">
            <span>随机程度（temperature）：{cfg.temperature ?? '默认 0.2'}</span>
            <input type="range" min={0} max={1.5} step={0.1} value={cfg.temperature ?? 0.2} onChange={(e) => patch({ temperature: Number(e.target.value) })} />
          </label>
        )}
        {!isDesktop && (
          <>
            <label className="check switch">
              <input type="checkbox" checked={!!cfg.useProxy} onChange={(e) => patch({ useProxy: e.target.checked })} />
              通过代理请求
              <span className="hint">只有网页直连报 CORS 或 Failed to fetch 时才需要，比如学校接口、DeepL、百度。</span>
            </label>
            {cfg.useProxy && <ProxyFields hint={proxyWizard?.detectedUrl} />}
          </>
        )}
      </details>

      {test.state !== 'idle' && (
        <div className={`note-box ${test.state === 'ok' ? 'ok' : test.state === 'error' ? 'err' : ''}`} role="status">
          {test.state === 'running' ? <span className="spin" /> : <Icon name={test.state === 'ok' ? 'ok' : 'err'} />}
          <div>{test.msg}</div>
        </div>
      )}

      {!isDesktop && proxyWizard && (
        <div className="note-box warn">
          <Icon name="warn" />
          <div className="stack">
            <p>
              {proxyWizard.reason === 'token'
                ? '找到了代理，还差一个令牌。登录云同步会自动填好，也可以在这里直接填。'
                : proxyWizard.reason === 'host'
                  ? `代理 ${proxyWizard.detectedUrl || proxyUrl} 没有放行 ${proxyWizard.host || '这个域名'}。在代理那边把 ALLOWED_HOSTS 设成 * 或者加上它，再试一次。`
                  : '这个接口不让网页直接调用，又没有找到正在运行的代理。填一个代理地址，登录云同步，或者在本机运行下面这一行。'}
            </p>
            <ProxyFields hint={proxyWizard.detectedUrl} onEnter={() => void applyWizardAndRetry()} />
            {wizardNote && <p className="err-text">{wizardNote}</p>}
            {proxyWizard.reason !== 'token' && (
              <div className="line">
                <pre className="code grow">{localCmd}</pre>
                <button type="button" className="tool" aria-label="复制命令" data-tip="复制" onClick={copyLocalCmd}>
                  <Icon name="copy" />
                </button>
              </div>
            )}
            <div className="line wrap">
              <button type="button" className="btn sm primary" disabled={wizardBusy} onClick={() => void applyWizardAndRetry()}>
                {wizardBusy ? '正在试' : '用这个代理再试'}
              </button>
              {!syncLoggedIn && (
                <button type="button" className="btn sm" onClick={() => onOpenSection('sync')}>
                  登录云同步
                </button>
              )}
              <button type="button" className="btn quiet sm" onClick={() => setProxyWizard(null)}>
                先不管
              </button>
            </div>
            <p className="hint">
              <a href="https://github.com/royhang/PaperBridge/releases/latest" target="_blank" rel="noreferrer">
                桌面客户端
              </a>
              自带代理，不用管这些。
            </p>
          </div>
        </div>
      )}

      <div className="line wrap form-end">
        <button type="button" className="btn primary" disabled={!canSave || test.state === 'running'} onClick={() => void runTest(undefined, true)}>
          测试并保存
        </button>
        <button type="button" className="btn" disabled={!canSave} onClick={() => saveCfg()}>
          直接保存
        </button>
        <button type="button" className="btn" disabled={test.state === 'running'} onClick={() => void runTest(undefined, false)}>
          只测试
        </button>
        <button type="button" className="btn quiet" onClick={onDone}>
          取消
        </button>
      </div>
    </section>
  );
}

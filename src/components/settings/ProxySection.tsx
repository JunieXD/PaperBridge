import { useState } from 'react';
import { desktop } from '../../lib/desktop';
import type { SettingsSection } from '../../lib/nav';
import { useSettings } from '../../store/settings';
import { useSync } from '../../store/sync';
import { Icon } from '../../ui/Icon';
import { detectAvailableProxy, probeProxy } from './proxy';

export function ProxySection({ onOpenSection }: { onOpenSection: (s: SettingsSection) => void }) {
  const { proxyUrl, proxyToken, set } = useSettings();
  const loggedIn = useSync((s) => !!(s.token && s.username));
  const [status, setStatus] = useState<{ tone: 'ok' | 'err' | ''; text: string } | null>(null);
  const d = desktop();
  if (d) {
    return (
      <section className="form">
        <h3>跨域代理</h3>
        <p className="hint">客户端自带代理（{d.proxyUrl}），接口和论文下载都会自动走它，不用设置。</p>
      </section>
    );
  }
  const find = async () => {
    setStatus({ tone: '', text: '正在找可用的代理' });
    const found = await detectAvailableProxy(proxyUrl);
    if (found) set({ proxyUrl: found });
    setStatus(found ? { tone: 'ok', text: `找到了：${found}` } : { tone: 'err', text: '没有找到正在运行的代理。检查地址，或者先运行下面的命令。' });
  };
  const check = async () => {
    setStatus({ tone: '', text: '正在检查' });
    setStatus((await probeProxy(proxyUrl)) ? { tone: 'ok', text: '代理可用' } : { tone: 'err', text: `连不上 ${proxyUrl || '（还没填地址）'}` });
  };
  return (
    <section className="form">
      <h3>跨域代理</h3>
      <p className="hint">有些接口不让网页直接调用，比如学校接口、DeepL、百度、有道，要通过代理中转。找到可用的代理以后，新加的服务会自动走它。</p>
      {!loggedIn && (
        <div className="note-box">
          <Icon name="info" />
          <div>
            有自己的同步服务器的话，登录云同步就会自动填好代理。
            <div className="line">
              <button type="button" className="btn sm" onClick={() => onOpenSection('sync')}>
                去登录
              </button>
            </div>
          </div>
        </div>
      )}
      <label className="field">
        <span>代理地址</span>
        <input className="input" value={proxyUrl} onChange={(e) => set({ proxyUrl: e.target.value.trim() })} placeholder="http://127.0.0.1:8787" />
      </label>
      <label className="field">
        <span>代理令牌（可选，对应 PROXY_TOKEN）</span>
        <input className="input" type="password" autoComplete="off" value={proxyToken} onChange={(e) => set({ proxyToken: e.target.value })} />
      </label>
      <div className="line wrap">
        <button type="button" className="btn primary" onClick={() => void find()}>
          自动查找
        </button>
        <button type="button" className="btn" onClick={() => void check()}>
          检查这个地址
        </button>
      </div>
      {status && (
        <div className={`note-box ${status.tone}`}>
          {status.tone ? <Icon name={status.tone} /> : <span className="spin" />}
          <div>{status.text}</div>
        </div>
      )}
      <div className="field">
        <span>没有代理时，在本机运行这一行，不用装别的东西</span>
        <pre className="code">ALLOWED_HOSTS=* node proxy/server.mjs</pre>
        <span className="hint">也可以把 proxy/worker.js 部署到 Cloudflare Workers。</span>
      </div>
    </section>
  );
}

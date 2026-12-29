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
        <p className="hint">桌面客户端已内置跨域代理（{d.proxyUrl}），API 请求与文献下载自动经由代理，无需额外配置。</p>
      </section>
    );
  }
  const find = async () => {
    setStatus({ tone: '', text: '正在检测可用代理…' });
    const found = await detectAvailableProxy(proxyUrl);
    if (found) set({ proxyUrl: found });
    setStatus(found ? { tone: 'ok', text: `已检测到可用代理：${found}` } : { tone: 'err', text: '未检测到运行中的代理服务，请核对地址或按下方命令启动。' });
  };
  const check = async () => {
    setStatus({ tone: '', text: '正在检查' });
    setStatus((await probeProxy(proxyUrl)) ? { tone: 'ok', text: '代理可用' } : { tone: 'err', text: `无法连接 ${proxyUrl || '（未填写地址）'}` });
  };
  return (
    <section className="form">
      <h3>跨域代理</h3>
      <p className="hint">部分接口不支持浏览器直接跨域调用（如学校接口、DeepL、百度、有道等），需通过代理转发。检测到可用代理后，新增服务将自动启用。</p>
      {!loggedIn && (
        <div className="note-box">
          <Icon name="info" />
          <div>
            若已部署同步服务器，登录云同步后将自动配置代理。
            <div className="line">
              <button type="button" className="btn sm" onClick={() => onOpenSection('sync')}>
                前往登录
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
          自动检测
        </button>
        <button type="button" className="btn" onClick={() => void check()}>
          测试连接
        </button>
      </div>
      {status && (
        <div className={`note-box ${status.tone}`}>
          {status.tone ? <Icon name={status.tone} /> : <span className="spin" />}
          <div>{status.text}</div>
        </div>
      )}
      <div className="field">
        <span>本地一键启动代理（无需额外安装依赖）：</span>
        <pre className="code">ALLOWED_HOSTS=* node proxy/server.mjs</pre>
        <span className="hint">也可以把 proxy/worker.js 部署到 Cloudflare Workers。</span>
      </div>
    </section>
  );
}

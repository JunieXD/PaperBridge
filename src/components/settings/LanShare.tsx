import { useEffect, useState } from 'react';
import { desktop, type LanShareStatus } from '../../lib/desktop';
import { toast } from '../../ui/feedback';
import { Icon } from '../../ui/Icon';

function copy(text: string) {
  void navigator.clipboard.writeText(text).then(() => toast('已复制'));
}

/** 局域网共享：电脑当服务器，同一个 Wi-Fi 下的平板和手机直接打开。只有桌面客户端有。 */
export function LanShare({ serverUrl, user, onUseThis }: { serverUrl: string; user: string; onUseThis: (url: string, inviteCode?: string) => void }) {
  const api = desktop()?.lanShare;
  const [status, setStatus] = useState<LanShareStatus | null>(null);
  const [port, setPort] = useState('8787');
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<LanShareStatus>) => {
    setBusy(true);
    try {
      const st = await fn();
      setStatus(st);
      setPort(String(st.port));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!api) return;
    let alive = true;
    void api.getStatus().then((st) => {
      if (!alive) return;
      setStatus(st);
      setPort(String(st.port));
    });
    return () => {
      alive = false;
    };
  }, [api]);
  if (!api) return null;

  const wanted = Number(port) || status?.port || 8787;
  const here = status?.running && serverUrl.trim().replace(/\/+$/, '') === status.localUrl;
  return (
    <section className="form">
      <h3>局域网共享</h3>
      <label className="check switch">
        <input type="checkbox" checked={!!status?.enabled} disabled={busy || !status} onChange={(e) => void run(() => api.configure({ enabled: e.target.checked, port: wanted }))} />
        允许同一局域网内的平板与手机访问
        <span className="hint">本机直接提供阅读、云同步与跨域代理服务，无需额外部署服务器。</span>
      </label>
      <div className="line wrap">
        <label className="line">
          <span className="dim">端口</span>
          <input className="input port" type="number" min={1024} max={65535} value={port} onChange={(e) => setPort(e.target.value)} />
        </label>
        {status && String(status.port) !== port.trim() && (
          <button type="button" className="btn sm" disabled={busy} onClick={() => void run(() => api.configure({ enabled: status.enabled, port: wanted }))}>
            应用端口
          </button>
        )}
        <button type="button" className="btn quiet sm" disabled={busy} onClick={() => void run(() => api.getStatus())}>
          刷新地址
        </button>
      </div>
      {status?.error && (
        <div className="note-box err">
          <Icon name="err" />
          <div>{status.error}</div>
        </div>
      )}
      {status?.running && (
        <>
          <div className="cards">
            {status.urls.map((u, i) => (
              <div key={u.url} className="provider">
                <div className="grow">
                  <b className="mono">{u.url}</b>
                  <p className="hint">
                    {u.name}
                    {i === 0 && '（推荐）'}
                  </p>
                </div>
                <button type="button" className="tool" aria-label="复制地址" data-tip="复制" onClick={() => copy(u.url)}>
                  <Icon name="copy" />
                </button>
              </div>
            ))}
            {status.inviteCode && (
              <div className="provider">
                <div className="grow">
                  <b className="mono">{status.inviteCode}</b>
                  <p className="hint">邀请码（新设备注册时填写）</p>
                </div>
                <button type="button" className="btn quiet sm" disabled={busy} onClick={() => void run(() => api.configure({ resetInviteCode: true }))}>
                  重置
                </button>
                <button type="button" className="tool" aria-label="复制邀请码" data-tip="复制" onClick={() => copy(status.inviteCode!)}>
                  <Icon name="copy" />
                </button>
              </div>
            )}
          </div>
          {!status.urls.length && <p className="hint">未检测到局域网地址，请确认网络已连接后点击「刷新地址」。</p>}
          {!user ? (
            <div className="line">
              <button type="button" className="btn primary" onClick={() => onUseThis(status.localUrl, status.inviteCode)}>
                本机接入此局域网服务
              </button>
            </div>
          ) : here ? (
            <p className="hint">本机已接入。平板浏览器打开上方地址并使用 @{user} 登录即可同步。</p>
          ) : (
            <p className="hint">本机当前连接至 {serverUrl}。如需切换为局域网同步，请先退出下方账号。</p>
          )}
          <p className="hint">局域网共享为明文传输，建议仅在受信任的私有 Wi-Fi 下开启。首次启用时若弹出 Windows 防火墙提示，请勾选「专用网络」并允许访问。</p>
        </>
      )}
    </section>
  );
}

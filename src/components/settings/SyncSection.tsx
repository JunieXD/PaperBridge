import { useEffect, useState } from 'react';
import { db } from '../../db/db';
import { desktop } from '../../lib/desktop';
import type { SettingsSection } from '../../lib/nav';
import { usePwaInstall } from '../../lib/pwa';
import { hasWebCryptoSubtle } from '../../lib/sha256';
import { download } from '../../services/export';
import {
  UnsyncedLogoutError,
  accountKey,
  checkSyncServer,
  getPendingSyncSummary,
  loginAccount,
  logoutAccount,
  registerAccount,
  retryPendingUploads,
  syncNow,
  triggerPdfPrefetch,
  type PendingSyncSummary,
} from '../../services/sync';
import { useSettings } from '../../store/settings';
import { useSync, type PdfPrefetchMode } from '../../store/sync';
import { confirmAction, toast } from '../../ui/feedback';
import { Icon } from '../../ui/Icon';
import { Seg } from '../../ui/Seg';
import { DEFAULT_MERGE, useSettingsDraft } from './draft';
import { LanShare } from './LanShare';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function SyncSection({ onOpenSection }: { onOpenSection: (s: SettingsSection) => void }) {
  const loggedIn = useSync((s) => !!(s.token && s.username));
  return loggedIn ? <Account onOpenSection={onOpenSection} /> : <Login />;
}

function Login() {
  const sync = useSync();
  const draft = useSettingsDraft((s) => s.syncDraft);
  const setDraft = useSettingsDraft((s) => s.setSyncDraft);
  const clearDraft = useSettingsDraft((s) => s.clearSyncDraft);
  const server = draft?.serverInput ?? sync.serverUrl;
  const mode = draft?.mode ?? 'login';
  const username = draft?.username ?? '';
  const password = draft?.password ?? '';
  const inviteCode = draft?.inviteCode ?? '';
  const merge = draft?.merge ?? DEFAULT_MERGE;
  const [inviteRequired, setInviteRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [localCount, setLocalCount] = useState(0);

  useEffect(() => {
    void db.docs.count().then(setLocalCount).catch(() => {});
  }, []);

  const check = async (url = server) => {
    if (!url.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const info = await checkSyncServer(url.trim());
      setInviteRequired(info.inviteRequired);
      sync.set({ serverUrl: url.trim().replace(/\/+$/, '') });
      setMsg({ tone: 'ok', text: `连上了。${info.allowRegister ? (info.inviteRequired ? '注册要邀请码。' : '可以直接注册。') : '这台服务器不开放注册，只能用已有的账号登录。'}` });
    } catch (e) {
      setMsg({ tone: 'err', text: `没连上：${errorText(e)}` });
    } finally {
      setBusy(false);
    }
  };
  const submit = async () => {
    if (busy || !server.trim() || !username.trim() || password.length < 6) return;
    const local = await db.docs.count();
    const clears = !merge[mode] && local > 0 && (mode === 'register' || accountKey(server, username) !== sync.lastAccountKey);
    const after = mode === 'register' ? '注册以后本机的文库会清空，从头开始' : '登录以后本机的文库会换成这个账号云端的';
    if (clears && !(await confirmAction({ title: `清空这台设备上的 ${local} 篇论文？`, body: `没有勾“带进这个账号”，${after}。只在本机的论文和笔记找不回来。`, confirm: mode === 'register' ? '清空并注册' : '清空并登录', danger: true }))) return;
    setBusy(true);
    setMsg(null);
    try {
      if (mode === 'register') await registerAccount(server, username, password, inviteCode, { mergeLocal: merge.register });
      else await loginAccount(server, username, password, { mergeLocal: merge.login });
      clearDraft();
      const { lastError } = useSync.getState();
      if (lastError) toast(`登录了，不过没同步成：${lastError}`, 'warn');
      else toast('已登录，云端的论文同步过来了');
    } catch (e) {
      setMsg({ tone: 'err', text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <LanShare
        serverUrl={server}
        user=""
        onUseThis={(url, code) => {
          setDraft({ serverInput: url, ...(code ? { inviteCode: code } : {}) });
          void check(url);
        }}
      />
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h3>登录</h3>
        <p className="hint">现在没有登录，论文和笔记只存在这台设备上。登录以后，几台设备上的论文、笔记、手写和阅读进度都是同一份。</p>
        <label className="field">
          <span>服务器地址</span>
          <span className="line">
            <input className="input" value={server} onChange={(e) => setDraft({ serverInput: e.target.value })} placeholder="https://your-server:9999" />
            <button type="button" className="btn" disabled={busy || !server.trim()} onClick={() => void check()}>
              检查
            </button>
          </span>
        </label>
        <Seg
          label="登录还是注册"
          value={mode}
          onChange={(m) => setDraft({ mode: m })}
          options={[
            { value: 'login', label: '已有账号' },
            { value: 'register', label: '注册新账号' },
          ]}
        />
        <div className="cols">
          <label className="field">
            <span>用户名，3 到 32 位字母或数字</span>
            <input className="input" autoComplete="username" value={username} onChange={(e) => setDraft({ username: e.target.value })} />
          </label>
          <label className="field">
            <span>密码，至少 6 位，也用来加密 Key</span>
            <input className="input" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setDraft({ password: e.target.value })} />
          </label>
        </div>
        {mode === 'register' && (
          <label className="field">
            <span>邀请码{!inviteRequired && '（服务器要求时才填）'}</span>
            <input className="input" value={inviteCode} onChange={(e) => setDraft({ inviteCode: e.target.value })} />
          </label>
        )}
        {localCount > 0 && (
          <label className="check">
            <input type="checkbox" checked={merge[mode]} onChange={(e) => setDraft({ merge: { ...merge, [mode]: e.target.checked } })} />
            把这台设备上的 {localCount} 篇论文带进这个账号
            <span className="hint">{mode === 'register' ? '不勾的话，会清空本机的文库，新账号从头开始。' : '不勾的话，会清空本机的文库，只留这个账号云端的论文。'}</span>
          </label>
        )}
        {msg && (
          <div className={`note-box ${msg.tone}`} role="status">
            <Icon name={msg.tone} />
            <div>{msg.text}</div>
          </div>
        )}
        <div className="line">
          <button type="submit" className="btn primary" disabled={busy || !server.trim() || !username.trim() || password.length < 6}>
            {busy ? '请稍等' : mode === 'register' ? '注册' : '登录'}
          </button>
        </div>
      </form>
    </>
  );
}

function Account({ onOpenSection }: { onOpenSection: (s: SettingsSection) => void }) {
  const sync = useSync();
  const hasProviderDraft = useSettingsDraft((s) => !!s.editingProvider);
  const proxyToken = useSettings((s) => s.proxyToken);
  const canInstall = usePwaInstall((s) => s.canInstall);
  const promptInstall = usePwaInstall((s) => s.promptInstall);
  const [busy, setBusy] = useState(false);
  const [guard, setGuard] = useState<PendingSyncSummary | null>(null);
  const uploads = Object.values(sync.pendingUploads ?? {});
  const syncing = sync.status === 'syncing';

  const during = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const leave = () =>
    during(async () => {
      const pending = await getPendingSyncSummary();
      if (pending.hasUnsynced) {
        setGuard(pending);
        return;
      }
      if (await confirmAction({ title: `退出 @${sync.username}？`, body: '云端已经是全的。退出后会清空这台设备上的论文，重新登录就能拿回来。', confirm: '退出' })) await logoutAccount();
    });
  const syncThenLeave = () =>
    during(async () => {
      try {
        await logoutAccount({ flushTimeoutMs: 30_000 });
        setGuard(null);
      } catch (e) {
        if (e instanceof UnsyncedLogoutError) setGuard(e.summary);
        else toast(errorText(e), 'err');
      }
    });
  const backup = () =>
    during(async () => {
      const { exportLibrary } = await import('../../library/backup');
      download(`paperbridge-backup-${new Date().toLocaleDateString('sv-SE')}.zip`, await exportLibrary(), 'application/zip');
    });
  const dropAndLeave = async () => {
    if (!(await confirmAction({ title: '不要这些没传上去的内容了？', body: '没同步的修改和 PDF 会丢，找不回来。', confirm: '丢掉并退出', danger: true }))) return;
    await during(async () => {
      await logoutAccount({ force: true });
      setGuard(null);
    });
  };

  return (
    <>
      <LanShare serverUrl={sync.serverUrl} user={sync.username} onUseThis={() => {}} />
      <section className="form">
        <div className="line">
          <div className="grow">
            <h3>@{sync.username}</h3>
            <p className="hint clip">{sync.serverUrl}</p>
          </div>
          <button type="button" className="btn primary" disabled={syncing} onClick={() => void syncNow()}>
            {syncing ? '正在同步' : '立即同步'}
          </button>
        </div>
        <p className="hint">
          {syncing
            ? sync.progress || '正在同步'
            : sync.lastSyncAt
              ? `${new Date(sync.lastSyncAt).toLocaleString()} 同步过，${uploads.length ? `还有 ${uploads.length} 个 PDF 没传完` : '全部都在云端了'}`
              : '还没同步过'}
        </p>
        {sync.lastError && (
          <div className="note-box err">
            <Icon name="err" />
            <div>{sync.lastError}</div>
          </div>
        )}
        {hasProviderDraft && (
          <div className="line">
            <button type="button" className="btn" onClick={() => onOpenSection('providers')}>
              回去接着配 API
            </button>
          </div>
        )}
      </section>

      {uploads.length > 0 && (
        <section className="form">
          <div className="line">
            <h3 className="grow">等着上传的 PDF</h3>
            <button type="button" className="btn sm" disabled={busy} onClick={() => void during(() => retryPendingUploads().then(() => undefined))}>
              现在重试
            </button>
          </div>
          <div className="cards">
            {uploads.map((u) => (
              <div key={u.hash} className="provider">
                <div className="grow">
                  <p className="clip" title={u.title}>
                    {u.title}
                  </p>
                  {u.status === 'failed' && u.lastError && <small className="err-text">{u.lastError}</small>}
                </div>
                <small className="hint num">{(u.size / 1048576).toFixed(1)} MB</small>
                <span className={`badge${u.status === 'failed' ? ' err' : ''}`}>
                  {u.status === 'uploading' ? '正在传' : u.status === 'failed' ? '失败' : '排队中'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="form">
        <h3>同步什么</h3>
        <label className="check switch">
          <input type="checkbox" checked={sync.autoSync} onChange={(e) => sync.set({ autoSync: e.target.checked })} />
          自动同步
          <span className="hint">打开时、切回窗口时、改了东西以后，自己同步一次。</span>
        </label>
        <label className="check switch">
          <input type="checkbox" checked={sync.syncSettings} onChange={(e) => sync.set({ syncSettings: e.target.checked })} />
          连 API 配置和偏好一起
          <span className="hint">
            {hasWebCryptoSubtle() ? '先用账号密码在本机加密，服务器看不到内容。外观不同步，每台设备可以用不同的风格。' : '现在是没有加密的局域网连接，浏览器不让用加密，所以 Key 要在每台设备上单独填；论文和笔记照常同步。'}
          </span>
        </label>
        <div className="field">
          <label htmlFor="pb-prefetch">PDF 什么时候下载到这台设备</label>
          <div className="line wrap">
            <select
              id="pb-prefetch"
              className="select grow"
              value={sync.pdfPrefetchMode ?? 'ondemand'}
              onChange={(e) => {
                const pdfPrefetchMode = e.target.value as PdfPrefetchMode;
                sync.set({ pdfPrefetchMode });
                if (pdfPrefetchMode !== 'ondemand') triggerPdfPrefetch({ skipDelay: true });
              }}
            >
              <option value="ondemand">打开哪篇下哪篇，最省空间</option>
              <option value="recent">提前下好最近的 5 篇</option>
              <option value="all">全部提前下好</option>
            </select>
            <button type="button" className="btn" onClick={() => triggerPdfPrefetch({ forceAll: true, skipDelay: true })}>
              现在全部下载
            </button>
          </div>
          {sync.blobProgress && <span className="hint">{sync.blobProgress}</span>}
        </div>
        {!desktop() && proxyToken && <p className="hint">这台服务器的代理地址和令牌也填好了，配 API 时不用管代理。</p>}
      </section>

      <section className="form">
        <div className="line">
          <h3 className="grow">在平板和手机上用</h3>
          {canInstall && (
            <button type="button" className="btn sm primary" onClick={() => void promptInstall()}>
              装成应用
            </button>
          )}
        </div>
        <p className="hint">
          安卓：用 Chrome 或 Edge 打开 {sync.serverUrl || '你的 PaperBridge 网址'}，在菜单里选“安装应用”或“添加到主屏幕”。
          <br />
          iPad：用 Safari 打开，点“分享”，再点“添加到主屏幕”。
          <br />
          登录同一个账号，论文、手写和进度就都过来了。
        </p>
      </section>

      <section className="form">
        {guard ? (
          <div className="note-box warn">
            <Icon name="warn" />
            <div className="stack">
              <p>
                还有内容没传到云端，现在退出会丢：
                {[guard.dirtyMetaCount && `${guard.dirtyMetaCount} 条修改`, guard.pendingUploads.length && `${guard.pendingUploads.length} 个 PDF（${guard.pendingUploads.slice(0, 3).map((u) => u.title).join('、')}${guard.pendingUploads.length > 3 ? ' 等' : ''}）`]
                  .filter(Boolean)
                  .join('，')}
                。
              </p>
              <div className="line wrap">
                <button type="button" className="btn sm primary" disabled={busy} onClick={() => void syncThenLeave()}>
                  同步完再退出
                </button>
                <button type="button" className="btn sm" disabled={busy} onClick={() => void backup()}>
                  先备份到本机
                </button>
                <button type="button" className="btn sm danger" disabled={busy} onClick={() => void dropAndLeave()}>
                  丢掉并退出
                </button>
                <button type="button" className="btn quiet sm" disabled={busy} onClick={() => setGuard(null)}>
                  不退了
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="line">
            <button type="button" className="btn danger" disabled={busy} onClick={() => void leave()}>
              {busy ? '请稍等' : '退出登录'}
            </button>
          </div>
        )}
      </section>
    </>
  );
}

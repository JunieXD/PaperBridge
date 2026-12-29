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
      setMsg({ tone: 'ok', text: `连接成功。${info.allowRegister ? (info.inviteRequired ? '注册需要邀请码。' : '开放注册。') : '该服务器未开放注册，仅支持已有账号登录。'}` });
    } catch (e) {
      setMsg({ tone: 'err', text: `连接失败：${errorText(e)}` });
    } finally {
      setBusy(false);
    }
  };
  const submit = async () => {
    if (busy || !server.trim() || !username.trim() || password.length < 6) return;
    const local = await db.docs.count();
    const clears = !merge[mode] && local > 0 && (mode === 'register' || accountKey(server, username) !== sync.lastAccountKey);
    const after = mode === 'register' ? '注册后将清空本机文库，从空库开始' : '登录后将替换为该账号的云端文库';
    if (clears && !(await confirmAction({ title: `清空本机的 ${local} 篇文献？`, body: `未勾选「合并本机文献至该账号」，${after}。仅存于本机的文献与笔记将无法恢复。`, confirm: mode === 'register' ? '清空并注册' : '清空并登录', danger: true }))) return;
    setBusy(true);
    setMsg(null);
    try {
      if (mode === 'register') await registerAccount(server, username, password, inviteCode, { mergeLocal: merge.register });
      else await loginAccount(server, username, password, { mergeLocal: merge.login });
      clearDraft();
      const { lastError } = useSync.getState();
      if (lastError) toast(`已登录，但同步失败：${lastError}`, 'warn');
      else toast('已登录，云端文献同步完成');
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
        <p className="hint">当前未登录，文献与笔记仅保存在本机。登录后可在多设备间自动同步文献、笔记、手写批注与阅读进度。</p>
        <label className="field">
          <span>服务器地址</span>
          <span className="line">
            <input className="input" value={server} onChange={(e) => setDraft({ serverInput: e.target.value })} placeholder="https://your-server.com" />
            <button type="button" className="btn" disabled={busy || !server.trim()} onClick={() => void check()}>
              检查
            </button>
          </span>
        </label>
        <Seg
          label="账号模式"
          value={mode}
          onChange={(m) => setDraft({ mode: m })}
          options={[
            { value: 'login', label: '已有账号' },
            { value: 'register', label: '注册新账号' },
          ]}
        />
        <div className="cols">
          <label className="field">
            <span>用户名（3–32 位字母或数字）</span>
            <input className="input" autoComplete="username" value={username} onChange={(e) => setDraft({ username: e.target.value })} />
          </label>
          <label className="field">
            <span>密码（至少 6 位，同时用于加密 API Key）</span>
            <input className="input" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setDraft({ password: e.target.value })} />
          </label>
        </div>
        {mode === 'register' && (
          <label className="field">
            <span>邀请码{!inviteRequired && '（仅服务器要求时填写）'}</span>
            <input className="input" value={inviteCode} onChange={(e) => setDraft({ inviteCode: e.target.value })} />
          </label>
        )}
        {localCount > 0 && (
          <label className="check">
            <input type="checkbox" checked={merge[mode]} onChange={(e) => setDraft({ merge: { ...merge, [mode]: e.target.checked } })} />
            将本机的 {localCount} 篇文献合并至该账号
            <span className="hint">{mode === 'register' ? '若不勾选，将清空本机文库并以空库开始。' : '若不勾选，将清空本机文库，仅保留该账号的云端文献。'}</span>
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
            {busy ? '处理中…' : mode === 'register' ? '注册' : '登录'}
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
      if (await confirmAction({ title: `退出 @${sync.username}？`, body: '云端数据已完整同步。退出将清空本机文献，重新登录后可恢复。', confirm: '退出' })) await logoutAccount();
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
    if (!(await confirmAction({ title: '放弃未同步内容并退出？', body: '未同步的修改与 PDF 附件将会丢失且无法恢复。', confirm: '放弃并退出', danger: true }))) return;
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
              ? `最近同步：${new Date(sync.lastSyncAt).toLocaleString()} · ${uploads.length ? `仍有 ${uploads.length} 个 PDF 待上传` : '已全部同步至云端'}`
              : '尚未同步'}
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
              返回继续配置 API
            </button>
          </div>
        )}
      </section>

      {uploads.length > 0 && (
        <section className="form">
          <div className="line">
            <h3 className="grow">待上传的 PDF</h3>
            <button type="button" className="btn sm" disabled={busy} onClick={() => void during(() => retryPendingUploads().then(() => undefined))}>
              立即重试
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
                  {u.status === 'uploading' ? '上传中' : u.status === 'failed' ? '失败' : '排队中'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="form">
        <h3>同步选项</h3>
        <label className="check switch">
          <input type="checkbox" checked={sync.autoSync} onChange={(e) => sync.set({ autoSync: e.target.checked })} />
          自动同步
          <span className="hint">启动应用、切回窗口或产生变更时自动触发同步。</span>
        </label>
        <label className="check switch">
          <input type="checkbox" checked={sync.syncSettings} onChange={(e) => sync.set({ syncSettings: e.target.checked })} />
          同步 API 配置与偏好设置
          <span className="hint">
            {hasWebCryptoSubtle() ? '先使用账号密码在本地加密后上传，服务端无法读取明文。外观主题仅保存在本机，不随云同步。' : '当前为未加密的局域网 HTTP 连接，浏览器不支持 Web Crypto 加密，API Key 需在各设备单独填写；文献与笔记正常同步。'}
          </span>
        </label>
        <div className="field">
          <label htmlFor="pb-prefetch">PDF 离线下载策略</label>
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
              <option value="ondemand">按需下载（打开时下载，最省空间）</option>
              <option value="recent">预下载最近 5 篇</option>
              <option value="all">预下载全部 PDF</option>
            </select>
            <button type="button" className="btn" onClick={() => triggerPdfPrefetch({ forceAll: true, skipDelay: true })}>
              立即下载全部
            </button>
          </div>
          {sync.blobProgress && <span className="hint">{sync.blobProgress}</span>}
        </div>
        {!desktop() && proxyToken && <p className="hint">已自动配置该服务器的跨域代理地址与令牌，配置 API 时无需另设代理。</p>}
      </section>

      <section className="form">
        <div className="line">
          <h3 className="grow">移动端与平板使用</h3>
          {canInstall && (
            <button type="button" className="btn sm primary" onClick={() => void promptInstall()}>
              安装应用
            </button>
          )}
        </div>
        <p className="hint">
          Android：使用 Chrome 或 Edge 打开 {sync.serverUrl || '你的 PaperBridge 地址'}，在菜单中选择「安装应用」或「添加到主屏幕」。
          <br />
          iPad：使用 Safari 打开，点击「分享」→「添加到主屏幕」。
          <br />
          登录同一账号即可同步文献、手写批注与阅读进度。
        </p>
      </section>

      <section className="form">
        {guard ? (
          <div className="note-box warn">
            <Icon name="warn" />
            <div className="stack">
              <p>
                存在未同步至云端的内容，直接退出将会丢失：
                {[guard.dirtyMetaCount && `${guard.dirtyMetaCount} 条修改`, guard.pendingUploads.length && `${guard.pendingUploads.length} 个 PDF（${guard.pendingUploads.slice(0, 3).map((u) => u.title).join('、')}${guard.pendingUploads.length > 3 ? ' 等' : ''}）`]
                  .filter(Boolean)
                  .join('，')}
                。
              </p>
              <div className="line wrap">
                <button type="button" className="btn sm primary" disabled={busy} onClick={() => void syncThenLeave()}>
                  同步后退出
                </button>
                <button type="button" className="btn sm" disabled={busy} onClick={() => void backup()}>
                  先导出本地备份
                </button>
                <button type="button" className="btn sm danger" disabled={busy} onClick={() => void dropAndLeave()}>
                  放弃并退出
                </button>
                <button type="button" className="btn quiet sm" disabled={busy} onClick={() => setGuard(null)}>
                  取消
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="line">
            <button type="button" className="btn danger" disabled={busy} onClick={() => void leave()}>
              {busy ? '处理中…' : '退出登录'}
            </button>
          </div>
        )}
      </section>
    </>
  );
}

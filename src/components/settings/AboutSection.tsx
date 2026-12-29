import { useEffect, useState } from 'react';
import { desktop } from '../../lib/desktop';
import { usePwaInstall } from '../../lib/pwa';
import { APP_VERSION, checkForUpdates, type UpdateInfo } from '../../services/update';
import { Icon } from '../../ui/Icon';

export function AboutSection() {
  const d = desktop();
  const { installed, webUpdateReady, checkWebUpdate, applyWebUpdate } = usePwaInstall();
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  /** 打开的这个网页，和服务器上的是不是同一版。GitHub 上有没有新版是另一回事，那边连不上时这里照样有结果 */
  const [pageLatest, setPageLatest] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (d) void checkForUpdates().then((r) => r && setUpdate(r)).catch(() => {});
  }, [d]);

  const check = async () => {
    setChecking(true);
    setError('');
    try {
      if (!d) setPageLatest((await checkWebUpdate()) === 'latest');
      setUpdate(await checkForUpdates({ force: true }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };

  return (
    <section className="form">
      <h3>版本</h3>
      <p>
        PaperBridge {d ? `客户端 ${d.version}（${d.platform}）` : `网页版 ${APP_VERSION}${installed ? '，已装到主屏幕' : ''}`}
      </p>
      <div className="line wrap">
        <button type="button" className="btn" disabled={checking} onClick={() => void check()}>
          {checking ? '正在检查' : '检查更新'}
        </button>
        {!d && (
          <button type="button" className={`btn${webUpdateReady ? ' primary' : ''}`} onClick={() => void applyWebUpdate()}>
            {webUpdateReady ? '刷新到新版' : '重新加载'}
          </button>
        )}
      </div>
      {webUpdateReady && (
        <div className="note-box ok">
          <Icon name="ok" />
          <div>网站上已经是新版了，刷新一下就能用。</div>
        </div>
      )}
      {pageLatest && !webUpdateReady && (
        <div className="note-box">
          <Icon name="check" />
          <div>这个网页就是服务器上最新的。</div>
        </div>
      )}
      {update && (
        <div className={`note-box${update.hasUpdate ? ' ok' : ''}`}>
          <Icon name={update.hasUpdate ? 'download' : 'check'} />
          <div>
            {update.hasUpdate ? (
              <>
                有新版 {update.latest}，
                <a href={update.url} target="_blank" rel="noreferrer">
                  去下载
                </a>
              </>
            ) : (
              `已经是最新版（${update.latest}）`
            )}
          </div>
        </div>
      )}
      {error && (
        <div className="note-box err">
          <Icon name="err" />
          <div>GitHub 上的新版没查成：{error}</div>
        </div>
      )}
    </section>
  );
}

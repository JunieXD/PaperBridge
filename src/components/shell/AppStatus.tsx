import { useEffect, useState } from 'react';
import { desktop } from '../../lib/desktop';
import { openSettings } from '../../lib/nav';
import { usePwaInstall } from '../../lib/pwa';
import { checkForUpdates, type UpdateInfo } from '../../services/update';
import { usePdfExport } from '../../store/pdfExport';
import { Icon } from '../../ui/Icon';
import { useSyncState, type Tone } from './useSyncState';

function Pill({ tone, icon, label, tip, onClick, onContextMenu }: { tone: Tone; icon: 'cloud' | 'download' | 'refresh'; label: string; tip: string; onClick: () => void; onContextMenu?: () => void }) {
  return (
    <button
      type="button"
      className="tool status"
      data-tone={tone}
      aria-label={label || tip}
      data-tip={tip}
      onClick={onClick}
      onContextMenu={(e) => {
        if (!onContextMenu) return;
        e.preventDefault();
        onContextMenu();
      }}
    >
      {tone === 'busy' ? <span className="spin" /> : <Icon name={icon} />}
      {label && <span className="status-t">{label}</span>}
    </button>
  );
}

function ExportStatus() {
  const jobs = usePdfExport((s) => s.jobs);
  const { openDialog, hideBanner } = usePdfExport.getState();
  const shown = Object.values(jobs).filter((j) => j.bannerVisible);
  const running = shown.filter((j) => j.status === 'running').sort((a, b) => b.startedAt - a.startedAt);
  const ended = (status: 'error' | 'done') => shown.filter((j) => j.status === status).sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))[0];
  const job = running[0] ?? ended('error') ?? ended('done');
  if (!job) return null;
  const open = () => openDialog(job.docId);
  if (job.status === 'running') {
    return <Pill tone="busy" icon="download" label={running.length > 1 ? `导出 ${running.length} 篇` : `导出 ${Math.round(job.frac * 100)}%`} tip={`正在导出「${job.title}」：${job.msg}`} onClick={open} />;
  }
  const hide = () => hideBanner(job.docId);
  return job.status === 'error' ? (
    <Pill tone="err" icon="download" label="导出失败" tip={`「${job.title}」导出失败：${job.error}\n右键不再显示`} onClick={open} onContextMenu={hide} />
  ) : (
    <Pill tone="on" icon="download" label={job.autoDownload ? '已下载' : 'PDF 好了'} tip={`「${job.fileName}」${job.autoDownload ? '已经下载' : '已经生成，点开预览或下载'}\n右键不再显示`} onClick={open} onContextMenu={hide} />
  );
}

/** 顶栏上的状态：新版本、导出进度、云同步。`quiet` 时云同步没事就不占地方。 */
export function AppStatus({ quiet = false }: { quiet?: boolean }) {
  const state = useSyncState();
  const webUpdate = usePwaInstall((s) => s.webUpdateReady);
  const applyWebUpdate = usePwaInstall((s) => s.applyWebUpdate);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  useEffect(() => {
    if (desktop()) void checkForUpdates().then((info) => info?.hasUpdate && setUpdate(info)).catch(() => {});
  }, []);
  return (
    <>
      {webUpdate && <Pill tone="on" icon="refresh" label="有新版" tip="点一下刷新，换到最新版" onClick={() => void applyWebUpdate()} />}
      {update && (
        <a className="tool status" data-tone="on" href={update.url} target="_blank" rel="noreferrer" data-tip="打开下载页面">
          <Icon name="download" />
          <span className="status-t">新版 {update.latest}</span>
        </a>
      )}
      <ExportStatus />
      {(!quiet || state.label) && <Pill tone={state.tone} icon="cloud" label={state.label} tip={state.tip} onClick={state.run} onContextMenu={() => openSettings('sync')} />}
    </>
  );
}

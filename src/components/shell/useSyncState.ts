import { useMemo } from 'react';
import { openSettings } from '../../lib/nav';
import { syncNow } from '../../services/sync';
import { useSync } from '../../store/sync';

export type Tone = 'off' | 'on' | 'busy' | 'err';

interface SyncState {
  tone: Tone;
  /** 顶栏上的字。平时没事就不写。 */
  label: string;
  tip: string;
  run: () => void;
}

export function useSyncState(): SyncState {
  const { username, token, status, progress, blobProgress, pendingUploads, lastError, lastSyncAt } = useSync();
  const uploads = useMemo(() => Object.values(pendingUploads ?? {}), [pendingUploads]);
  const failed = uploads.filter((u) => u.status === 'failed').length;
  const settings = () => openSettings('sync');
  if (!token) return { tone: 'off', label: '', tip: '只存在本机。登录后可以多设备同步。', run: settings };
  if (status === 'error') return { tone: 'err', label: '同步失败', tip: `同步失败：${lastError}`, run: settings };
  if (failed) return { tone: 'err', label: `${failed} 个 PDF 没传上去`, tip: '题录已经同步，有 PDF 上传失败，点开可以重试。', run: settings };
  if (status === 'syncing') return { tone: 'busy', label: '同步中', tip: progress || '正在同步题录和笔记', run: settings };
  if (uploads.length) return { tone: 'busy', label: `上传 ${uploads.length} 个 PDF`, tip: blobProgress || '题录已经同步，正在上传 PDF', run: settings };
  return {
    tone: 'on',
    label: '',
    tip: `@${username} 已全部同步${lastSyncAt ? `，${new Date(lastSyncAt).toLocaleTimeString()}` : ''}。点一下立即再同步。`,
    run: () => void syncNow(),
  };
}

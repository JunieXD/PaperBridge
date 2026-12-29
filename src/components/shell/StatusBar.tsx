import { useReader } from '../../store/reader';
import { useTabs } from '../../store/tabs';
import { useSyncState } from './useSyncState';

const VIEW = { original: '原文', dual: '双栏', translated: '译文' };

function ReadingStatus() {
  const page = useReader((s) => s.currentPage);
  const total = useReader((s) => s.pdf?.numPages ?? 0);
  const viewMode = useReader((s) => s.viewMode);
  const scale = useReader((s) => s.scale);
  const running = useReader((s) => s.fullTextRunning);
  const paused = useReader((s) => s.fullTextPaused);
  const done = useReader((s) => Object.values(s.pageStates).filter((p) => p.status === 'done' || p.status === 'skipped').length);
  if (!total) return null;
  return (
    <>
      <span className="num">
        第 {page + 1} 页，共 {total} 页
      </span>
      <span>{VIEW[viewMode]}</span>
      <span className="num">{Math.round(scale * 100)}%</span>
      {running && (
        <span className="num">
          {paused ? '翻译已暂停' : '正在翻译'} {done} / {total}
        </span>
      )}
    </>
  );
}

/** 窗口底部的一行：读到哪了、翻译到哪了、同步得怎么样。 */
export function StatusBar() {
  const reading = useTabs((s) => s.active.kind === 'doc');
  const sync = useSyncState();
  return (
    <footer className="statusbar">
      {reading && <ReadingStatus />}
      <span className="grow" />
      <button type="button" className="tool" data-tip={sync.tip} onClick={sync.run}>
        {sync.label || (sync.tone === 'off' ? '只存在本机' : '已同步')}
      </button>
    </footer>
  );
}

import { useReader } from '../../store/reader';

/** 沉浸阅读：收起所有栏，能全屏就全屏。 */
export function setImmersed(on: boolean) {
  const r = useReader.getState();
  if (r.focusMode === on) return;
  r.setFocusMode(on);
  if (on) void document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}

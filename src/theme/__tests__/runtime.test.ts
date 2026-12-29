import { beforeEach, expect, it, vi } from 'vitest';
import { useSettings } from '../../store/settings';
import { useFeedback } from '../../ui/feedback';
import { DEFAULT_LOOK } from '../look';
import { pickStyle } from '../runtime';

const download = vi.hoisted(() => ({ finish: () => {}, fail: () => {}, ready: false }));
vi.mock('../styles/material', async (original) => ({
  ...(await original<typeof import('../styles/material')>()),
  materialReady: () => download.ready,
  loadMaterial: () =>
    new Promise<void>((resolve, reject) => {
      download.finish = () => {
        download.ready = true;
        resolve();
      };
      download.fail = () => reject(new Error('断网'));
    }),
}));

const styleNow = () => useSettings.getState().look.style;

beforeEach(() => {
  download.ready = false;
  useSettings.getState().set({ look: DEFAULT_LOOK });
  useFeedback.setState({ toast: null });
});

it('Material 下载好了才换', async () => {
  const done = pickStyle('material');
  expect(styleNow()).toBe('classic');
  download.finish();
  await done;
  expect(styleNow()).toBe('material');
});

it('等下载的时候又选了别的，按后选的来', async () => {
  const first = pickStyle('material');
  await pickStyle('ink');
  download.finish();
  await first;
  expect(styleNow()).toBe('ink');
});

it('下载不到就不换，说一声', async () => {
  const done = pickStyle('material');
  download.fail();
  await done;
  expect(styleNow()).toBe('classic');
  expect(useFeedback.getState().toast?.text).toContain('没下载下来');
});

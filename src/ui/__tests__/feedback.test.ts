import { expect, it } from 'vitest';
import { askText, confirmAction, useFeedback } from '../feedback';

it('又来一个确认框时，前一个算取消，不会一直等下去', async () => {
  const first = confirmAction({ title: '一', confirm: '好' });
  const second = askText({ title: '二', label: '名字', confirm: '好' });
  await expect(first).resolves.toBe(false);
  const { ask } = useFeedback.getState();
  expect(ask?.title).toBe('二');
  ask!.done('填的字');
  await expect(second).resolves.toBe('填的字');
});

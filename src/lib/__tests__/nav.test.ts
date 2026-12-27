import { describe, expect, it, vi } from 'vitest';
import { dispatchAndroidBack, pushAndroidBackHandler } from '../nav';

describe('Android back handler stack', () => {
  it('dispatches handlers in LIFO order and stops at the first handler returning true', () => {
    const calls: string[] = [];
    const off1 = pushAndroidBackHandler(() => {
      calls.push('first');
      return true;
    });
    const off2 = pushAndroidBackHandler(() => {
      calls.push('second');
      return true;
    });
    try {
      expect(dispatchAndroidBack()).toBe(true);
      expect(calls).toEqual(['second']);
    } finally {
      off2();
      off1();
    }
  });

  it('falls through when the top handler returns false and cleans up on unsubscribe', () => {
    const first = vi.fn(() => true);
    const second = vi.fn(() => false);
    const off1 = pushAndroidBackHandler(first);
    const off2 = pushAndroidBackHandler(second);
    try {
      expect(dispatchAndroidBack()).toBe(true);
      expect(second).toHaveBeenCalledTimes(1);
      expect(first).toHaveBeenCalledTimes(1);
      off1();
      expect(dispatchAndroidBack()).toBe(false);
    } finally {
      off2();
      off1();
    }
  });
});

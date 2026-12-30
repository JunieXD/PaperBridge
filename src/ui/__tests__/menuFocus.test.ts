import { describe, expect, it } from 'vitest';
import { shouldRestoreMenuFocus } from '../menuFocus';

describe('shouldRestoreMenuFocus', () => {
  it('returns false when focus moved to a newly mounted inline input outside menu', () => {
    const body = {} as Element;
    const input = {
      closest: () => null,
    } as unknown as Element;
    expect(shouldRestoreMenuFocus(input, body)).toBe(false);
  });

  it('returns true when focus is still inside menu, on body, or null', () => {
    const body = {} as Element;
    const menuItem = {
      closest: (sel: string) => (sel === '[role="menu"]' ? ({} as Element) : null),
    } as unknown as Element;
    expect(shouldRestoreMenuFocus(menuItem, body)).toBe(true);
    expect(shouldRestoreMenuFocus(body, body)).toBe(true);
    expect(shouldRestoreMenuFocus(null, body)).toBe(true);
  });
});

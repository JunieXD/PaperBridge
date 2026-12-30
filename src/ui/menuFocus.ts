/** 仅在焦点仍停留在菜单内或丢失时才归还焦点，避免抢走菜单项刚挂载的输入框焦点。 */
export function shouldRestoreMenuFocus(active: Element | null, body: Element | null): boolean {
  return !active || active === body || Boolean(active.closest?.('[role="menu"]'));
}

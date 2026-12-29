import { useTabs } from '../store/tabs';

export type SettingsSection = 'look' | 'providers' | 'translate' | 'prompts' | 'sync' | 'proxy' | 'data' | 'about';

export function navigate(hash: string) {
  const docMatch = hash.match(/^#\/doc\/([^/?]+)(?:\?(.*))?/);
  if (docMatch) {
    const id = decodeURIComponent(docMatch[1]);
    const page = Number(new URLSearchParams(docMatch[2] ?? '').get('page')) || undefined;
    useTabs.getState().openDoc(id, { page });
    return;
  }
  if (hash.startsWith('#/notes')) {
    useTabs.getState().activateNotes();
    return;
  }
  useTabs.getState().activateLibrary();
}

export function openDocTab(docId: string, opts?: { title?: string; page?: number; background?: boolean }) {
  useTabs.getState().openDoc(docId, opts);
}

export function openSettings(section: SettingsSection = 'providers') {
  window.dispatchEvent(new CustomEvent('open-settings', { detail: section }));
}

type BackHandler = () => boolean;
const backStack: BackHandler[] = [];

/** Register a LIFO Android hardware/gesture back handler while a transient overlay is open. */
export function pushAndroidBackHandler(fn: BackHandler): () => void {
  backStack.push(fn);
  return () => {
    const idx = backStack.lastIndexOf(fn);
    if (idx !== -1) backStack.splice(idx, 1);
  };
}

/** Invoke registered back handlers from newest to oldest; returns true if one consumed the press. */
export function dispatchAndroidBack(): boolean {
  for (let i = backStack.length - 1; i >= 0; i--) {
    if (backStack[i]?.()) return true;
  }
  return false;
}

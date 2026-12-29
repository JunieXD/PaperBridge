import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { LibraryPage } from './components/library/LibraryPage';
import { setImmersed } from './components/reader/immersed';
import { Nav } from './components/shell/Nav';
import { StatusBar } from './components/shell/StatusBar';
import { useCloseDeletedDocs } from './components/shell/useOpenDocs';
import { listCollectionsSorted } from './db/db';
import { desktop } from './lib/desktop';
import { dispatchAndroidBack, type SettingsSection } from './lib/nav';
import { importPdfBytes, saveConnectorItem, type ConnectorSavePayload } from './library/service';
import { initAutoSync } from './services/sync';
import { usePdfExport } from './store/pdfExport';
import { useReader } from './store/reader';
import { useTabs } from './store/tabs';
import { useTheme } from './theme/runtime';
import { FeedbackHost } from './ui/FeedbackHost';
import { startRipples } from './ui/ripple';
import { Tooltips } from './ui/Tooltips';

const NotesOverview = lazy(() => import('./components/library/NotesOverview').then((m) => ({ default: m.NotesOverview })));
const PdfExportDialog = lazy(() => import('./components/PdfExportDialog').then((m) => ({ default: m.PdfExportDialog })));
const Reader = lazy(() => import('./components/Reader').then((m) => ({ default: m.Reader })));
const SettingsDialog = lazy(() => import('./components/settings/SettingsDialog').then((m) => ({ default: m.SettingsDialog })));

function applyHash(hash: string) {
  const docMatch = hash.match(/^#\/doc\/([^/?]+)(?:\?(.*))?/);
  if (docMatch) {
    const id = decodeURIComponent(docMatch[1]);
    const page = Number(new URLSearchParams(docMatch[2] ?? '').get('page')) || undefined;
    useTabs.getState().openDoc(id, { page });
    return true;
  }
  if (hash.startsWith('#/notes')) {
    useTabs.getState().activateNotes();
    return true;
  }
  if (hash === '#/' || hash === '#') {
    useTabs.getState().activateLibrary();
    return true;
  }
  return false;
}

function Loading({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <span className="spin" />
      <p>{children}</p>
    </div>
  );
}

export default function App() {
  const active = useTabs((s) => s.active);
  const lastDocId = useTabs((s) => s.lastDocId);
  const immersed = useReader((s) => s.focusMode) && active.kind === 'doc';
  const statusBar = useTheme((s) => s.layout.status);
  // 打开过一次以后就留着，关的时候才有退场动画
  const [settings, setSettings] = useState<{ open: boolean; section: SettingsSection } | null>(null);
  const exportDocId = usePdfExport((s) => s.dialogDocId);
  const [exportDoc, setExportDoc] = useState(exportDocId);
  if (exportDocId && exportDoc !== exportDocId) setExportDoc(exportDocId);
  useCloseDeletedDocs();

  // Sync URL hash with multi-tab workspace on mount and browser Back/Forward
  useEffect(() => {
    if (location.hash) applyHash(location.hash);
    const onHash = () => {
      if (!applyHash(location.hash)) useTabs.getState().activateLibrary();
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // 离开论文就退出沉浸，不管是点文库、按快捷键还是后退
  useEffect(() => {
    if (active.kind !== 'doc') setImmersed(false);
  }, [active.kind]);

  // Update browser/window title for Library & Notes tabs
  useEffect(() => {
    if (active.kind === 'library') document.title = '文库 · PaperBridge';
    else if (active.kind === 'notes') document.title = '笔记 · PaperBridge';
  }, [active]);

  // Global Zotero-like tab shortcuts: Alt+1 (Library), Alt+2..9 (doc tabs), Alt+[/] (prev/next), Alt+W (close tab)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const st = useTabs.getState();

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === '1') {
          e.preventDefault();
          st.activateLibrary();
          return;
        }
        const digit = Number(e.key);
        if (digit >= 2 && digit <= 9) {
          const target = st.tabs[digit - 2];
          if (target) {
            e.preventDefault();
            st.activateDoc(target.docId);
          }
          return;
        }
        if (e.key === '[' || e.key === ']') {
          const order: ({ kind: 'library' } | { kind: 'notes' } | { kind: 'doc'; docId: string })[] = [
            { kind: 'library' },
            { kind: 'notes' },
            ...st.tabs.map((t) => ({ kind: 'doc' as const, docId: t.docId })),
          ];
          const curIdx = order.findIndex((o) =>
            o.kind === st.active.kind && (o.kind !== 'doc' || (st.active.kind === 'doc' && o.docId === st.active.docId)),
          );
          const next = order[(curIdx + (e.key === ']' ? 1 : order.length - 1)) % order.length];
          if (next) {
            e.preventDefault();
            if (next.kind === 'library') st.activateLibrary();
            else if (next.kind === 'notes') st.activateNotes();
            else st.activateDoc(next.docId);
          }
          return;
        }
        if (e.key.toLowerCase() === 'w' && st.active.kind === 'doc') {
          e.preventDefault();
          st.closeTab(st.active.docId);
          return;
        }
      }

      // Desktop client: Ctrl/Cmd+W closes active doc tab instead of closing the app window
      if (desktop() && (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'w' && st.active.kind === 'doc') {
        e.preventDefault();
        st.closeTab(st.active.docId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Desktop client: PDFs opened from the OS & browser connector requests (127.0.0.1:23129)
  useEffect(() => {
    const d = desktop();
    d?.onOpenFiles?.(async (files) => {
      const opened: { id: string; title: string }[] = [];
      for (const f of files) {
        try {
          const data = f.data.slice().buffer as ArrayBuffer;
          const res = await importPdfBytes(data, f.name);
          opened.push({ id: res.docId, title: res.title });
        } catch (e) {
          console.warn('open failed', f.name, e);
        }
      }
      opened.forEach((o, i) => {
        useTabs.getState().openDoc(o.id, { title: o.title, background: i < opened.length - 1 });
      });
    });
    d?.onConnectorRequest?.(async (action, payload) => {
      if (action === 'collections') {
        const collections = await listCollectionsSorted();
        return { collections };
      }
      if (action === 'save') {
        return saveConnectorItem(payload as ConnectorSavePayload);
      }
      throw new Error(`Unknown connector action: ${action}`);
    });
  }, []);

  useEffect(() => {
    initAutoSync();
  }, []);

  useEffect(() => {
    const open = (e: Event) => setSettings({ open: true, section: ((e as CustomEvent).detail as SettingsSection) ?? 'look' });
    window.addEventListener('open-settings', open);
    return () => window.removeEventListener('open-settings', open);
  }, []);

  const ripples = useTheme((s) => s.style === 'material' && s.animated);
  useEffect(() => (ripples ? startRipples() : undefined), [ripples]);

  // Tag Android APK shell so CSS can apply Android-specific polish safely
  useEffect(() => {
    const isAndroid = !!(window as unknown as { PaperBridgeAndroid?: unknown }).PaperBridgeAndroid;
    if (isAndroid) document.documentElement.classList.add('pb-android');
  }, []);

  // Android APK hardware/gesture back button handler
  useEffect(() => {
    const w = window as unknown as { __pbAndroidBack?: () => boolean };
    w.__pbAndroidBack = () => {
      if (dispatchAndroidBack()) {
        return true;
      }
      const tabs = useTabs.getState();
      if (tabs.active.kind === 'doc') {
        const r = useReader.getState();
        if (r.cropDraft) {
          r.setCropDraft(null);
          return true;
        }
        if (r.cropMode) {
          r.setCropMode(false);
          return true;
        }
        if (r.searchOpen) {
          r.closeSearch();
          return true;
        }
        if (r.outlineOpen) {
          r.setOutlineOpen(false);
          return true;
        }
        if (r.inkTool !== 'none' || r.toolsOpen) {
          r.setToolsOpen(false);
          return true;
        }
        if (r.focusMode) {
          setImmersed(false);
          return true;
        }
        if (r.sideOpen && window.innerWidth <= 900) {
          r.toggleSide();
          return true;
        }
      }
      if (tabs.active.kind !== 'library') {
        tabs.activateLibrary();
        return true;
      }
      return false;
    };
    return () => {
      delete w.__pbAndroidBack;
    };
  }, []);

  const mountedDocId = active.kind === 'doc' ? active.docId : lastDocId;

  return (
    <div className="app" data-view={active.kind} data-immersed={immersed || undefined}>
      <Nav />
      <main className="stage">
        {/* 文库一直留着，切走再回来，滚动位置、搜索和选中的都还在 */}
        <div className="view" hidden={active.kind !== 'library'}>
          <LibraryPage />
        </div>
        {active.kind === 'notes' && (
          <div className="view">
            <Suspense fallback={<Loading>正在打开笔记</Loading>}>
              <NotesOverview />
            </Suspense>
          </div>
        )}
        {/* 正在看的论文也留着，去文库看一眼时，全文翻译不会停 */}
        {mountedDocId && (
          <div className="view" hidden={active.kind !== 'doc'}>
            <Suspense fallback={<Loading>正在打开论文</Loading>}>
              <Reader key={mountedDocId} docId={mountedDocId} active={active.kind === 'doc'} />
            </Suspense>
          </div>
        )}
      </main>
      {statusBar && <StatusBar />}
      <Suspense fallback={null}>
        {settings && <SettingsDialog open={settings.open} section={settings.section} onClose={() => setSettings({ ...settings, open: false })} />}
        {exportDoc && <PdfExportDialog key={exportDoc} open={!!exportDocId} docId={exportDoc} onClose={() => usePdfExport.getState().closeDialog()} />}
      </Suspense>
      <FeedbackHost />
      <Tooltips />
    </div>
  );
}

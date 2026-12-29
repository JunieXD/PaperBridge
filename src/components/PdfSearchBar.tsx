import { useCallback, useEffect, useRef } from 'react';
import { buildPageSearchIndex, searchPageIndex, type PageSearchIndex, type PdfSearchMatch } from '../lib/pdfSearch';
import type { PDFDocumentProxy } from '../pdf/loader';
import { useReader } from '../store/reader';
import { Icon } from '../ui/Icon';
import { usePresence } from '../ui/usePresence';

const indexCache = new WeakMap<PDFDocumentProxy, Map<number, PageSearchIndex>>();

export function PdfSearchBar() {
  const searchOpen = useReader((s) => s.searchOpen);
  const query = useReader((s) => s.searchQuery);
  const caseSensitive = useReader((s) => s.searchCaseSensitive);
  const matches = useReader((s) => s.searchMatches);
  const activeIndex = useReader((s) => s.searchActiveIndex);
  const indexing = useReader((s) => s.searchIndexing);
  const focusNonce = useReader((s) => s.searchFocusNonce);
  const pdf = useReader((s) => s.pdf);
  const viewMode = useReader((s) => s.viewMode);

  const setQuery = useReader((s) => s.setSearchQuery);
  const setCaseSensitive = useReader((s) => s.setSearchCaseSensitive);
  const setResults = useReader((s) => s.setSearchResults);
  const setActiveIndex = useReader((s) => s.setSearchActiveIndex);
  const setIndexing = useReader((s) => s.setSearchIndexing);
  const closeSearch = useReader((s) => s.closeSearch);
  const scrollTo = useReader((s) => s.scrollTo);
  const setViewMode = useReader((s) => s.setViewMode);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!searchOpen) return;
    const id = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => clearTimeout(id);
  }, [searchOpen, focusNonce]);

  const jumpToMatch = useCallback(
    async (match: PdfSearchMatch | undefined) => {
      if (!match || !pdf) return;
      try {
        const page = await pdf.getPage(match.pageIndex + 1);
        const vp = page.getViewport({ scale: 1 });
        const firstY = match.rects[0]?.y ?? 0;
        scrollTo(match.pageIndex, firstY * vp.height);
      } catch {
        scrollTo(match.pageIndex);
      }
    },
    [pdf, scrollTo],
  );

  // Run full-document incremental search whenever query or case toggle changes
  useEffect(() => {
    if (!searchOpen || !pdf) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([], -1);
      setIndexing(false);
      return;
    }

    let cancelled = false;
    const startPage = useReader.getState().currentPage;
    setIndexing(true);

    const timer = setTimeout(() => {
      void (async () => {
        let map = indexCache.get(pdf);
        if (!map) {
          map = new Map();
          indexCache.set(pdf, map);
        }

        const totalPages = pdf.numPages;
        const pageMatches: PdfSearchMatch[][] = Array.from({ length: totalPages }, () => []);
        let pickedInitial = false;

        // Scan in chunks so typing & scrolling remain responsive on 200+ page textbooks
        for (let start = 0; start < totalPages; start += 6) {
          if (cancelled) return;
          const end = Math.min(totalPages, start + 6);
          await Promise.all(
            Array.from({ length: end - start }, async (_, k) => {
              const pi = start + k;
              let idx = map!.get(pi);
              if (!idx) {
                idx = await buildPageSearchIndex(pdf, pi);
                map!.set(pi, idx);
              }
              pageMatches[pi] = searchPageIndex(idx, trimmed, { caseSensitive });
            }),
          );
          if (cancelled) return;

          const flat = pageMatches.flat();
          let nextActive = -1;
          if (flat.length > 0) {
            if (!pickedInitial) {
              const atOrAfter = flat.findIndex((m) => m.pageIndex >= startPage);
              nextActive = atOrAfter >= 0 ? atOrAfter : 0;
              pickedInitial = true;
              setResults(flat, nextActive);
              void jumpToMatch(flat[nextActive]);
            } else {
              const cur = useReader.getState().searchActiveIndex;
              setResults(flat, cur >= 0 && cur < flat.length ? cur : 0);
            }
          } else {
            setResults([], -1);
          }
          await new Promise<void>((r) => setTimeout(r, 0));
        }

        if (!cancelled) setIndexing(false);
      })();
    }, 140);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      setIndexing(false);
    };
  }, [searchOpen, query, caseSensitive, pdf, setResults, setIndexing, jumpToMatch]);

  const stepMatch = (delta: number) => {
    if (!matches.length) return;
    const base = activeIndex >= 0 ? activeIndex : 0;
    const next = (base + delta + matches.length) % matches.length;
    setActiveIndex(next);
    void jumpToMatch(matches[next]);
  };

  const { mounted, state } = usePresence(searchOpen && !!pdf);
  if (!mounted) return null;

  return (
    <div className="findbar" role="search" aria-label="查找" data-state={state}>
      <div className="search">
        <Icon name="search" size="sm" />
        <input
          ref={inputRef}
          placeholder="查找原文"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              stepMatch(e.shiftKey ? -1 : 1);
            } else if (e.key === 'Escape') {
              // 只关查找。再往外传，阅读页会接着退出沉浸或者收起笔
              e.stopPropagation();
              closeSearch();
            }
          }}
        />
        {indexing && <span className="spin" />}
        <span className="hint num">{!query.trim() ? '' : matches.length ? `${Math.max(1, activeIndex + 1)} / ${matches.length}` : indexing ? '' : '没有找到'}</span>
        <button type="button" className="tool" aria-label="区分大小写" data-tip="区分大小写" aria-pressed={caseSensitive} onClick={() => setCaseSensitive(!caseSensitive)}>
          Aa
        </button>
      </div>
      <button type="button" className="tool" aria-label="上一个" data-tip="上一个 (Shift+Enter)" disabled={!matches.length} onClick={() => stepMatch(-1)}>
        <Icon name="up" />
      </button>
      <button type="button" className="tool" aria-label="下一个" data-tip="下一个 (Enter)" disabled={!matches.length} onClick={() => stepMatch(1)}>
        <Icon name="down" />
      </button>
      {viewMode === 'translated' && matches.length > 0 && (
        <button type="button" className="btn quiet sm" onClick={() => setViewMode('dual')}>
          在原文上看
        </button>
      )}
      <button type="button" className="tool" aria-label="关闭查找" data-tip="关闭 (Esc)" onClick={closeSearch}>
        <Icon name="close" />
      </button>
    </div>
  );
}

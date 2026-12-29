import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { findActiveOutlineId, loadPdfOutline, type OutlineNode } from '../lib/pdfOutline';
import type { PDFDocumentProxy } from '../pdf/loader';
import { useReader } from '../store/reader';
import { Icon } from '../ui/Icon';

const cache = new WeakMap<PDFDocumentProxy, OutlineNode[]>();

function useOutline(pdf: PDFDocumentProxy | null): OutlineNode[] | null {
  const [, loaded] = useState<PDFDocumentProxy | null>(null);
  useEffect(() => {
    if (!pdf || cache.has(pdf)) return;
    let off = false;
    void loadPdfOutline(pdf).then((tree) => {
      cache.set(pdf, tree);
      if (!off) loaded(pdf);
    });
    return () => {
      off = true;
    };
  }, [pdf]);
  return (pdf && cache.get(pdf)) ?? null;
}

export function OutlineSidebar() {
  const pdf = useReader((s) => s.pdf);
  const page = useReader((s) => s.currentPage);
  const { scrollTo, setOutlineOpen } = useReader.getState();
  const nodes = useOutline(pdf);
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const activeId = useMemo(() => (nodes?.length ? findActiveOutlineId(nodes, page) : null), [nodes, page]);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  const isOpen = (n: OutlineNode, depth: number) => !(folded[n.id] ?? depth >= 2);
  const tree = (list: OutlineNode[], depth: number): React.ReactNode =>
    list.map((n) => {
      const open = isOpen(n, depth);
      return (
        <div key={n.id}>
          <div className="toc-row" style={{ '--depth': depth } as CSSProperties}>
            {n.items.length > 0 && (
              <button type="button" className="toc-fold" aria-label={open ? '收起' : '展开'} aria-expanded={open} onClick={() => setFolded((f) => ({ ...f, [n.id]: open }))}>
                <Icon name="next" size="sm" />
              </button>
            )}
            <button
              type="button"
              className="row"
              title={n.title}
              aria-current={activeId === n.id || undefined}
              onClick={() => {
                if (n.pageIndex !== null) scrollTo(n.pageIndex);
                if (!open) setFolded((f) => ({ ...f, [n.id]: false }));
              }}
            >
              <span className="row-t">{n.title}</span>
              <i className="toc-dots" />
              {n.pageIndex !== null && <small>{n.pageIndex + 1}</small>}
            </button>
          </div>
          {open && n.items.length > 0 && tree(n.items, depth + 1)}
        </div>
      );
    });

  return (
    <>
      <header className="pane-head">
        <b>目录</b>
        <button type="button" className="tool" aria-label="收起目录" data-tip="收起目录" onClick={() => setOutlineOpen(false)}>
          <Icon name="close" />
        </button>
      </header>
      <div ref={listRef} className="toc-list scroll">
        {!nodes ? (
          <div className="empty">
            <span className="spin" />
          </div>
        ) : nodes.length ? (
          tree(nodes, 0)
        ) : (
          <p className="empty">
            <span>
              这份 PDF 没有自带目录。
              <br />
              可以按 <kbd>Ctrl/Cmd F</kbd> 查找正文。
            </span>
          </p>
        )}
      </div>
    </>
  );
}

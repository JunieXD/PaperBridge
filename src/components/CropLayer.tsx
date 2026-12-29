import { memo, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { InkTarget, NRect } from '../db/db';
import {
  CROP_BOX_COLORS,
  type CropAnnotationBox,
  FIGURE_QUICK_PROMPTS,
  MIN_ANNOTATION_PX,
  MIN_CROP_PX,
  capturePdfRegion,
  normalizeCropRect,
  normalizeSubRectInCrop,
} from '../lib/chatImage';
import type { PDFDocumentProxy } from '../pdf/loader';
import { useReader } from '../store/reader';
import { Icon } from '../ui/Icon';

interface CropLayerProps {
  pdf?: PDFDocumentProxy;
  pageIndex: number;
  layer: InkTarget;
  disabled?: boolean;
  canvasHolderRef: React.RefObject<HTMLDivElement | null>;
}

interface DragState {
  mode: 'crop' | 'annotate';
  x: number;
  y: number;
  w: number;
  h: number;
  cropRect?: NRect;
}

export const CropLayer = memo(function CropLayer({ pdf, pageIndex, layer, disabled = false, canvasHolderRef }: CropLayerProps) {
  const cropMode = useReader((s) => s.cropMode);
  const cropDraft = useReader((s) => s.cropDraft);
  const setCropMode = useReader((s) => s.setCropMode);
  const setCropDraft = useReader((s) => s.setCropDraft);
  const handoffImageToChat = useReader((s) => s.handoffImageToChat);

  const layerRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<DragState | null>(null);
  const activePointerRef = useRef<number | null>(null);
  const [dragRect, setDragRect] = useState<NRect | null>(null);
  const [annotateMode, setAnnotateMode] = useState(false);
  const [boxColor, setBoxColor] = useState<string>(CROP_BOX_COLORS[0].hex);
  const [boxes, setBoxes] = useState<CropAnnotationBox[]>([]);
  const [dragBox, setDragBox] = useState<CropAnnotationBox | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState('');

  const active = cropMode && !disabled;
  const pageDraft = cropDraft && cropDraft.pageIndex === pageIndex && cropDraft.layer === layer ? cropDraft.rect : null;
  const displayRect = dragRect ?? pageDraft;
  const committedRect = pageDraft && !dragRect ? pageDraft : null;

  useEffect(() => {
    if (!active) {
      dragStartRef.current = null;
      activePointerRef.current = null;
      setDragRect(null);
      setDragBox(null);
      setBoxes([]);
      setAnnotateMode(false);
      setError('');
    }
  }, [active]);

  // Reset annotations whenever the crop selection itself is replaced or cleared.
  useEffect(() => {
    setBoxes([]);
    setDragBox(null);
    setAnnotateMode(false);
  }, [pageDraft]);

  // Allow Cmd/Ctrl+Z to undo the last highlight box while annotating a selection.
  useEffect(() => {
    if (!active || !committedRect || boxes.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setBoxes((prev) => prev.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, committedRect, boxes.length]);

  // Prevent browser panning/pinch conflicts when dragging a single-finger selection on touch tablets.
  useEffect(() => {
    const el = layerRef.current;
    if (!el || !active) return;
    const onTouch = (e: TouchEvent) => {
      if (e.touches.length === 1) e.preventDefault();
    };
    el.addEventListener('touchstart', onTouch, { passive: false });
    el.addEventListener('touchmove', onTouch, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onTouch);
      el.removeEventListener('touchmove', onTouch);
    };
  }, [active]);

  if (!active) return null;

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerRef.current !== e.pointerId || !dragStartRef.current) return;
    const el = layerRef.current;
    const start = dragStartRef.current;
    dragStartRef.current = null;
    activePointerRef.current = null;
    if (el?.hasPointerCapture?.(e.pointerId)) {
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if pointer already released
      }
    }
    const r = el?.getBoundingClientRect();
    const w = r?.width || start.w;
    const h = r?.height || start.h;
    const ex = r ? e.clientX - r.left : start.x;
    const ey = r ? e.clientY - r.top : start.y;

    if (start.mode === 'annotate' && start.cropRect) {
      const res = normalizeSubRectInCrop(start.x, start.y, ex, ey, w, h, start.cropRect);
      setDragBox(null);
      if (res.pxW >= MIN_ANNOTATION_PX && res.pxH >= MIN_ANNOTATION_PX) {
        setBoxes((prev) => [...prev, { ...res.rect, color: boxColor }]);
      }
      return;
    }

    const res = normalizeCropRect(start.x, start.y, ex, ey, w, h);
    setDragRect(null);
    if (res.pxW >= MIN_CROP_PX && res.pxH >= MIN_CROP_PX) {
      setCropDraft({ pageIndex, layer, rect: res.rect });
    } else {
      setCropDraft(null);
    }
  };

  const sendCrop = async (rect: NRect, prompt: string, autoSend: boolean) => {
    if (capturing) return;
    setCapturing(true);
    setError('');
    try {
      const sourceCanvas = canvasHolderRef.current?.querySelector('canvas') ?? null;
      const img = await capturePdfRegion({ pdf, pageIndex, layer, rect, sourceCanvas, annotations: boxes });
      handoffImageToChat(img, prompt, autoSend);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCapturing(false);
    }
  };

  const isAnnotating = Boolean(annotateMode && committedRect);

  const pointIn = (e: React.PointerEvent) => {
    const r = layerRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
  };

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    window.getSelection()?.removeAllRanges();
    setError('');
    const at = pointIn(e);
    activePointerRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unavailable
    }
    if (annotateMode && committedRect) {
      dragStartRef.current = { mode: 'annotate', ...at, cropRect: committedRect };
      setDragBox({ ...normalizeSubRectInCrop(at.x, at.y, at.x, at.y, at.w, at.h, committedRect).rect, color: boxColor });
      return;
    }
    setCropDraft(null);
    setBoxes([]);
    setDragBox(null);
    dragStartRef.current = { mode: 'crop', ...at };
    setDragRect({ x: at.x / Math.max(1, at.w), y: at.y / Math.max(1, at.h), w: 0, h: 0 });
  };

  const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (activePointerRef.current !== e.pointerId || !start) return;
    const at = pointIn(e);
    if (start.mode === 'annotate' && start.cropRect) {
      setDragBox({ ...normalizeSubRectInCrop(start.x, start.y, at.x, at.y, at.w, at.h, start.cropRect).rect, color: boxColor });
      return;
    }
    setDragRect(normalizeCropRect(start.x, start.y, at.x, at.y, at.w, at.h).rect);
  };

  // Position the action bar right below the selection unless it would fall near the bottom edge.
  const showAbove = committedRect ? committedRect.y + committedRect.h > 0.78 && committedRect.y > 0.16 : false;
  const centerX = committedRect ? committedRect.x + committedRect.w / 2 : 0.5;
  const align = centerX < 0.28 ? ' align-left' : centerX > 0.72 ? ' align-right' : '';
  const actionStyle: CSSProperties | undefined = committedRect
    ? {
        top: `${(showAbove ? committedRect.y : committedRect.y + committedRect.h) * 100}%`,
        ...(align === ' align-left' ? { left: 'calc(var(--cut-l) + 8px)' } : align ? { right: 'calc(var(--cut-r) + 8px)' } : { left: `${centerX * 100}%` }),
      }
    : undefined;
  const at = (r: NRect): CSSProperties => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

  return (
    <div className="crop-layer">
      <div ref={layerRef} className="crop-hit" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={finishDrag} onPointerCancel={finishDrag}>
        {displayRect && (
          <div className={`crop-rect${isAnnotating ? ' annotating' : ''}`} style={at(displayRect)}>
            {committedRect && boxes.map((b, i) => <div key={i} className="crop-box-mark" style={{ ...at(b), '--box': b.color } as CSSProperties} />)}
            {committedRect && dragBox && <div className="crop-box-mark draft" style={{ ...at(dragBox), '--box': dragBox.color } as CSSProperties} />}
          </div>
        )}
      </div>
      {committedRect && (
        <div className={`crop-actions${showAbove ? ' above' : ''}${align}`} style={actionStyle}>
          <div className="line wrap">
            {FIGURE_QUICK_PROMPTS.map((q) => (
              <button key={q.label} type="button" className="btn sm" disabled={capturing} onClick={() => void sendCrop(committedRect, q.prompt, true)}>
                {q.label}
              </button>
            ))}
            <button type="button" className="btn sm primary" disabled={capturing} data-tip="将截图附带至问答输入框" onClick={() => void sendCrop(committedRect, '', false)}>
              {capturing && <span className="spin" />}
              发到问答
            </button>
            <button type="button" className="tool sm" disabled={capturing} aria-label="取消框选并退出" data-tip="取消并退出" onClick={() => setCropMode(false)}>
              <Icon name="close" size="sm" />
            </button>
          </div>
          <div className="line wrap">
            <button type="button" className="tool" disabled={capturing} aria-pressed={annotateMode} onClick={() => setAnnotateMode((v) => !v)}>
              <Icon name="square" size="sm" />
              画框{boxes.length > 0 ? ` ${boxes.length}` : ''}
            </button>
            {annotateMode &&
              CROP_BOX_COLORS.map((c) => (
                <button key={c.hex} type="button" className="swatch" style={{ '--c': c.hex } as CSSProperties} aria-label={c.label} data-tip={c.label} aria-pressed={boxColor === c.hex} onClick={() => setBoxColor(c.hex)} />
              ))}
            {annotateMode && boxes.length === 0 && <span className="hint">在选区里拖出方框</span>}
            {boxes.length > 0 && (
              <>
                <button type="button" className="tool" disabled={capturing} data-tip="撤销上一个框 (Ctrl/Cmd+Z)" onClick={() => setBoxes((prev) => prev.slice(0, -1))}>
                  撤销
                </button>
                <button type="button" className="tool" disabled={capturing} onClick={() => setBoxes([])}>
                  清空
                </button>
              </>
            )}
          </div>
          {error && <p className="hint">{error}</p>}
        </div>
      )}
    </div>
  );
});

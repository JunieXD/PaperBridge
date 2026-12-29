import { memo, useEffect, useRef, useState } from 'react';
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
import { Icon } from './Icon';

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
      if ((e.target as HTMLElement | null)?.closest('.crop-actions')) return;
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
  // Position the action bar right below the selection unless it would fall near the bottom edge.
  const showAbove = committedRect ? committedRect.y + committedRect.h > 0.78 && committedRect.y > 0.16 : false;
  const centerX = committedRect ? committedRect.x + committedRect.w / 2 : 0.5;
  const alignClass = centerX < 0.28 ? ' align-left' : centerX > 0.72 ? ' align-right' : '';
  const actionStyle: React.CSSProperties | undefined = committedRect
    ? alignClass === ' align-left'
      ? { left: '8px', top: showAbove ? `${committedRect.y * 100}%` : `${(committedRect.y + committedRect.h) * 100}%` }
      : alignClass === ' align-right'
        ? { right: '8px', top: showAbove ? `${committedRect.y * 100}%` : `${(committedRect.y + committedRect.h) * 100}%` }
        : {
            left: `${centerX * 100}%`,
            top: showAbove ? `${committedRect.y * 100}%` : `${(committedRect.y + committedRect.h) * 100}%`,
          }
    : undefined;

  return (
    <div
      ref={layerRef}
      className={`crop-layer${isAnnotating ? ' annotating' : ''}`}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if ((e.target as HTMLElement | null)?.closest?.('.crop-actions')) return;
        const el = layerRef.current;
        if (!el) return;
        e.preventDefault();
        window.getSelection()?.removeAllRanges();
        setError('');
        const r = el.getBoundingClientRect();
        const sx = e.clientX - r.left;
        const sy = e.clientY - r.top;
        activePointerRef.current = e.pointerId;
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture is unavailable
        }
        if (annotateMode && committedRect) {
          dragStartRef.current = { mode: 'annotate', x: sx, y: sy, w: r.width, h: r.height, cropRect: committedRect };
          const res = normalizeSubRectInCrop(sx, sy, sx, sy, r.width, r.height, committedRect);
          setDragBox({ ...res.rect, color: boxColor });
          return;
        }
        setCropDraft(null);
        setBoxes([]);
        setDragBox(null);
        dragStartRef.current = { mode: 'crop', x: sx, y: sy, w: r.width, h: r.height };
        setDragRect({ x: sx / Math.max(1, r.width), y: sy / Math.max(1, r.height), w: 0, h: 0 });
      }}
      onPointerMove={(e) => {
        if (activePointerRef.current !== e.pointerId || !dragStartRef.current) return;
        const el = layerRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        if (dragStartRef.current.mode === 'annotate' && dragStartRef.current.cropRect) {
          const res = normalizeSubRectInCrop(
            dragStartRef.current.x,
            dragStartRef.current.y,
            e.clientX - r.left,
            e.clientY - r.top,
            r.width,
            r.height,
            dragStartRef.current.cropRect,
          );
          setDragBox({ ...res.rect, color: boxColor });
          return;
        }
        const { rect } = normalizeCropRect(
          dragStartRef.current.x,
          dragStartRef.current.y,
          e.clientX - r.left,
          e.clientY - r.top,
          r.width,
          r.height,
        );
        setDragRect(rect);
      }}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
    >
      <div className="crop-mask">
        {displayRect && (
          <div
            className={`crop-rect${isAnnotating ? ' annotating' : ''}`}
            style={{
              left: `${displayRect.x * 100}%`,
              top: `${displayRect.y * 100}%`,
              width: `${displayRect.w * 100}%`,
              height: `${displayRect.h * 100}%`,
            }}
          >
            {committedRect &&
              boxes.map((b, i) => (
                <div
                  key={`${i}-${b.color}-${b.x.toFixed(3)}-${b.y.toFixed(3)}`}
                  className="crop-box-mark"
                  style={{
                    left: `${b.x * 100}%`,
                    top: `${b.y * 100}%`,
                    width: `${b.w * 100}%`,
                    height: `${b.h * 100}%`,
                    borderColor: b.color,
                  }}
                />
              ))}
            {committedRect && dragBox && (
              <div
                className="crop-box-mark draft"
                style={{
                  left: `${dragBox.x * 100}%`,
                  top: `${dragBox.y * 100}%`,
                  width: `${dragBox.w * 100}%`,
                  height: `${dragBox.h * 100}%`,
                  borderColor: dragBox.color,
                }}
              />
            )}
          </div>
        )}
      </div>
      {committedRect && actionStyle && (
        <div
          className={`crop-actions${showAbove ? ' above' : ''}${alignClass}`}
          style={actionStyle}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="crop-actions-row">
            {FIGURE_QUICK_PROMPTS.map((q) => (
              <button
                key={q.label}
                type="button"
                className="btn sm primary"
                disabled={capturing}
                onClick={() => void sendCrop(committedRect, q.prompt, true)}
              >
                {capturing ? <span className="spinner" /> : <Icon name="sparkle" size={12} />}
                {q.label}
              </button>
            ))}
            <button
              type="button"
              className="btn sm"
              disabled={capturing}
              title="将截图放入问答输入框，自行输入问题"
              onClick={() => void sendCrop(committedRect, '', false)}
            >
              <Icon name="send" size={12} /> 发到问答
            </button>
            <button
              type="button"
              className="icon-btn sm-ico"
              disabled={capturing}
              title="取消此框选"
              onClick={() => setCropDraft(null)}
            >
              <Icon name="close" size={13} />
            </button>
          </div>
          <div className="crop-annotate-row">
            <button
              type="button"
              className={`btn sm${annotateMode ? ' active' : ''}`}
              disabled={capturing}
              title="在选区内画高亮方框标注重点"
              onClick={() => setAnnotateMode((v) => !v)}
            >
              <Icon name="square" size={12} />
              {annotateMode ? '画框中' : '画框'}
              {boxes.length > 0 ? ` (${boxes.length})` : ''}
            </button>
            {annotateMode &&
              CROP_BOX_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  className={`crop-color-dot${boxColor === c.hex ? ' active' : ''}`}
                  style={{ background: c.hex }}
                  title={c.label}
                  aria-label={c.label}
                  onClick={() => setBoxColor(c.hex)}
                />
              ))}
            {annotateMode && boxes.length === 0 && <span className="crop-annotate-hint">在选区内拖拽画框</span>}
            {boxes.length > 0 && (
              <>
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={capturing}
                  title="撤销上一个方框 (Ctrl/Cmd+Z)"
                  onClick={() => setBoxes((prev) => prev.slice(0, -1))}
                >
                  <Icon name="undo" size={12} /> 撤销
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={capturing}
                  title="清空所有标注方框"
                  onClick={() => setBoxes([])}
                >
                  <Icon name="trash" size={12} /> 清空
                </button>
              </>
            )}
          </div>
          {error && <div className="crop-err">{error}</div>}
        </div>
      )}
    </div>
  );
});

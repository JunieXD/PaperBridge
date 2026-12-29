import type { Look } from '../../theme/look';
import { computeCanvasDpr } from '../../lib/perf';
import { registerPdfTextLayer } from '../../lib/pdfTextSelection';
import { pdfjs, type PDFDocumentProxy } from '../../pdf/loader';

export type PageProxy = Awaited<ReturnType<PDFDocumentProxy['getPage']>>;

export function releaseCanvases(holder: HTMLElement | null) {
  if (!holder) return;
  for (const c of holder.querySelectorAll('canvas')) c.width = c.height = 0;
  holder.replaceChildren();
}

const MIN_FIGURE = 24;

/** 图里白的地方不多，多半是照片；白底的多半是图表，反色以后反而舒服。 */
function isPhoto(source: HTMLCanvasElement, x: number, y: number, w: number, h: number): boolean {
  const probe = document.createElement('canvas');
  probe.width = probe.height = 24;
  const ctx = probe.getContext('2d')!;
  ctx.drawImage(source, x, y, w, h, 0, 0, 24, 24);
  const px = ctx.getImageData(0, 0, 24, 24).data;
  let white = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] > 232 && px[i + 1] > 232 && px[i + 2] > 232) white++;
  return white < 24 * 24 * 0.35;
}

/** 深色纸上整页是反色的，照片会变成底片。把照片那几块从原图上抠下来盖回去。 */
function keepPhotos(page: PageProxy, canvas: HTMLCanvasElement, mode: Look['figures']): HTMLCanvasElement[] {
  const at = page.imageCoordinates as Float32Array | null;
  if (!at || mode === 'invert') return [];
  const out: HTMLCanvasElement[] = [];
  for (let i = 0; i + 5 < at.length; i += 6) {
    const xs = [at[i], at[i + 2], at[i + 4], at[i + 2] + at[i + 4] - at[i]];
    const ys = [at[i + 1], at[i + 3], at[i + 5], at[i + 3] + at[i + 5] - at[i + 1]];
    const [l, t] = [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys))];
    const [r, b] = [Math.min(1, Math.max(...xs)), Math.min(1, Math.max(...ys))];
    const [x, y, w, h] = [l * canvas.width, t * canvas.height, (r - l) * canvas.width, (b - t) * canvas.height].map(Math.round);
    if (w < MIN_FIGURE || h < MIN_FIGURE || (mode === 'auto' && !isPhoto(canvas, x, y, w, h))) continue;
    const piece = document.createElement('canvas');
    piece.className = 'page-photo';
    piece.width = w;
    piece.height = h;
    piece.getContext('2d')!.drawImage(canvas, x, y, w, h, 0, 0, w, h);
    Object.assign(piece.style, { left: `${l * 100}%`, top: `${t * 100}%`, width: `${(r - l) * 100}%`, height: `${(b - t) * 100}%` });
    out.push(piece);
  }
  return out;
}

/** 画一页：先出图，稍后补上可以选中的文字层。返回取消函数。 */
export function drawPage(opts: {
  page: PageProxy;
  scale: number;
  canvasHolder: HTMLElement;
  textHolder: HTMLElement | null;
  /** 深色纸上怎么处理图片；浅色纸不用管，传 null */
  figures: Look['figures'] | null;
  onDone: () => void;
}): () => void {
  const { page, scale, canvasHolder, textHolder, figures, onDone } = opts;
  let cancelled = false;
  let mounted = false;
  const viewport = page.getViewport({ scale });
  const dpr = computeCanvasDpr(viewport.width, viewport.height);
  const canvas = document.createElement('canvas');
  canvas.className = 'page-canvas';
  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  const task = page.render({ canvas, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined, recordImages: figures !== null && figures !== 'invert' });
  let textLayer: InstanceType<typeof pdfjs.TextLayer> | null = null;
  let unregister: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  (async () => {
    try {
      await task.promise;
    } catch (e) {
      if ((e as Error)?.name === 'RenderingCancelledException') return;
      throw e;
    }
    if (cancelled) return;
    const photos = figures ? keepPhotos(page, canvas, figures) : [];
    // 画好了再换上去，缩放时不闪；旧的图马上释放
    releaseCanvases(canvasHolder);
    canvasHolder.append(canvas, ...photos);
    mounted = true;
    onDone();
    if (!textHolder) return;
    await new Promise<void>((r) => {
      timer = setTimeout(r, 60);
    });
    if (cancelled) return;
    const fresh = document.createElement('div');
    fresh.className = 'textLayer';
    textLayer = new pdfjs.TextLayer({
      textContentSource: page.streamTextContent({ includeMarkedContent: true, disableNormalization: true }),
      container: fresh,
      viewport,
    });
    await textLayer.render();
    if (cancelled) return;
    const end = document.createElement('div');
    end.className = 'endOfContent';
    fresh.append(end);
    // pdf.js 的元素自带旋转和字号的样式，直接用它
    textHolder.replaceChildren(fresh);
    unregister = registerPdfTextLayer(fresh, end);
  })().catch((e) => !cancelled && console.error('draw page', page.pageNumber, e));
  return () => {
    cancelled = true;
    clearTimeout(timer);
    unregister?.();
    task.cancel();
    textLayer?.cancel();
    if (!mounted) canvas.width = canvas.height = 0;
  };
}

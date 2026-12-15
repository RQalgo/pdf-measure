// Draws a page, or a part of it, into a canvas with PDF.js. Cancellable, and never throws for a
// cancelled render.
//
// Page space rule (docs/ARCHITECTURE.md): the PDF.js viewport at `scale` has the same origin and
// orientation as page space, so a canvas pixel (px, py) shows page point ((px + origin.x) / s, (py + origin.y) / s)
// where s = scale * pixelRatio.
//
// Dense drawings: PDF.js walks every operation on every render, even those far off screen. A render
// with `record: true` also records where each operation draws; once that has finished, later renders
// with `cull: true` skip the operations that cannot touch the canvas. See `cullFilter`.

import { cullBounds } from '../view/regions.js';

/** Recorded operation boxes by page: { boxes, slack, extent } (slack: the recording's rounding error in points; extent: widest stroke reach, found on first use). */
const recordings = new WeakMap();

/** Whether `pdfPage` has a finished recording, so that `cull` works. */
export function hasRecording(pdfPage) {
  return recordings.has(pdfPage);
}

// PDF.js operation numbers (vendor/pdfjs `OPS`; a test checks they still match).
export const OP = {
  setLineWidth: 2, setMiterLimit: 5, setGState: 9, save: 10, restore: 11, transform: 12,
  stroke: 20, closeStroke: 21, fill: 22, eoFill: 23, fillStroke: 24, eoFillStroke: 25, closeFillStroke: 26, closeEOFillStroke: 27,
  clip: 29, eoClip: 30, shadingFill: 62, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, beginGroup: 76, endGroup: 77,
  beginAnnotation: 80, endAnnotation: 81, paintImageXObject: 85, paintInlineImageXObject: 86, constructPath: 91,
};
const PAINT_PATH = new Set([OP.stroke, OP.closeStroke, OP.fill, OP.eoFill, OP.fillStroke, OP.eoFillStroke, OP.closeFillStroke, OP.closeEOFillStroke]);
const STROKING = new Set([OP.stroke, OP.closeStroke, OP.fillStroke, OP.eoFillStroke, OP.closeFillStroke, OP.closeEOFillStroke]);

/**
 * Whether the operation at `index` may be skipped. Only operations that paint and change no state are:
 * path painting, shading fills and images. Everything else (transforms, colours, clips, blend modes, soft
 * masks, groups, annotations, text, image masks) always runs, because later drawing depends on it and
 * PDF.js's recorded boxes do not cover all of those dependencies. In doubt, an operation is not skipped.
 * @param {{ fnArray: ArrayLike<number>, argsArray: any[] }} list
 */
export function mayBeSkipped(list, index) {
  const fn = list.fnArray[index];
  if (fn === OP.constructPath) {
    const args = list.argsArray[index];
    if (!args || !PAINT_PATH.has(args[0])) return false; // a path that only sets a clip is state
    const before = index > 0 ? list.fnArray[index - 1] : 0;
    return before !== OP.clip && before !== OP.eoClip; // `W f` clips as it fills
  }
  return fn === OP.shadingFill || fn === OP.paintImageXObject || fn === OP.paintInlineImageXObject;
}

const scaleOf = (m) => (Array.isArray(m) || ArrayBuffer.isView(m) ? Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])) : 1);

/**
 * The most any stroke in the operator list can reach beyond its path, in user space units: half the line
 * width times the zoom of the transform it is drawn under, times the mitre limit (or the square cap's
 * diagonal). PDF.js's recorded boxes include only part of that. Returns Infinity if the list cannot be read.
 */
export function strokeExtent(list) {
  try {
    const { fnArray, argsArray } = list;
    let lineWidth = 1;
    let miter = 10;
    let zoom = 1;
    let extent = 0;
    const stack = [];
    const push = () => stack.push([lineWidth, miter, zoom]);
    const pop = () => { if (stack.length) [lineWidth, miter, zoom] = stack.pop(); };
    for (let i = 0; i < fnArray.length; i++) {
      const args = argsArray[i];
      switch (fnArray[i]) {
        case OP.save: case OP.beginGroup: push(); break;
        case OP.restore: case OP.endGroup: pop(); break;
        case OP.paintFormXObjectBegin: push(); zoom *= scaleOf(args && args[0]); break;
        case OP.paintFormXObjectEnd: pop(); break;
        case OP.beginAnnotation: push(); zoom = scaleOf(args && args[2]) * scaleOf(args && args[3]); break;
        case OP.endAnnotation: pop(); break;
        case OP.transform: zoom *= scaleOf(args); break;
        case OP.setLineWidth: lineWidth = args[0]; break;
        case OP.setMiterLimit: miter = args[0]; break;
        case OP.setGState:
          for (const [key, value] of args[0]) {
            if (key === 'LW') lineWidth = value;
            else if (key === 'ML') miter = value;
          }
          break;
        case OP.constructPath:
          if (STROKING.has(args[0])) extent = Math.max(extent, (lineWidth * zoom * Math.max(miter, Math.SQRT2)) / 2);
          break;
        default:
      }
    }
    return Number.isFinite(extent) ? extent : Infinity;
  } catch {
    return Infinity;
  }
}

/**
 * Operations filter for PDF.js: skips painting operations whose recorded box misses `getBounds(list)`.
 * @param {{ isEmpty(i: number): boolean, minX(i: number): number, maxX(i: number): number, minY(i: number): number, maxY(i: number): number }} boxes
 * @param {(list: any) => { minX: number, minY: number, maxX: number, maxY: number }} getBounds asked once, with the operator list
 */
export function cullFilter(boxes, getBounds) {
  let bounds = null;
  return (index, list) => {
    if (!mayBeSkipped(list, index)) return true;
    bounds ??= getBounds(list);
    return !boxes.isEmpty(index)
      && boxes.minX(index) <= bounds.maxX && boxes.maxX(index) >= bounds.minX
      && boxes.minY(index) <= bounds.maxY && boxes.maxY(index) >= bounds.minY;
  };
}

/**
 * @param {import('pdfjs-dist').PDFPageProxy} pdfPage
 * @param {HTMLCanvasElement | OffscreenCanvas} canvas
 * @param {{ scale: number, pixelRatio?: number,
 *           origin?: { x: number, y: number }, size?: { width: number, height: number },
 *           background?: string | null, record?: boolean, cull?: boolean }} opts
 *   `scale` CSS pixels per point. Without `size` the canvas holds the whole page. With it, the canvas is
 *   that many pixels and its top-left pixel is at `origin` (pixels from the page's top-left at this scale).
 *   `background` fills the canvas first (PDF.js leaves paper transparent). `record` records operation boxes
 *   (only worthwhile for a whole-page render). `cull` skips operations outside the canvas when a recording exists.
 * @returns {{ promise: Promise<{ cancelled: boolean, culled: boolean }>, cancel: () => void }}
 */
export function renderPage(pdfPage, canvas, { scale, pixelRatio = 1, origin = null, size = null, background = null, record = false, cull = false }) {
  const s = scale * pixelRatio;
  const viewport = pdfPage.getViewport({ scale: s });
  if (size) {
    canvas.width = size.width;
    canvas.height = size.height;
  } else {
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
  }
  const ox = origin ? origin.x : 0;
  const oy = origin ? origin.y : 0;

  let operationsFilter;
  const recording = cull ? recordings.get(pdfPage) : null;
  if (recording) {
    const page = pdfPage.getViewport({ scale: 1 });
    const rect = { x: ox / s, y: oy / s, width: canvas.width / s, height: canvas.height / s };
    const covers = rect.x <= 0 && rect.y <= 0 && rect.x + rect.width >= page.width && rect.y + rect.height >= page.height;
    if (!covers) {
      operationsFilter = cullFilter(recording.boxes, (list) => {
        recording.extent ??= strokeExtent(list);
        // A stroke can reach past its box by its real extent; strokes thinner than a pixel are drawn one pixel wide.
        const pad = 2 / s + recording.slack + recording.extent * (pdfPage.userUnit || 1);
        return cullBounds(rect, page.width, page.height, pad);
      });
    }
  }

  let cancelled = false;
  const task = pdfPage.render({
    canvas,
    canvasContext: canvas.getContext('2d'),
    viewport,
    transform: ox || oy ? [1, 0, 0, 1, -ox, -oy] : undefined,
    background: background ?? undefined,
    recordOperations: record && !recordings.has(pdfPage),
    operationsFilter,
  });
  const promise = task.promise.then(
    () => {
      if (record && !recordings.has(pdfPage) && pdfPage.recordedBBoxes) {
        // Boxes are fractions of the canvas; a pixel of rounding either way, plus a pixel of anti-aliasing.
        recordings.set(pdfPage, { boxes: pdfPage.recordedBBoxes, slack: 2 / s, extent: null });
      }
      return { cancelled: false, culled: !!operationsFilter };
    },
    (err) => {
      // A recording that stopped half way is incomplete; make PDF.js start a new one next time.
      if (record && !recordings.has(pdfPage)) pdfPage.recordedBBoxes = null;
      if (cancelled || (err && err.name === 'RenderingCancelledException')) return { cancelled: true, culled: false };
      throw err;
    },
  );
  return {
    promise,
    cancel() {
      cancelled = true;
      task.cancel();
    },
  };
}

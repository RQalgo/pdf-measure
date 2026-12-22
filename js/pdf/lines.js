// Line extraction: turns a PDF.js operator list into straight segments in page space.
//
// Output of `extract` is a Float32Array of x1, y1, x2, y2 per segment, in page points (origin top left,
// y down, after rotation, crop box and UserUnit, the same space as `page.getViewport({ scale: 1 })`).
//
// What is included
// - Stroked paths: every edge of every subpath.
// - Filled paths: every edge, except that a long thin filled box (a line drawn as a rectangle) is reduced to
//   its centreline. Thin means a short side of at most THIN_MAX_PT and a long side at least THIN_ASPECT times longer.
// - Curves are flattened to chords (tolerance FLATNESS_PT). Interior chord ends are not real corners; the snap
//   index ignores a joint with a turn under 20 degrees when it offers 'end' points.
// Skipped: clip paths and endPath-only paths, strokes or fills that PDF.js marked transparent, content in a
// hidden optional-content layer, zero-length segments and segments completely off the page.
// Dashes drawn as separate segments are merged afterwards by `cleanSegments` (lines-clean.js), which runs in a worker.
//
// Work is done in slices of about SLICE_MS so the page stays responsive. `extract` keeps no copy of the operator
// list, but PDF.js keeps one in the page it came from until that page is cleaned up, so the caller should pass a page of a
// short-lived document (lines-reader.js) and destroy it afterwards.

import { cleanSegments } from './lines-clean.js';

// Operator numbers of PDF.js 6.5.438 (`pdfjs.OPS`); a test compares them with the library.
export const OP = {
  setLineWidth: 2, setGState: 9, save: 10, restore: 11, transform: 12,
  stroke: 20, closeStroke: 21, fill: 22, eoFill: 23, fillStroke: 24, eoFillStroke: 25, closeFillStroke: 26, closeEOFillStroke: 27,
  endPath: 28,
  setStrokeColorSpace: 50, setFillColorSpace: 51, setStrokeColor: 52, setStrokeColorN: 53, setFillColor: 54, setFillColorN: 55,
  setStrokeGray: 56, setFillGray: 57, setStrokeRGBColor: 58, setFillRGBColor: 59, setStrokeCMYKColor: 60, setFillCMYKColor: 61,
  beginMarkedContent: 69, beginMarkedContentProps: 70, endMarkedContent: 71,
  paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, beginGroup: 76, endGroup: 77,
  beginAnnotation: 80, endAnnotation: 81,
  constructPath: 91, setStrokeTransparent: 92, setFillTransparent: 93,
};
// Path data codes inside a constructPath (PDF.js `DrawOPS`): moveTo 0, lineTo 1 (x y), curveTo 2 (6 numbers),
// quadraticCurveTo 3 (4 numbers), closePath 4.
const MOVE = 0, LINE = 1, CURVE = 2, QUAD = 3, CLOSE = 4;

const STROKE_OPS = new Set([OP.stroke, OP.closeStroke, OP.fillStroke, OP.eoFillStroke, OP.closeFillStroke, OP.closeEOFillStroke]);
const FILL_OPS = new Set([OP.fill, OP.eoFill, OP.fillStroke, OP.eoFillStroke, OP.closeFillStroke, OP.closeEOFillStroke]);
const CLOSING_OPS = new Set([OP.closeStroke, OP.closeFillStroke, OP.closeEOFillStroke]);
const STROKE_COLOR_OPS = new Set([OP.setStrokeColorSpace, OP.setStrokeColor, OP.setStrokeColorN, OP.setStrokeGray, OP.setStrokeRGBColor, OP.setStrokeCMYKColor]);
const FILL_COLOR_OPS = new Set([OP.setFillColorSpace, OP.setFillColor, OP.setFillColorN, OP.setFillGray, OP.setFillRGBColor, OP.setFillCMYKColor]);

const THIN_MAX_PT = 3;
const THIN_ASPECT = 4;
const FLATNESS_PT = 0.15;
const MAX_CURVE_PIECES = 24;
const MIN_LENGTH_PT = 0.01;
const PAGE_MARGIN_PT = 2;
const SLICE_MS = 8;
const CHECK_EVERY = 128;

const yieldToBrowser = () => new Promise((resolve) => {
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    channel.port1.close();
    resolve();
  };
  channel.port2.postMessage(0);
});

const abortError = () => new DOMException('Line extraction was cancelled', 'AbortError');

/** "#rrggbb" as a number; anything else (a pattern) counts as black. */
const colourNumber = (value) => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? parseInt(value.slice(1), 16) : 0);

/** Keeps how each line was drawn, for reading pipe sizes: x1, y1, x2, y2, drawn width (page points) and colour (0xrrggbb). */
export function createStyledLines() {
  let data = new Float32Array(6 << 14);
  let used = 0;
  return {
    add(ax, ay, bx, by, width, colour) {
      if (used + 6 > data.length) {
        const bigger = new Float32Array(data.length * 2);
        bigger.set(data);
        data = bigger;
      }
      data[used] = ax; data[used + 1] = ay; data[used + 2] = bx; data[used + 3] = by; data[used + 4] = width; data[used + 5] = colour;
      used += 6;
    },
    finish: () => data.slice(0, used),
  };
}

/**
 * Reads segments out of an operator list.
 * @param {{ fnArray: ArrayLike<number>, argsArray: any[] }} list
 * @param {{ transform: number[], width: number, height: number, isVisible?: (props: any) => boolean,
 *           signal?: AbortSignal, sliceMs?: number, styled?: ReturnType<typeof createStyledLines> }} opts `styled` also gets every
 *   segment with its width and colour. transform = initial viewport matrix (user space to page space)
 * @returns {Promise<Float32Array>}
 */
export async function interpret(list, { transform, width, height, isVisible = () => true, signal, sliceMs = SLICE_MS, styled }) {
  const { fnArray, argsArray } = list;
  let out = new Float32Array(1 << 16);
  let count = 0;

  const x0 = -PAGE_MARGIN_PT, y0 = -PAGE_MARGIN_PT, x1 = width + PAGE_MARGIN_PT, y1 = height + PAGE_MARGIN_PT;
  function emit(ax, ay, bx, by, boxWidth) {
    const dx = bx - ax, dy = by - ay;
    if (!(dx * dx + dy * dy >= MIN_LENGTH_PT * MIN_LENGTH_PT)) return; // also drops NaN
    if ((ax < x0 && bx < x0) || (ax > x1 && bx > x1) || (ay < y0 && by < y0) || (ay > y1 && by > y1)) return;
    if (count * 4 + 4 > out.length) {
      const bigger = new Float32Array(out.length * 2);
      bigger.set(out);
      out = bigger;
    }
    const o = count * 4;
    out[o] = ax; out[o + 1] = ay; out[o + 2] = bx; out[o + 3] = by;
    count += 1;
    if (styled) styled.add(ax, ay, bx, by, boxWidth ?? drawWidth, drawColour);
  }

  // Graphics state: current matrix and whether stroking and filling are visible. Saved on a stack.
  let m = Float64Array.from(transform);
  let strokeVisible = true, fillVisible = true;
  let lineWidth = 1, strokeColour = 0, fillColour = 0;
  let drawWidth = 0, drawColour = 0; // of the path being read
  const base = Float64Array.from(transform);
  /** @type {Array<{ m: Float64Array, s: boolean, f: boolean, w: number, sc: number, fc: number }>} */
  const stack = [];
  const push = () => stack.push({ m, s: strokeVisible, f: fillVisible, w: lineWidth, sc: strokeColour, fc: fillColour });
  const pop = () => {
    const top = stack.pop();
    if (top) ({ m, s: strokeVisible, f: fillVisible, w: lineWidth, sc: strokeColour, fc: fillColour } = top);
  };
  // m' = [a b c d e f] x m: the new matrix is applied first, then the old one.
  const concat = (n) => {
    const r = new Float64Array(6);
    r[0] = n[0] * m[0] + n[1] * m[2];
    r[1] = n[0] * m[1] + n[1] * m[3];
    r[2] = n[2] * m[0] + n[3] * m[2];
    r[3] = n[2] * m[1] + n[3] * m[3];
    r[4] = n[4] * m[0] + n[5] * m[2] + m[4];
    r[5] = n[4] * m[1] + n[5] * m[3] + m[5];
    m = r;
  };

  // Optional content and marked content nesting: one flag per open marked-content sequence.
  const marked = [];
  let hidden = 0;

  // Subpath being collected (page space).
  let sub = new Float64Array(256);
  let subLen = 0; // numbers, so vertices = subLen / 2
  let subCurve = false;
  let subClosed = false;
  const addVertex = (x, y) => {
    if (subLen + 2 > sub.length) {
      const bigger = new Float64Array(sub.length * 2);
      bigger.set(sub);
      sub = bigger;
    }
    sub[subLen++] = x;
    sub[subLen++] = y;
  };

  function finishSubpath(stroke, fill, closeAll) {
    const n = subLen / 2;
    if (n >= 2) {
      const closed = subClosed || closeAll || (fill && !stroke);
      if (fill && !subCurve && thinBoxCentreline(sub, n, closed, emit)) {
        // a filled thin box is its centreline
      } else if (stroke || fill) {
        for (let i = 1; i < n; i++) emit(sub[2 * i - 2], sub[2 * i - 1], sub[2 * i], sub[2 * i + 1]);
        if ((subClosed || closeAll || fill) && n > 2) emit(sub[2 * n - 2], sub[2 * n - 1], sub[0], sub[1]);
      }
    }
    subLen = 0;
    subCurve = false;
    subClosed = false;
  }

  function flattenCubic(ax, ay, bx, by, cx, cy, dx, dy) {
    // Largest distance of the control points from the chord decides the number of pieces.
    const ex = dx - ax, ey = dy - ay;
    const chord = Math.hypot(ex, ey);
    const dev = (px, py) => (chord > 1e-9 ? Math.abs((px - ax) * ey - (py - ay) * ex) / chord : Math.hypot(px - ax, py - ay));
    const d = Math.max(dev(bx, by), dev(cx, cy));
    const pieces = Math.max(1, Math.min(MAX_CURVE_PIECES, Math.ceil(Math.sqrt((0.75 * d) / FLATNESS_PT))));
    for (let i = 1; i < pieces; i++) {
      const t = i / pieces, u = 1 - t;
      const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
      addVertex(w0 * ax + w1 * bx + w2 * cx + w3 * dx, w0 * ay + w1 * by + w2 * cy + w3 * dy);
    }
    addVertex(dx, dy);
    subCurve = true;
  }

  function path(data, paintOp) {
    const stroke = STROKE_OPS.has(paintOp) && strokeVisible;
    const fill = FILL_OPS.has(paintOp) && fillVisible;
    if (!stroke && !fill) return;
    const closeAll = CLOSING_OPS.has(paintOp);
    const a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5];
    drawWidth = stroke ? lineWidth * Math.sqrt(Math.abs(a * d - b * c)) : 0;
    drawColour = stroke ? strokeColour : fillColour;
    let cx = 0, cy = 0, sx = 0, sy = 0; // current point and subpath start, page space
    subLen = 0; subCurve = false; subClosed = false;
    for (let i = 0; i < data.length;) {
      const code = data[i];
      if (code === MOVE) {
        finishSubpath(stroke, fill, closeAll);
        const x = data[i + 1], y = data[i + 2];
        cx = sx = a * x + c * y + e;
        cy = sy = b * x + d * y + f;
        addVertex(cx, cy);
        i += 3;
      } else if (code === LINE) {
        if (subClosed) { // drawing on after a close starts a new subpath at the old start point
          finishSubpath(stroke, fill, closeAll);
          addVertex(sx, sy);
        }
        const x = data[i + 1], y = data[i + 2];
        cx = a * x + c * y + e;
        cy = b * x + d * y + f;
        addVertex(cx, cy);
        i += 3;
      } else if (code === CURVE) {
        if (subClosed) {
          finishSubpath(stroke, fill, closeAll);
          addVertex(sx, sy);
        }
        const x1 = a * data[i + 1] + c * data[i + 2] + e, y1 = b * data[i + 1] + d * data[i + 2] + f;
        const x2 = a * data[i + 3] + c * data[i + 4] + e, y2 = b * data[i + 3] + d * data[i + 4] + f;
        const x3 = a * data[i + 5] + c * data[i + 6] + e, y3 = b * data[i + 5] + d * data[i + 6] + f;
        flattenCubic(cx, cy, x1, y1, x2, y2, x3, y3);
        cx = x3; cy = y3;
        i += 7;
      } else if (code === QUAD) {
        if (subClosed) {
          finishSubpath(stroke, fill, closeAll);
          addVertex(sx, sy);
        }
        const qx = a * data[i + 1] + c * data[i + 2] + e, qy = b * data[i + 1] + d * data[i + 2] + f;
        const x3 = a * data[i + 3] + c * data[i + 4] + e, y3 = b * data[i + 3] + d * data[i + 4] + f;
        flattenCubic(cx, cy, cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy), x3 + (2 / 3) * (qx - x3), y3 + (2 / 3) * (qy - y3), x3, y3);
        cx = x3; cy = y3;
        i += 5;
      } else if (code === CLOSE) {
        subClosed = true;
        cx = sx; cy = sy;
        i += 1;
      } else {
        return; // unknown code: the data cannot be read any further
      }
    }
    finishSubpath(stroke, fill, closeAll);
  }

  let sliceStart = performance.now();
  for (let i = 0; i < fnArray.length; i++) {
    if (i % CHECK_EVERY === 0 && performance.now() - sliceStart > sliceMs) {
      if (signal && signal.aborted) throw abortError();
      await yieldToBrowser();
      if (signal && signal.aborted) throw abortError();
      sliceStart = performance.now();
    }
    const fn = fnArray[i];
    switch (fn) {
      case OP.constructPath: {
        if (hidden) break;
        const args = argsArray[i];
        const data = args && args[1] && args[1][0];
        if (data) path(data, args[0]);
        break;
      }
      case OP.setLineWidth: lineWidth = argsArray[i][0]; break;
      case OP.setGState:
        for (const [key, value] of argsArray[i][0]) if (key === 'LW') lineWidth = value;
        break;
      case OP.save: push(); break;
      case OP.restore: pop(); break;
      case OP.transform: concat(argsArray[i]); break;
      case OP.paintFormXObjectBegin: {
        push();
        const matrix = argsArray[i] && argsArray[i][0];
        if (matrix) concat(matrix);
        break;
      }
      case OP.beginGroup: push(); break;
      case OP.paintFormXObjectEnd:
      case OP.endGroup: pop(); break;
      case OP.beginAnnotation: {
        push();
        m = Float64Array.from(base);
        const [, , t, mx] = argsArray[i];
        if (t) concat(t);
        if (mx) concat(mx);
        break;
      }
      case OP.endAnnotation: pop(); break;
      case OP.setStrokeTransparent: strokeVisible = false; break;
      case OP.setFillTransparent: fillVisible = false; break;
      case OP.beginMarkedContent:
        marked.push(true);
        break;
      case OP.beginMarkedContentProps: {
        const args = argsArray[i];
        let visible = true;
        if (args && args[0] === 'OC' && args[1]) {
          try { visible = !!isVisible(args[1]); } catch { visible = true; }
        }
        marked.push(visible);
        if (!visible) hidden += 1;
        break;
      }
      case OP.endMarkedContent:
        if (marked.length && marked.pop() === false) hidden -= 1;
        break;
      default:
        if (STROKE_COLOR_OPS.has(fn)) {
          strokeVisible = true;
          strokeColour = colourNumber(argsArray[i]?.[0]);
        } else if (FILL_COLOR_OPS.has(fn)) {
          fillVisible = true;
          fillColour = colourNumber(argsArray[i]?.[0]);
        }
    }
  }
  return out.slice(0, count * 4);
}

/**
 * If the closed subpath is a long thin rectangle, emits its centreline and returns true.
 * @param {Float64Array} v vertices x, y, x, y ...
 * @param {number} n vertex count
 * @param {boolean} closed
 * @param {(ax: number, ay: number, bx: number, by: number) => void} emit
 */
export function thinBoxCentreline(v, n, closed, emit) {
  if (!closed) return false;
  if (n === 5 && Math.hypot(v[8] - v[0], v[9] - v[1]) < 1e-6) n = 4;
  if (n !== 4) return false;
  const abx = v[2] - v[0], aby = v[3] - v[1];
  const bcx = v[4] - v[2], bcy = v[5] - v[3];
  const a = Math.hypot(abx, aby), b = Math.hypot(bcx, bcy);
  if (a < 1e-9 || b < 1e-9) return false;
  // Rectangle: right angle at B and D equals A + C - B.
  if (Math.abs(abx * bcx + aby * bcy) > 0.02 * a * b) return false;
  const tol = 0.02 * Math.max(a, b) + 1e-6;
  if (Math.abs(v[0] + v[4] - v[2] - v[6]) > tol || Math.abs(v[1] + v[5] - v[3] - v[7]) > tol) return false;
  const short = Math.min(a, b), long = Math.max(a, b);
  if (short > THIN_MAX_PT || long < THIN_ASPECT * short) return false;
  if (a <= b) emit((v[0] + v[2]) / 2, (v[1] + v[3]) / 2, (v[6] + v[4]) / 2, (v[7] + v[5]) / 2, short);
  else emit((v[2] + v[4]) / 2, (v[3] + v[5]) / 2, (v[0] + v[6]) / 2, (v[1] + v[7]) / 2, short);
  return true;
}

let worker = null;
let nextJob = 1;
const jobs = new Map();

/** Runs `cleanSegments` in a module worker; falls back to the calling thread where workers do not exist (Node tests). */
function clean(segments, signal) {
  if (typeof Worker === 'undefined') return Promise.resolve(cleanSegments(segments));
  if (!worker) {
    worker = new Worker(new URL('./lines-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (ev) => {
      const job = jobs.get(ev.data.id);
      if (!job) return;
      jobs.delete(ev.data.id);
      if (ev.data.error) job.reject(new Error(ev.data.error));
      else job.resolve(ev.data.segments);
    };
    worker.onerror = (ev) => {
      for (const job of jobs.values()) job.reject(new Error(ev.message || 'Line worker failed'));
      jobs.clear();
      worker.terminate();
      worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    const id = nextJob++;
    jobs.set(id, { resolve, reject });
    const w = worker;
    const onAbort = () => {
      if (jobs.delete(id)) reject(abortError());
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    w.postMessage({ id, segments }, [segments.buffer]);
  });
}

/**
 * Gets the straight line segments of a page.
 * @param {import('pdfjs-dist').PDFPageProxy} page
 * @param {{ signal?: AbortSignal, optionalContent?: any }} [opts] `optionalContent` is the document's
 *   optional content config (`pdf.getOptionalContentConfig()`), or a promise for it; layers it hides are skipped.
 *   `styled` (from `createStyledLines`) also collects every segment with the width and colour it is drawn with
 * @returns {Promise<Float32Array>} x1, y1, x2, y2 per segment, page space
 */
export async function extract(page, { signal, optionalContent, styled } = {}) {
  const view = page.getViewport({ scale: 1 });
  const config = optionalContent ? await optionalContent : null;
  if (signal && signal.aborted) throw abortError();
  const list = await page.getOperatorList();
  if (signal && signal.aborted) throw abortError();
  const raw = await interpret(list, {
    transform: view.transform,
    width: view.width,
    height: view.height,
    isVisible: config && typeof config.isVisible === 'function' ? (props) => config.isVisible(props) : undefined,
    signal,
    styled,
  });
  if (signal && signal.aborted) throw abortError();
  return clean(raw, signal);
}

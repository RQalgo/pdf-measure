// Pure geometry for the stage's two pictures: which part of the page the sharp picture covers, how big
// each canvas may be, and when a picture no longer fits the view. No DOM, so it is unit tested in Node.
//
// Units: "device pixels" are screen pixels (CSS pixels times devicePixelRatio), measured from the
// stage's top-left corner. "Page points" are page space. A picture's `rect` is always in page points.

export const MAX_CANVAS_AREA = 16e6; // pixels per canvas
export const MAX_CANVAS_SIDE = 8192;
export const BASE_MAX_SIDE = 2048; // the whole-page picture: longest side ...
export const BASE_MAX_AREA = 4e6; // ... and area
export const DETAIL_MARGIN = 0.5; // sharp picture reaches this much of the view past each edge
export const SCALE_TOLERANCE = 2e-4; // relative zoom change that still counts as "the same zoom"

/**
 * Size of the whole-page picture: the page at a moderate resolution, within the base limits.
 * @returns {{ scale: number, width: number, height: number }} scale is canvas pixels per point
 */
export function baseSize(pageW, pageH, { maxSide = BASE_MAX_SIDE, maxArea = BASE_MAX_AREA } = {}) {
  const scale = Math.min(maxSide / Math.max(pageW, pageH), Math.sqrt(maxArea / (pageW * pageH)));
  return { scale, width: Math.max(1, Math.ceil(pageW * scale)), height: Math.max(1, Math.ceil(pageH * scale)) };
}

/**
 * Largest density (canvas pixels per device pixel, at most 1) at which a region of `w` by `h` device
 * pixels fits one canvas.
 */
export function canvasDensity(w, h, { maxArea = MAX_CANVAS_AREA, maxSide = MAX_CANVAS_SIDE } = {}) {
  return Math.min(1, maxSide / Math.max(w, h), Math.sqrt(maxArea / (w * h)));
}

/**
 * Chooses the part of the page the sharp picture covers: the view plus a margin, cut to the page and
 * to the canvas limits. The region sits on whole device pixels, so drawing it and showing it at the same
 * zoom needs no resampling.
 *
 * @param {{ stageW: number, stageH: number, tx: number, ty: number, scale: number, pixelRatio: number,
 *           pageW: number, pageH: number, originX?: number, originY?: number,
 *           margin?: number, maxArea?: number, maxSide?: number }} v
 *   stage size in CSS pixels, screen = page * scale + (tx, ty) in CSS pixels. `originX`, `originY`: where the
 *   stage's corner sits on the screen in device pixels. When that is not a whole number (125% display scaling),
 *   the box is put on whole *screen* pixels, so its coordinates here are whole numbers minus that fraction.
 * @returns {null | { x0: number, y0: number, x1: number, y1: number, density: number,
 *                    width: number, height: number, rect: Rect, margin: number }}
 *   device pixel box, canvas size, and the page rectangle the canvas shows; null if no page is in view
 */
export function chooseDetailRegion(v) {
  const { stageW, stageH, tx, ty, scale, pixelRatio: pr, pageW, pageH } = v;
  const maxArea = v.maxArea ?? MAX_CANVAS_AREA;
  const maxSide = v.maxSide ?? MAX_CANVAS_SIDE;
  const ox = v.originX ?? 0;
  const oy = v.originY ?? 0;
  const dev = scale * pr; // device pixels per point
  const page = { x0: tx * pr, y0: ty * pr, x1: tx * pr + pageW * dev, y1: ty * pr + pageH * dev };
  const view = { x0: 0, y0: 0, x1: stageW * pr, y1: stageH * pr };
  const box = (m) => ({
    // Inward at the page edge, so no sliver of picture sticks out past the paper.
    x0: Math.ceil(Math.max(view.x0 - m * stageW * pr, page.x0) + ox) - ox,
    y0: Math.ceil(Math.max(view.y0 - m * stageH * pr, page.y0) + oy) - oy,
    x1: Math.floor(Math.min(view.x1 + m * stageW * pr, page.x1) + ox) - ox,
    y1: Math.floor(Math.min(view.y1 + m * stageH * pr, page.y1) + oy) - oy,
  });
  let margin = v.margin ?? DETAIL_MARGIN;
  let b = box(margin);
  // Shrink the margin until the picture fits one canvas at full density.
  while (margin > 0.01 && (b.x1 - b.x0 > maxSide || b.y1 - b.y0 > maxSide || (b.x1 - b.x0) * (b.y1 - b.y0) > maxArea)) {
    margin /= 2;
    b = box(margin);
  }
  if (margin <= 0.01) {
    margin = 0;
    b = box(0);
  }
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  if (!(w > 0 && h > 0)) return null;
  const density = canvasDensity(w, h, { maxArea, maxSide });
  const width = Math.max(1, Math.floor(w * density));
  const height = Math.max(1, Math.floor(h * density));
  const rect = {
    x: (b.x0 - tx * pr) / dev,
    y: (b.y0 - ty * pr) / dev,
    width: width / (dev * density),
    height: height / (dev * density),
  };
  return { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, density, width, height, rect, margin };
}

/**
 * Whether a sharp picture still serves the view: same zoom, same pixel ratio, and it covers every
 * part of the page that is on screen. Moving inside the margin is fine.
 *
 * @param {{ rect: Rect, scale: number, pixelRatio: number } | null} detail the picture (scale: CSS px per point it was drawn at)
 * @param {{ scale: number, pixelRatio: number, visible: Rect, pageW: number, pageH: number }} view
 */
export function detailServes(detail, view) {
  if (!detail) return false;
  if (detail.pixelRatio !== view.pixelRatio) return false;
  if (Math.abs(view.scale / detail.scale - 1) > SCALE_TOLERANCE) return false;
  const tol = 1.5 / (view.scale * view.pixelRatio); // a device pixel and a half lost to rounding
  const need = {
    x0: Math.max(view.visible.x, 0),
    y0: Math.max(view.visible.y, 0),
    x1: Math.min(view.visible.x + view.visible.width, view.pageW),
    y1: Math.min(view.visible.y + view.visible.height, view.pageH),
  };
  if (need.x1 <= need.x0 || need.y1 <= need.y0) return true; // no page on screen, nothing to draw
  const r = detail.rect;
  return r.x <= need.x0 + tol && r.y <= need.y0 + tol && r.x + r.width >= need.x1 - tol && r.y + r.height >= need.y1 - tol;
}

/**
 * Operations filter bounds: the page rectangle a canvas shows, as fractions of the page, grown by `pad`
 * points. Recorded boxes are fractions of the page too.
 * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
 */
export function cullBounds(rect, pageW, pageH, pad) {
  return {
    minX: (rect.x - pad) / pageW,
    minY: (rect.y - pad) / pageH,
    maxX: (rect.x + rect.width + pad) / pageW,
    maxY: (rect.y + rect.height + pad) / pageH,
  };
}

/**
 * @typedef {{ x: number, y: number, width: number, height: number }} Rect
 */

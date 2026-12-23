// Zoom and pan state, and the one place that converts between page space (points) and screen space
// (CSS pixels relative to the stage's top-left corner). Pure logic: no DOM.
//
// screen = page * scale + (tx, ty)

import { createEmitter } from '../core/emitter.js';

const FIT_MARGIN = 24; // px of empty space around a fitted page
const MIN_VISIBLE = 80; // px of the page that must stay on screen when panning
const MIN_ZOOM_OF_FIT = 0.25; // you can zoom out to a quarter of the fitted size
const MAX_ZOOM_OF_FIT = 64; // and in to 64 times it ...
const MAX_SCALE_FLOOR = 16; // ... but never less than 16 px per point
const MAX_SCALE_CEIL = 128; // and never more than 128 px per point

/**
 * @typedef {{ x: number, y: number }} Pt
 * @typedef {{ x: number, y: number, width: number, height: number }} Rect
 */

export function createViewport() {
  const emitter = createEmitter();
  let scale = 1;
  let tx = 0;
  let ty = 0;
  let stageW = 0;
  let stageH = 0;
  let pageW = 0;
  let pageH = 0;
  let fitted = true; // true until the user zooms or pans; then a resize keeps the centre instead

  /** Scale at which the whole page fits the stage, margin included. */
  function fitScale() {
    if (!(pageW > 0 && pageH > 0 && stageW > 0 && stageH > 0)) return 1;
    const w = Math.max(stageW - 2 * FIT_MARGIN, 1);
    const h = Math.max(stageH - 2 * FIT_MARGIN, 1);
    return Math.min(w / pageW, h / pageH);
  }
  const minScale = () => fitScale() * MIN_ZOOM_OF_FIT;
  const maxScale = () => Math.min(Math.max(fitScale() * MAX_ZOOM_OF_FIT, MAX_SCALE_FLOOR), MAX_SCALE_CEIL);
  const clampScale = (s) => Math.min(Math.max(s, minScale()), maxScale());

  /** Keeps at least part of the page on screen. */
  function clampPan() {
    if (!(pageW > 0 && stageW > 0)) return;
    const w = pageW * scale;
    const h = pageH * scale;
    const keepX = Math.min(MIN_VISIBLE, w, stageW);
    const keepY = Math.min(MIN_VISIBLE, h, stageH);
    tx = Math.min(Math.max(tx, keepX - w), stageW - keepX);
    ty = Math.min(Math.max(ty, keepY - h), stageH - keepY);
  }

  const emit = (reason) => emitter.emit('change', { scale, tx, ty, reason });

  /** `left`: px at the left of the stage that something else covers. */
  function applyRect(rect, margin, left = 0) {
    const w = Math.max(stageW - left - 2 * margin, 1);
    const h = Math.max(stageH - 2 * margin, 1);
    scale = clampScale(Math.min(w / rect.width, h / rect.height));
    tx = (left + stageW - rect.width * scale) / 2 - rect.x * scale;
    ty = (stageH - rect.height * scale) / 2 - rect.y * scale;
    clampPan();
  }

  const vp = {
    get scale() { return scale; },
    get tx() { return tx; },
    get ty() { return ty; },
    get stageWidth() { return stageW; },
    get stageHeight() { return stageH; },
    get pageWidth() { return pageW; },
    get pageHeight() { return pageH; },
    get minScale() { return minScale(); },
    get maxScale() { return maxScale(); },
    get fitScale() { return fitScale(); },
    /** True while the view is exactly "whole page fitted". */
    get isFitted() { return fitted; },

    /** @param {Pt} pt page space @returns {Pt} */
    toScreen(pt) {
      return { x: pt.x * scale + tx, y: pt.y * scale + ty };
    },
    /** @param {Pt} pt screen space @returns {Pt} */
    toPage(pt) {
      return { x: (pt.x - tx) / scale, y: (pt.y - ty) / scale };
    },

    /** The part of the page that is on screen, in page space (may extend past the page edges). @returns {Rect} */
    visibleRect() {
      return { x: -tx / scale, y: -ty / scale, width: stageW / scale, height: stageH / scale };
    },

    /** Tells the viewport how big the stage is. Keeps a fitted page fitted, otherwise keeps the centre still. */
    setStageSize(width, height) {
      if (width === stageW && height === stageH) return;
      const centre = stageW > 0 && pageW > 0 ? vp.toPage({ x: stageW / 2, y: stageH / 2 }) : null;
      stageW = width;
      stageH = height;
      if (fitted || !centre) {
        vp.fit();
        return;
      }
      scale = clampScale(scale);
      tx = width / 2 - centre.x * scale;
      ty = height / 2 - centre.y * scale;
      clampPan();
      emit('resize');
    },

    /** Sets the size of the page being shown, in points, and fits it. */
    setPage(width, height) {
      pageW = width;
      pageH = height;
      vp.fit();
    },

    /** Zooms by `factor`, keeping the page point under `screenPt` where it is. @returns {boolean} whether it changed */
    zoomAt(screenPt, factor) {
      const next = clampScale(scale * factor);
      if (next === scale) return false;
      const page = vp.toPage(screenPt);
      scale = next;
      tx = screenPt.x - page.x * scale;
      ty = screenPt.y - page.y * scale;
      clampPan();
      fitted = false;
      emit('zoom');
      return true;
    },

    /** Moves the view by (dx, dy) screen pixels. @returns {boolean} whether it changed */
    panBy(dx, dy) {
      const ox = tx;
      const oy = ty;
      tx += dx;
      ty += dy;
      clampPan();
      if (tx === ox && ty === oy) return false;
      fitted = false;
      emit('pan');
      return true;
    },

    /**
     * The view as plain data that survives a stage resize: zoom, and the page point at the stage centre.
     * @returns {{ scale: number, cx: number, cy: number, fitted: boolean }}
     */
    getView() {
      return { scale, cx: (stageW / 2 - tx) / scale, cy: (stageH / 2 - ty) / scale, fitted };
    },

    /** Goes back to a view from `getView`, whatever the stage size is now. */
    setView(view) {
      if (view.fitted || !(stageW > 0 && pageW > 0)) {
        vp.fit();
        return;
      }
      scale = clampScale(view.scale);
      tx = stageW / 2 - view.cx * scale;
      ty = stageH / 2 - view.cy * scale;
      clampPan();
      fitted = false;
      emit('view');
    },

    /** Shows the whole page, centred. */
    fit() {
      if (pageW > 0 && stageW > 0) applyRect({ x: 0, y: 0, width: pageW, height: pageH }, FIT_MARGIN);
      fitted = true;
      emit('fit');
    },

    /** Zooms to show a page-space rectangle, centred in the stage without its first `left` px. @param {Rect} rect @param {{ left?: number }} [options] */
    fitRect(rect, { left = 0 } = {}) {
      if (!(rect.width > 0 && rect.height > 0 && stageW > 0)) return;
      applyRect(rect, FIT_MARGIN, left);
      fitted = false;
      emit('fitRect');
    },

    /** @param {'change'} event @param {(e: { scale: number, tx: number, ty: number, reason: string }) => void} cb */
    on: emitter.on,
  };
  return vp;
}

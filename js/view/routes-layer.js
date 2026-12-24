// Draws the routes of the active page on the overlay. Each route is a wide translucent band (so the drawing
// stays readable underneath) and a thin core that blends with what is below, so a pipe under the route still shows,
// with its name and length on a small label.
// Selected and hovered routes are drawn heavier. Sizes are in screen pixels, so they look the same at any zoom.

import { routeSummary } from '../core/totals.js';
import { lengthText } from '../core/route-text.js';
import { ownScaleOf, scaleText } from '../core/scale-ops.js';
import { svg } from './overlay.js';

const MIN_LABEL_SCREEN_LENGTH = 90; // px of route on screen below which the label is hidden
const LABEL_FONT_PX = 12;
const MAX_NAME_CHARS = 18;
const LABEL_GAP_PX = 4;
const DIMMED_LABEL_OPACITY = 0.12;
const LABEL_SPOTS = [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9]; // where along the route a label may go, in order of preference

// The core uses multiply blending: the route's colour tints the paper, and a dark pipe beneath stays dark inside it.
// The band is a plain translucent wash. `draft` is for routes being drawn or dragged, where the pipe below must be easy to follow.
const STYLE = {
  normal: { band: 10, bandOpacity: 0.24, core: 3, casing: 1.2, casingOpacity: 0.3 },
  hover: { band: 13, bandOpacity: 0.32, core: 3.2, casing: 1.2, casingOpacity: 0.3 },
  selected: { band: 15, bandOpacity: 0.3, core: 3.4, casing: 0, halo: 22 },
  draft: { band: 11, bandOpacity: 0.24, core: 3, casing: 0 },
};
const BLEND = 'mix-blend-mode: multiply';

const pathOf = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ');

/**
 * Draws one polyline in the route style.
 * @param {SVGElement} parent
 * @param {{ x: number, y: number }[]} pts screen points
 * @param {string} color
 * @param {{ state?: 'normal'|'hover'|'selected'|'draft', dashed?: boolean }} [opts] `dashed` draws a rubber band
 */
export function strokeRoute(parent, pts, color, { state = 'normal', dashed = false } = {}) {
  if (pts.length < 2) return;
  const s = STYLE[state];
  const d = pathOf(pts);
  const line = { d, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  if (s.halo) svg('path', { ...line, stroke: color, 'stroke-width': s.halo, 'stroke-opacity': 0.14 }, parent);
  svg('path', { ...line, stroke: color, 'stroke-width': s.band, 'stroke-opacity': dashed ? s.bandOpacity * 0.7 : s.bandOpacity }, parent);
  if (s.casing) svg('path', { ...line, stroke: '#ffffff', 'stroke-width': s.core + s.casing * 2, 'stroke-opacity': s.casingOpacity }, parent);
  svg('path', { ...line, stroke: color, 'stroke-width': s.core, 'stroke-opacity': 1, style: BLEND, ...(dashed ? { 'stroke-dasharray': '7 5' } : {}) }, parent);
}

/**
 * A rounded label with a light background, drawn centred on (0, 0). Call `moveTo` to put its centre where it belongs.
 * @param {SVGElement} parent @param {string[]} lines @param {{ color?: string, bold?: boolean }} [opts]
 */
export function drawLabel(parent, lines, { color = '#565e69', bold = false } = {}) {
  const g = svg('g', { class: 'label' }, parent);
  const rect = svg('rect', { rx: 3, fill: '#ffffff', 'fill-opacity': 0.94, stroke: color, 'stroke-width': 1.2 }, g);
  const texts = lines.map((line, i) => {
    const t = svg('text', {
      'font-size': LABEL_FONT_PX, 'font-family': 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif',
      'font-weight': bold || i === 0 ? 600 : 400, fill: '#1b1f24', 'dominant-baseline': 'hanging',
    }, g);
    t.textContent = line;
    return t;
  });
  const pad = 5;
  const lineH = LABEL_FONT_PX + 3;
  const width = Math.max(...texts.map((t) => t.getComputedTextLength())) + pad * 2;
  const height = lines.length * lineH + pad * 2 - 3;
  rect.setAttribute('x', String(-width / 2));
  rect.setAttribute('y', String(-height / 2));
  rect.setAttribute('width', String(width));
  rect.setAttribute('height', String(height));
  texts.forEach((t, i) => {
    t.setAttribute('x', String(-width / 2 + pad));
    t.setAttribute('y', String(-height / 2 + pad - 1 + i * lineH));
  });
  return {
    g,
    width,
    height,
    moveTo(cx, cy) {
      g.setAttribute('transform', `translate(${cx.toFixed(1)} ${cy.toFixed(1)})`);
    },
  };
}

/** The point a fraction of the way along a screen polyline, with the unit direction of its segment and the total length. */
export function pointAlong(pts, fraction) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  let left = total * fraction;
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (left <= len || i === pts.length - 1) {
      const t = len > 0 ? left / len : 0;
      const a = pts[i - 1];
      const b = pts[i];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dx: len > 0 ? (b.x - a.x) / len : 1, dy: len > 0 ? (b.y - a.y) / len : 0, total };
    }
    left -= len;
  }
  return null;
}

const shortName = (name) => (name.length > MAX_NAME_CHARS ? `${name.slice(0, MAX_NAME_CHARS - 1).trimEnd()}\u2026` : name);
const overlaps = (a, b) => a.x < b.x + b.w + LABEL_GAP_PX && b.x < a.x + a.w + LABEL_GAP_PX && a.y < b.y + b.h + LABEL_GAP_PX && b.y < a.y + a.h + LABEL_GAP_PX;

/**
 * Puts a label beside a screen polyline where it overlaps nothing in `placed` and stays inside the stage, trying spots
 * along the line and both sides of it. The chosen box is added to `placed`. Returns false when there is no free spot and
 * `force` is not set; with `force` it takes the first spot anyway.
 * @param {{ width: number, height: number, moveTo: Function }} label from `drawLabel`
 * @param {{ x: number, y: number }[]} pts @param {{ x: number, y: number, w: number, h: number }[]} placed
 * @param {{ width: number, height: number }} stage @param {{ force?: boolean }} [opts]
 */
export function placeLabelAlong(label, pts, placed, stage, { force = false } = {}) {
  const box = (cx, cy) => ({ x: cx - label.width / 2, y: cy - label.height / 2, w: label.width, h: label.height });
  let first = null;
  for (const fraction of LABEL_SPOTS) {
    const at = pointAlong(pts, fraction);
    for (const side of [1, -1]) {
      // Beside the pipe rather than on it: along the normal (upwards, or to the right for a vertical run).
      let nx = -at.dy;
      let ny = at.dx;
      if (ny > 1e-6 || (Math.abs(ny) <= 1e-6 && nx < 0)) {
        nx = -nx;
        ny = -ny;
      }
      const reach = Math.abs(nx) * (label.width / 2) + Math.abs(ny) * (label.height / 2) + 9;
      const cx = at.x + side * nx * reach;
      const cy = at.y + side * ny * reach;
      const b = box(cx, cy);
      const inside = b.x >= 0 && b.y >= 0 && b.x + b.w <= stage.width && b.y + b.h <= stage.height;
      if (!first) first = { cx, cy, b };
      if (inside && !placed.some((p) => overlaps(b, p))) {
        label.moveTo(cx, cy);
        placed.push(b);
        return true;
      }
    }
  }
  if (!force) return false;
  label.moveTo(first.cx, first.cy);
  placed.push(first.b);
  return true;
}

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('./viewport.js').createViewport>,
 *           overlay: ReturnType<typeof import('./overlay.js').createOverlay> }} deps
 */
export function createRoutesLayer({ store, viewport, overlay }) {
  let hoverId = null;
  /** Routes drawn in place of the stored ones, by id, the dragged one first. */
  let preview = new Map();
  let dimmed = false;

  function placeLabel(label, pts, placed, { force }) {
    return placeLabelAlong(label, pts, placed, { width: viewport.stageWidth, height: viewport.stageHeight }, { force });
  }

  function draw(g) {
    const page = store.activePage();
    if (!page) return;
    const sel = store.selection;
    const selectedId = sel && sel.type !== 'measure' ? (sel.type === 'route' ? sel.id : sel.routeId) : null;
    const rank = (r) => (r.id === selectedId ? 2 : r.id === hoverId ? 1 : 0);
    const routes = page.routes.map((r) => preview.get(r.id) ?? r).sort((a, b) => rank(a) - rank(b));
    const drawn = [];
    for (const route of routes) {
      const pts = route.points.map((p) => viewport.toScreen(p));
      const state = preview.has(route.id) ? 'draft' : route.id === selectedId ? 'selected' : route.id === hoverId ? 'hover' : 'normal';
      const group = svg('g', { 'data-route-id': route.id, 'data-state': state }, g);
      strokeRoute(group, pts, route.color, { state });
      for (const end of [pts[0], pts.at(-1)]) {
        svg('circle', { cx: end.x, cy: end.y, r: 4.5, fill: route.color, stroke: '#ffffff', 'stroke-width': 1.6 }, group);
      }
      drawn.push({ route, pts, state, rank: rank(route), length: pointAlong(pts, 0.5)?.total ?? 0 });
    }

    // Labels go on top of every route, most important first: selected, hovered, then the longest. A label that would
    // cover another is moved along its route, and hidden if there is no free place. Selected and hovered always show.
    const labels = svg('g', { class: 'labels' }, g);
    const [leadId] = preview.keys(); // the dragged route: its label always shows
    const placed = [];
    const order = [...drawn].sort((a, b) => b.rank - a.rank || b.length - a.length);
    for (const { route, pts, state, rank: r, length } of order) {
      if (length < MIN_LABEL_SCREEN_LENGTH) continue;
      // A route with its own scale says which one its length is read at.
      const own = ownScaleOf(page, route);
      const text = `${shortName(route.name)} \u00b7 ${lengthText(routeSummary(page, route))}${own ? ` at ${scaleText(own.n)}` : ''}`;
      const label = drawLabel(labels, [text], { color: route.color, bold: state === 'selected' });
      label.g.dataset.routeId = route.id;
      if (!placeLabel(label, pts, placed, { force: r > 0 || route.id === leadId })) label.g.remove();
      else if (dimmed && state !== 'draft') label.g.setAttribute('opacity', String(DIMMED_LABEL_OPACITY));
    }
  }

  overlay.addLayer('routes', draw, { z: 10 });

  return {
    get hoverId() { return hoverId; },
    get dimmed() { return dimmed; },
    /** Highlights a route as the pointer moves over it. */
    setHover(id) {
      if (id === hoverId) return;
      hoverId = id;
      overlay.invalidate('routes');
      overlay.invalidate('fittings'); // elbow tags follow the hovered route
      overlay.invalidate('measures'); // measurement labels keep clear of route labels
    },
    /** Draws each of `routes` in place of the stored route with the same id, for a drag that is not committed yet. Null ends it. */
    setPreview(routes) {
      preview = new Map((routes ?? []).map((r) => [r.id, r]));
      overlay.invalidate('routes');
      overlay.invalidate('measures');
    },
    /** Fades every label except the one on the previewed route, while a route is being traced or a corner dragged. */
    setDimmed(on) {
      if (on === dimmed) return;
      dimmed = on;
      overlay.invalidate('routes');
      overlay.invalidate('measures');
    },
  };
}

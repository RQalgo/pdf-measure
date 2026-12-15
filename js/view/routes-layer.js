// Draws the routes of the active page on the overlay. Each route is a wide translucent band (so the drawing
// stays readable underneath), a light casing and a thin solid core, with its name and length on a small label.
// Selected and hovered routes are drawn heavier. Sizes are in screen pixels, so they look the same at any zoom.

import { routeSummary } from '../core/totals.js';
import { lengthText } from '../core/route-text.js';
import { svg } from './overlay.js';

const MIN_LABEL_SCREEN_LENGTH = 90; // px of route on screen below which the label is hidden
const LABEL_FONT_PX = 12;

const STYLE = {
  normal: { band: 10, bandOpacity: 0.26, core: 2.6 },
  hover: { band: 13, bandOpacity: 0.4, core: 3 },
  selected: { band: 16, bandOpacity: 0.38, core: 3.6, halo: 24 },
};

const pathOf = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ');

/**
 * Draws one polyline in the route style.
 * @param {SVGElement} parent
 * @param {{ x: number, y: number }[]} pts screen points
 * @param {string} color
 * @param {{ state?: 'normal'|'hover'|'selected', dashed?: boolean }} [opts] `dashed` draws a rubber band
 */
export function strokeRoute(parent, pts, color, { state = 'normal', dashed = false } = {}) {
  if (pts.length < 2) return;
  const s = STYLE[state];
  const d = pathOf(pts);
  const line = { d, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  if (s.halo) svg('path', { ...line, stroke: color, 'stroke-width': s.halo, 'stroke-opacity': 0.14 }, parent);
  svg('path', { ...line, stroke: color, 'stroke-width': s.band, 'stroke-opacity': dashed ? s.bandOpacity * 0.7 : s.bandOpacity }, parent);
  svg('path', { ...line, stroke: '#ffffff', 'stroke-width': s.core + 2.8, 'stroke-opacity': 0.78 }, parent);
  svg('path', { ...line, stroke: color, 'stroke-width': s.core, ...(dashed ? { 'stroke-dasharray': '7 5' } : {}) }, parent);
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
    width,
    height,
    moveTo(cx, cy) {
      g.setAttribute('transform', `translate(${cx.toFixed(1)} ${cy.toFixed(1)})`);
    },
  };
}

/** The point halfway along a screen polyline, with the unit direction of the segment it is on. */
function midpointOf(pts) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  let left = total / 2;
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

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('./viewport.js').createViewport>,
 *           overlay: ReturnType<typeof import('./overlay.js').createOverlay> }} deps
 */
export function createRoutesLayer({ store, viewport, overlay }) {
  let hoverId = null;
  let preview = null;

  function draw(g) {
    const page = store.activePage();
    if (!page) return;
    const sel = store.selection;
    const selectedId = sel && sel.type !== 'measure' ? (sel.type === 'route' ? sel.id : sel.routeId) : null;
    const rank = (r) => (r.id === selectedId ? 2 : r.id === hoverId ? 1 : 0);
    const routes = page.routes.map((r) => (preview && preview.id === r.id ? preview : r)).sort((a, b) => rank(a) - rank(b));
    for (const route of routes) {
      const pts = route.points.map((p) => viewport.toScreen(p));
      const state = route.id === selectedId ? 'selected' : route.id === hoverId ? 'hover' : 'normal';
      const group = svg('g', { 'data-route-id': route.id, 'data-state': state }, g);
      strokeRoute(group, pts, route.color, { state });
      for (const end of [pts[0], pts.at(-1)]) {
        svg('circle', { cx: end.x, cy: end.y, r: 4.5, fill: route.color, stroke: '#ffffff', 'stroke-width': 1.6 }, group);
      }
      const mid = midpointOf(pts);
      if (!mid || mid.total < MIN_LABEL_SCREEN_LENGTH) continue;
      const text = `${route.name} \u00b7 ${lengthText(routeSummary(page, route))}`;
      const label = drawLabel(group, [text], { color: route.color, bold: state === 'selected' });
      // Beside the pipe rather than on it: push the box along the normal (upwards, or to the right for a vertical
      // run) until it clears the line.
      let nx = -mid.dy;
      let ny = mid.dx;
      if (ny > 1e-6 || (Math.abs(ny) <= 1e-6 && nx < 0)) {
        nx = -nx;
        ny = -ny;
      }
      const reach = Math.abs(nx) * (label.width / 2) + Math.abs(ny) * (label.height / 2) + 9;
      label.moveTo(mid.x + nx * reach, mid.y + ny * reach);
    }
  }

  overlay.addLayer('routes', draw, { z: 10 });

  return {
    get hoverId() { return hoverId; },
    /** Highlights a route as the pointer moves over it. */
    setHover(id) {
      if (id === hoverId) return;
      hoverId = id;
      overlay.invalidate('routes');
    },
    /** Draws `route` in place of the stored route with the same id, for a drag that is not committed yet. Null ends it. */
    setPreview(route) {
      preview = route;
      overlay.invalidate('routes');
    },
  };
}

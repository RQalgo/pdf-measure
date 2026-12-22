// Draws the tees of every route: the ones placed by hand and the ones counted automatically where another route starts.
// Everything is sized in screen pixels, so it looks the same at any zoom. A route that is tiny on screen shows
// no fittings: they would only cover it. Elbows are not marked on the drawing; right-click a corner to see or change one.

import { distance } from '../core/geometry.js';
import { routeFittings } from '../core/junctions.js';
import { teeFrame } from '../core/tee-branch.js';
import { svg } from './overlay.js';

const MIN_ROUTE_SCREEN_PX = 48; // route length on screen below which its fittings are hidden
const INK = '#1b1f24';
const ACCENT = '#0b62b5';
const DANGER = '#b42318';

/** Length of a route on screen. */
const screenLength = (pts) => pts.reduce((sum, p, i) => sum + (i ? distance(pts[i - 1], p) : 0), 0);

/** Whether the fittings of a route are drawn, and so can be clicked, at this zoom. */
export function fittingsShown(route, viewport) {
  return screenLength(route.points.map((p) => viewport.toScreen(p))) >= MIN_ROUTE_SCREEN_PX;
}

/** The route labels on screen, as boxes relative to the overlay, so other labels can keep clear of them. */
export function labelBoxes(root) {
  if (!root) return [];
  const origin = root.getBoundingClientRect();
  return [...root.querySelectorAll('[data-layer=routes] .label')].map((g) => {
    const r = g.getBoundingClientRect();
    return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
  });
}

/**
 * Draws a tee centred on a screen point: a round badge with a T. A tee (straight) is an outlined badge with its T lying
 * along the pipe; a tee (branch) is a filled badge, so the two read apart without taking room. An automatic tee is a little
 * smaller and lighter than one placed by hand. With `stem` (degrees on screen: where the third opening of a tee with a known
 * direction leaves, see `teeFrame`) the T is turned exactly that way, its bar along the run and its stem pointing out; without
 * it a straight tee lies along the pipe, kept upright, and a branch tee is drawn as it comes.
 * @param {SVGElement} parent @param {string} color the route colour @param {'straight'|'branch'} teeKind
 * @param {{ x: number, y: number, angle?: number, stem?: number, state?: 'normal'|'hover'|'selected'|'ghost'|'remove', auto?: boolean }} at
 */
export function drawTeeSymbol(parent, color, teeKind, { x, y, angle = 0, stem = null, state = 'normal', auto = false }) {
  const g = svg('g', { class: 'marker marker-tee', 'data-kind': 'tee', 'data-tee-kind': teeKind, 'data-auto': String(auto), 'data-state': state }, parent);
  g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  if (state === 'ghost') g.setAttribute('opacity', '0.65');
  else if (auto) g.setAttribute('opacity', '0.72');
  if (state === 'selected' || state === 'hover' || state === 'remove') {
    const ring = state === 'remove' ? DANGER : ACCENT;
    svg('circle', { r: 15, fill: ring, 'fill-opacity': 0.14, stroke: ring, 'stroke-width': state === 'hover' ? 1.5 : 2.4 }, g);
  }
  const r = auto ? 8 : 10;
  svg('circle', { r, fill: '#ffffff', 'fill-opacity': 0.96, stroke: INK, 'stroke-opacity': 0.55, 'stroke-width': 1 }, g);
  const filled = teeKind === 'branch';
  svg('circle', { r: r - 2, fill: filled ? color : 'none', stroke: color, 'stroke-width': 2 }, g);
  const flip = angle > 90 || angle <= -90 ? 180 : 0; // keep the T upright
  const turn = stem != null ? stem - 90 : teeKind === 'straight' ? angle + flip : 0; // the stem of the T points down at 0
  const glyph = svg('g', { class: 'tee-glyph', transform: `rotate(${turn.toFixed(1)})` }, g);
  if (stem != null) g.dataset.stem = stem.toFixed(1);
  const k = auto ? 0.8 : 1;
  svg('path', { d: `M${-4.5 * k} ${-3.2 * k}H${4.5 * k}M0 ${-3.2 * k}V${5 * k}`, fill: 'none', stroke: filled ? '#ffffff' : color, 'stroke-width': 2.4 * k, 'stroke-linecap': 'round' }, glyph);
  return g;
}

/** Direction of the pipe on the segment that starts at points[index], in degrees on screen. */
function angleAt(route, index, viewport) {
  const a = route.points[index];
  const b = route.points[index + 1];
  if (!a || !b) return 0;
  const sa = viewport.toScreen(a);
  const sb = viewport.toScreen(b);
  return (Math.atan2(sb.y - sa.y, sb.x - sa.x) * 180) / Math.PI;
}

/**
 * The tees of a route as they are drawn, with a marker preview applied (a tee being dragged), each with its `teeFrame`
 * (null when its direction is not known).
 * @param {{ routes: import('../core/model.js').Route[] }} page @param {import('../core/model.js').Route} route
 * @param {{ markerId: string, pointId: string, t: number }|null} preview
 */
function shownTees(page, route, preview) {
  const shown = preview && route.markers.some((m) => m.id === preview.markerId)
    ? { ...route, markers: route.markers.map((m) => (m.id === preview.markerId ? { ...m, pointId: preview.pointId, t: preview.t } : m)) }
    : route;
  const { tees, byPoint } = routeFittings(page, shown);
  return tees.map((tee) => ({ tee, frame: teeFrame(shown, tee, byPoint, tee.branch) }));
}

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('./viewport.js').createViewport>,
 *           overlay: ReturnType<typeof import('./overlay.js').createOverlay> }} deps
 */
export function createFittingsLayer({ store, viewport, overlay }) {
  let hoverMarkerId = null;
  let preview = null;
  /** Routes drawn in place of the stored ones while corners are dragged, by id. */
  let moved = new Map();

  function draw(g) {
    const stored = store.activePage();
    if (!stored) return;
    // The tees are worked out from the page as it looks during the drag, so they stay on the pipes.
    const page = moved.size ? { ...stored, routes: stored.routes.map((r) => moved.get(r.id) ?? r) } : stored;
    const sel = store.selection;
    const selectedRouteId = sel && sel.type !== 'measure' ? (sel.type === 'route' ? sel.id : sel.routeId) : null;
    const selectedMarkerId = sel?.type === 'marker' ? sel.id : null;
    const routes = [...page.routes].sort((a, b) => Number(a.id === selectedRouteId) - Number(b.id === selectedRouteId));
    for (const route of routes) {
      if (!fittingsShown(route, viewport)) continue;
      for (const { tee, frame } of shownTees(page, route, preview)) {
        const s = viewport.toScreen(tee);
        const state = tee.markerId === null ? 'normal' : tee.markerId === selectedMarkerId ? 'selected' : tee.markerId === hoverMarkerId ? 'hover' : 'normal';
        const symbol = drawTeeSymbol(g, route.color, tee.kind, { ...s, angle: angleAt(route, tee.index, viewport), stem: frame?.stem, state, auto: tee.auto });
        symbol.dataset.routeId = route.id;
        if (tee.markerId) symbol.dataset.markerId = tee.markerId;
      }
    }
  }

  overlay.addLayer('fittings', draw, { z: 12 });

  return {
    /** Highlights one marker (or none) while the pointer is over it. */
    setHoverMarker(id) {
      if (id === hoverMarkerId) return;
      hoverMarkerId = id;
      overlay.invalidate('fittings');
    },
    /** Draws the fittings as if each of `routes` stood in place of the stored route with the same id. Null ends it. */
    setRoutesPreview(routes) {
      moved = new Map((routes ?? []).map((r) => [r.id, r]));
      overlay.invalidate('fittings');
    },
    /** Shows a marker at another place on its route while it is dragged: `{ markerId, pointId, t }`, or null. */
    setMarkerPreview(next) {
      preview = next;
      overlay.invalidate('fittings');
    },
  };
}

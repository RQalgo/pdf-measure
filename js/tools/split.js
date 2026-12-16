// Split tool: a pair of scissors follows the pointer along the selected route and a click cuts it there. Started from the
// Split button (key X) or the route's right-click menu; it works on one route, and Esc leaves it. Within 9 px of a corner
// the cut is at that corner. The cut itself, the toast and the selection are in ui/route-ops.js.

import { elbowTotals, splitElbowNote, teeChange, teeTotals, withRoutes } from '../core/elbow-words.js';
import { placementAt } from '../core/fittings.js';
import { distance, projectOnPolyline } from '../core/geometry.js';
import { splitRoute } from '../core/route-edit.js';
import { svg } from '../view/overlay.js';
import { drawLabel } from '../view/routes-layer.js';

/** Within this many pixels of a corner a cut is at the corner. */
export const CORNER_CUT_PX = 9;
/** The tool only acts this close to the route; further away a click is not a cut. */
export const REACH_PX = 12;
const OTHER_ROUTE_PX = 9;
const COLOR = '#1b1f24';
const SCISSORS = ['M9 9a3 3 0 1 1-6 0a3 3 0 0 1 6 0z', 'M9 21a3 3 0 1 1-6 0a3 3 0 0 1 6 0z', 'M20 4L8.12 15.88', 'M14.47 14.48L20 20', 'M8.12 8.12L12 12'];

/**
 * Where a cut would land on a route for a pointer, as `at` for `splitRoute`: a corner id within CORNER_CUT_PX, else the
 * nearest place on a segment.
 * @param {import('../core/model.js').Route} route @param {{ x: number, y: number }} pagePt @param {number} scale CSS pixels per point
 */
export function cutAt(route, pagePt, scale) {
  const pts = route.points;
  const corner = pts.find((p) => distance(p, pagePt) * scale <= CORNER_CUT_PX);
  const near = placementAt(route, pagePt, { cornerRadiusPt: CORNER_CUT_PX / scale });
  const atCorner = !!corner;
  const index = pts.findIndex((p) => p.id === corner?.id);
  // The ends of the route cannot be cut: a corner on one, or the end of the line where the pointer is beyond it.
  const beyond = (near.pointId === pts[0].id && near.t === 0) || (near.pointId === pts.at(-2).id && near.t === 1);
  const isEnd = atCorner ? index === 0 || index === pts.length - 1 : beyond;
  return { at: atCorner ? corner.id : { pointId: near.pointId, t: near.t }, x: near.x, y: near.y, atCorner, isEnd, pointId: near.pointId, distancePx: near.distance * scale };
}

/** @param {ReturnType<typeof import('../ui/route-ops.js').createRouteOps>} ops */
export function createSplitTool(ops) {
  let ctx = null;
  let stageEl = null;
  let routeId = null;
  let cursor = null;
  let cleanups = [];

  const route = () => ctx.store.activePage()?.routes.find((r) => r.id === routeId) ?? null;
  const here = () => {
    const r = route();
    return r && cursor ? cutAt(r, ctx.viewport.toPage(cursor), ctx.viewport.scale) : null;
  };

  function leave() {
    if (ctx.tools.active?.id === 'split') ctx.tools.use('select');
  }

  /** Perpendicular direction of the segment a cut at this place is on, in screen space. */
  function normalAt(r, cut) {
    const i = Math.min(r.points.findIndex((p) => p.id === cut.pointId), r.points.length - 2);
    const a = ctx.viewport.toScreen(r.points[i]);
    const b = ctx.viewport.toScreen(r.points[i + 1]);
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
  }

  function draw(g) {
    const r = route();
    const cut = here();
    if (!r || !cut || cut.distancePx > REACH_PX) return;
    const p = ctx.viewport.toScreen(cut);
    const n = normalAt(r, cut);
    const blocked = cut.isEnd;
    const line = { x1: p.x - n.x * 13, y1: p.y - n.y * 13, x2: p.x + n.x * 13, y2: p.y + n.y * 13, 'stroke-linecap': 'round' };
    svg('line', { ...line, stroke: '#ffffff', 'stroke-width': 5 }, g);
    svg('line', { ...line, stroke: blocked ? '#8a929c' : COLOR, 'stroke-width': 2, 'stroke-dasharray': '4 3' }, g);
    svg('circle', { cx: p.x, cy: p.y, r: cut.atCorner ? 6.5 : 4, fill: '#ffffff', stroke: blocked ? '#8a929c' : COLOR, 'stroke-width': 2 }, g);
    // The scissors sit beside the cut, away from the route.
    const s = svg('g', { class: 'scissors', transform: `translate(${(p.x + n.x * 30 - 9).toFixed(1)} ${(p.y + n.y * 30 - 9).toFixed(1)}) scale(0.75)`, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
    for (const d of SCISSORS) svg('path', { d, stroke: '#ffffff', 'stroke-width': 5 }, s);
    for (const d of SCISSORS) svg('path', { d, stroke: blocked ? '#8a929c' : COLOR, 'stroke-width': 2 }, s);
    const text = cut.isEnd ? 'End of route: nothing to split' : cut.atCorner ? 'Split at this corner' : 'Split here';
    const lines = [text];
    if (!blocked) {
      const out = splitRoute(r, cut.at);
      if (out) {
        const now = ctx.store.activePage();
        const after = withRoutes(now, [r.id], [out.first, out.second]);
        lines.push(...[splitElbowNote(elbowTotals(now, [r.id]), elbowTotals(after, [out.first.id, out.second.id])), teeChange(teeTotals(now), teeTotals(after))].filter(Boolean));
      }
    }
    const label = drawLabel(g, lines, { color: blocked ? '#8a929c' : COLOR });
    label.moveTo(p.x - n.x * 34, p.y - n.y * 34 + (Math.abs(n.y) < 0.3 ? 0 : n.y < 0 ? 8 : -8));
  }

  function refresh() {
    ctx.overlay.invalidate('split');
  }

  return {
    id: 'split',
    cursor: 'crosshair',

    activate(context) {
      ctx = context;
      stageEl = ctx.overlay.root.parentElement;
      stageEl.style.cursor = 'crosshair';
      ctx.overlay.addLayer('split', draw, { z: 30 });
      cleanups.push(ctx.store.on('page', () => (route() ? refresh() : leave())));
      cleanups.push(ctx.store.on('active', leave));
      // The tool works on the route the panel shows: another selection moves it there, and no selection ends it.
      cleanups.push(ctx.store.on('selection', () => {
        const id = ops.selectedRouteId();
        if (!id) leave();
        else if (id !== routeId) this.begin(id);
      }));
      const out = () => {
        cursor = null;
        refresh();
      };
      stageEl.addEventListener('pointerleave', out);
      cleanups.push(() => stageEl.removeEventListener('pointerleave', out));
      ctx.status.hint('Click on the route where it should be cut. Esc cancels.');
    },

    /** Starts cutting this route. */
    begin(id) {
      routeId = id;
      cursor = null;
      ctx.routesLayer.setHover(id);
      refresh();
    },

    deactivate() {
      for (const fn of cleanups) fn();
      cleanups = [];
      routeId = null;
      cursor = null;
      ctx.routesLayer.setHover(null);
      ctx.overlay.removeLayer('split');
      stageEl.style.cursor = '';
      ctx.status.hint('');
    },

    pointerMove(e) {
      cursor = e.screen;
      refresh();
    },

    pointerDown(e) {
      if (e.button !== 0) return;
      cursor = e.screen;
      const cut = here();
      if (cut && cut.distancePx <= REACH_PX) {
        ops.split(routeId, cut.at);
        return;
      }
      // A click on another route makes that one the target (and the selected one); a click on nothing does nothing.
      const pt = ctx.viewport.toPage(e.screen);
      const other = ctx.store.activePage()?.routes.find((r) => r.id !== routeId && (projectOnPolyline(pt, r.points)?.distance ?? Infinity) * ctx.viewport.scale <= OTHER_ROUTE_PX);
      if (other) ctx.store.setSelection({ type: 'route', id: other.id });
    },

    key(e) {
      if (e.key !== 'Escape') return false;
      leave();
      return true;
    },
  };
}

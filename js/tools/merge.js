// Merge tool: with one route chosen, point at another (on the drawing, or its name in the Routes list) and see how they
// would join. The nearest pair of ends is used; pointing near the end you want on the drawing picks that end instead. A dashed line and the label "Join adds 1.20 m" show a gap that a straight
// piece would bridge, and the click that follows is the confirmation. Ends that touch join at once. Routes that use different
// scales, or that only meet in the middle (a branch), are refused with the reason. Esc leaves the tool.
// The join itself, the toast and the selection are in ui/route-ops.js.

import { projectOnPolyline } from '../core/geometry.js';
import { elbowTotals, joinElbowNote, teeChange, teeTotals, withRoutes } from '../core/elbow-words.js';
import { mergeRoutes, planMerge } from '../core/route-edit.js';
import { closedWords, lengthWords } from '../ui/route-ops.js';
import { svg } from '../view/overlay.js';
import { drawLabel, pointAlong, strokeRoute } from '../view/routes-layer.js';

const ROUTE_HIT_PX = 9;
const END_PICK_PX = 28; // pointing this close to an end chooses it
const TOUCH_PX = 3; // an end this close (or 1 pt on paper, if that is less) to the other route counts as touching it
const TOUCH_MAX_PT = 1;
const OK_COLOR = '#0b62b5';
const NO_COLOR = '#b42318';

/** @param {ReturnType<typeof import('../ui/route-ops.js').createRouteOps>} ops */
export function createMergeTool(ops) {
  let ctx = null;
  let stageEl = null;
  let routeId = null;
  let cursor = null;
  /** The route whose row in the Routes list is pointed at or focused; the drawing's pointer takes over when it moves. */
  let listed = null;
  /** What is pointed at, on the drawing or in the list: `{ other, plan }` or null. */
  let over = null;
  let cleanups = [];

  const page = () => ctx.store.activePage();
  const route = () => page()?.routes.find((r) => r.id === routeId) ?? null;

  function leave() {
    if (ctx.tools.active?.id === 'merge') ctx.tools.use('select');
  }

  /** The plan for joining `other` to `a`; without a pointer it takes the nearest pair of ends. */
  function planFor(a, other, pointer = null) {
    const { scale } = ctx.viewport;
    return planMerge(page(), a, other, { pointer, radiusPt: END_PICK_PX / scale, tolPt: Math.min(TOUCH_MAX_PT, TOUCH_PX / scale) });
  }

  function evaluate() {
    over = null;
    const a = route();
    if (!a) return;
    if (listed) {
      const other = page().routes.find((r) => r.id === listed && r.id !== a.id);
      if (other) over = { other, plan: planFor(a, other) };
      return;
    }
    if (!cursor) return;
    const { viewport } = ctx;
    const pt = viewport.toPage(cursor);
    let best = null;
    for (const other of page().routes) {
      if (other.id === a.id) continue;
      const near = projectOnPolyline(pt, other.points);
      const d = near ? near.distance * viewport.scale : Infinity;
      if (d <= ROUTE_HIT_PX && (!best || d < best.d)) best = { d, other };
    }
    if (!best) return;
    over = { other: best.other, plan: planFor(a, best.other, pt) };
  }

  function refresh() {
    evaluate();
    ctx.routesLayer.setHover(over?.other.id ?? null);
    ctx.overlay.invalidate('merge');
    stageEl.style.cursor = !over ? 'default' : over.plan.ok ? 'pointer' : 'not-allowed';
  }

  /** Joins what is pointed at, or says why it can't be joined. */
  function join() {
    if (!over) return;
    if (!over.plan.ok) {
      ctx.toast.info(over.plan.reason, { timeout: 9000 });
      return;
    }
    ops.merge(routeId, over.other.id, over.plan);
  }

  const endPoint = (r, end) => (end === 'start' ? r.points[0] : r.points.at(-1));

  function draw(g) {
    const a = route();
    if (!a || !over) return;
    const { viewport } = ctx;
    const { other, plan } = over;
    // Beside the pointer; for a route named in the list, beside the join (a refused one has none: the middle of that route).
    let at = listed ? null : cursor;
    let text;
    const lines = [];
    let color = OK_COLOR;
    if (plan.ok) {
      const ea = endPoint(a, plan.aEnd);
      const eb = endPoint(other, plan.bEnd);
      const sa = viewport.toScreen(ea);
      const sb = viewport.toScreen(eb);
      if (!plan.touching) strokeRoute(g, [sa, sb], a.color, { state: 'draft', dashed: true });
      for (const p of [sa, sb]) {
        svg('circle', { cx: p.x, cy: p.y, r: 9, fill: 'none', stroke: '#ffffff', 'stroke-width': 4.5 }, g);
        svg('circle', { cx: p.x, cy: p.y, r: 9, fill: 'none', stroke: OK_COLOR, 'stroke-width': 2 }, g);
      }
      at ??= { x: (sa.x + sb.x) / 2, y: (sa.y + sb.y) / 2 };
      text = plan.touching ? `Join ${other.name} to ${a.name}` : `Join adds ${lengthWords(page(), a, plan.gap)}`;
      const merged = mergeRoutes(a, other, { aEnd: plan.aEnd, bEnd: plan.bEnd, join: 'straight', page: page() });
      const now = page();
      const after = withRoutes(now, [a.id, other.id], [merged.route]);
      lines.push(closedWords(now, merged), joinElbowNote(elbowTotals(now, [a.id, other.id]), elbowTotals(after, [a.id])) ?? '', teeChange(teeTotals(now), teeTotals(after)) ?? '');
    } else {
      color = NO_COLOR;
      text = plan.short;
      at ??= pointAlong(other.points.map((p) => viewport.toScreen(p)), 0.5);
    }
    const label = drawLabel(g, [text, ...lines.filter(Boolean)], { color, bold: true });
    const x = Math.min(Math.max(at.x + 16 + label.width / 2, label.width / 2 + 4), viewport.stageWidth - label.width / 2 - 4);
    label.moveTo(x, Math.min(Math.max(at.y + 30, label.height / 2 + 4), viewport.stageHeight - label.height / 2 - 4));
  }

  return {
    id: 'merge',
    cursor: 'default',

    activate(context) {
      ctx = context;
      stageEl = ctx.overlay.root.parentElement;
      ctx.overlay.addLayer('merge', draw, { z: 30 });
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
      ctx.status.hint('Click the route to join, on the drawing or in the list');
    },

    /** Starts joining other routes to this one. */
    begin(id) {
      routeId = id;
      cursor = null;
      listed = null;
      over = null;
      refresh();
    },

    /** Shows the join with a route pointed at in the Routes list, or with none (null). */
    preview(id) {
      listed = id;
      refresh();
    },

    /** A click on a route of this page in the Routes list: the same as a click on it on the drawing. */
    take(id) {
      listed = id;
      refresh();
      join();
    },

    deactivate() {
      for (const fn of cleanups) fn();
      cleanups = [];
      routeId = null;
      cursor = null;
      listed = null;
      over = null;
      ctx.routesLayer.setHover(null);
      ctx.overlay.removeLayer('merge');
      stageEl.style.cursor = '';
      ctx.status.hint('');
    },

    pointerMove(e) {
      listed = null;
      cursor = e.screen;
      refresh();
    },

    pointerDown(e) {
      if (e.button !== 0) return;
      listed = null;
      cursor = e.screen;
      refresh();
      join();
    },

    key(e) {
      if (e.key !== 'Escape') return false;
      leave();
      return true;
    },
  };
}

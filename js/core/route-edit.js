// Pure edits of a route's corner points. Every function returns a new route and leaves its input alone, so they
// work on a store draft or on a live preview alike.
//
// Markers sit on a segment as { pointId, t }: t is the position on the segment that starts at pointId. When a corner
// is inserted or removed the segments change, so each affected marker is moved to the nearest spot on the new
// segments: it keeps its place on the drawing as well as the new shape allows. A marker whose segment disappears
// with an end corner is dropped. `bends` only keeps entries for points that are still corners in the middle of the route.

import { elbows } from './bends.js';
import { EPS, boundingBox, distance, pointAt, polylineLength, projectOnPolyline, projectOnSegment } from './geometry.js';
import { isLoop, joinPartway, JUNCTION_TOUCH_PT } from './junctions.js';
import { createId, createRoute, createRoutePt } from './model.js';
import { carrySizes } from './size-rows.js';
import { nextColor, nextName } from './palette.js';
import { reverseBranch } from './tee-branch.js';
import { sameScale, scaleText } from './scale-ops.js';

/** @typedef {import('./model.js').Route} Route */

/** How many times moved pipes hand their movement on to the branches on them. */
const MAX_BRANCH_PASSES = 50;
/** @typedef {{ x: number, y: number }} Pt */

const indexOfPoint = (route, pointId) => route.points.findIndex((p) => p.id === pointId);

/** Drops `bends` entries of points that are gone or have become ends. */
export function pruneBends(route) {
  const interior = new Set(route.points.slice(1, -1).map((p) => p.id));
  const bends = {};
  for (const [id, kind] of Object.entries(route.bends ?? {})) if (interior.has(id)) bends[id] = kind;
  return { ...route, bends };
}

/** Where a marker is on the page. @param {Route} route @param {{ pointId: string, t: number }} marker @returns {Pt|null} */
export function markerPosition(route, marker) {
  const i = indexOfPoint(route, marker.pointId);
  if (i < 0) return null;
  const a = route.points[i];
  const b = route.points[i + 1];
  return b ? pointAt(a, b, marker.t) : { x: a.x, y: a.y };
}

/**
 * Adds a corner on the segment that starts at points[index]. The new point goes at `pt`, which may be away from the
 * segment (dragging a midpoint handle). Markers of that segment stay where they are on the drawing, and a pipe size the
 * user set holds for both sides of the new point.
 * @param {Route} route @param {number} index @param {Pt} pt @param {string} [id]
 * @returns {Route}
 */
export function insertPoint(route, index, pt, id) {
  const pts = route.points;
  if (!Number.isInteger(index) || index < 0 || index >= pts.length - 1) throw new RangeError(`No segment ${index}`);
  const a = pts[index];
  const b = pts[index + 1];
  const p = createRoutePt({ id, x: pt.x, y: pt.y });
  const markers = route.markers.map((m) => {
    if (m.pointId !== a.id) return m;
    const pos = pointAt(a, b, m.t);
    const first = projectOnSegment(pos, a, p);
    const second = projectOnSegment(pos, p, b);
    return first.distance < second.distance - EPS ? { ...m, t: first.t } : { ...m, pointId: p.id, t: second.t };
  });
  const next = pruneBends({ ...route, points: [...pts.slice(0, index + 1), p, ...pts.slice(index + 1)], markers });
  const before = polylineLength(pts.slice(0, index + 1));
  const old = distance(a, b);
  const grown = distance(a, p) + distance(p, b);
  // The new point may be away from the old segment (a dragged midpoint): what was on it is stretched over the two new ones.
  return carrySizes(route, next, (pos) => {
    if (pos <= before) return pos;
    if (pos >= before + old) return pos - old + grown;
    return before + ((pos - before) / old) * grown;
  });
}

/**
 * Removes a corner. A route needs two points, so this throws for a route that has only two.
 * Markers on the two segments around an inner corner are placed on the segment that joins its neighbours, at the
 * nearest spot. Removing an end drops the markers of the segment that goes with it, except one sitting on the corner next to that end, which stays there.
 * A pipe size the user set stays on what is left of the pipe it was set for (core/size-rows.js).
 * @param {Route} route @param {string} pointId
 * @returns {Route}
 */
export function removePoint(route, pointId) {
  const pts = route.points;
  const i = indexOfPoint(route, pointId);
  if (i < 0) throw new RangeError(`No point ${pointId}`);
  if (pts.length <= 2) throw new RangeError('A route needs at least two points');
  const p = pts[i];
  let markers;
  if (i === 0) {
    // A fitting stored as t = 1 on the first segment sits on the corner next to the removed end: it stays, now at the start of the new first segment.
    markers = route.markers.flatMap((m) => {
      if (m.pointId !== p.id) return [m];
      return m.t >= 1 - 1e-6 ? [{ ...m, pointId: pts[1].id, t: 0 }] : [];
    });
  }
  else if (i === pts.length - 1) {
    // A fitting on the corner before the new end (t = 0) is still on the pipe: it moves to the end of the segment before.
    const before = pts[i - 1];
    markers = route.markers.flatMap((m) => {
      if (m.pointId !== before.id) return [m];
      return m.t === 0 && i >= 2 ? [{ ...m, pointId: pts[i - 2].id, t: 1 }] : [];
    });
  }
  else {
    const a = pts[i - 1];
    const c = pts[i + 1];
    markers = route.markers.map((m) => {
      if (m.pointId !== a.id && m.pointId !== p.id) return m;
      const pos = m.pointId === a.id ? pointAt(a, p, m.t) : pointAt(p, c, m.t);
      return { ...m, pointId: a.id, t: projectOnSegment(pos, a, c).t };
    });
  }
  const next = pruneBends({ ...route, points: pts.filter((q) => q.id !== pointId), markers });
  return carrySizes(route, next, placeWithout(pts, i));
}

/** For `carrySizes`: where a spot `pos` points along `pts` is once point `i` has been removed. */
function placeWithout(pts, i) {
  // What was on a removed end piece falls off the route.
  if (i === 0) return (pos) => pos - distance(pts[0], pts[1]);
  if (i === pts.length - 1) return (pos) => pos;
  const [a, p, c] = [pts[i - 1], pts[i], pts[i + 1]];
  const before = polylineLength(pts.slice(0, i));
  const [first, second] = [distance(a, p), distance(p, c)];
  const joined = distance(a, c);
  const split = projectOnSegment(p, a, c).t; // how far along the joining segment the two old ones meet
  return (pos) => {
    if (pos <= before - first) return pos;
    if (pos >= before + second) return pos - first - second + joined;
    const share = pos <= before ? split * (1 - (before - pos) / (first || 1)) : split + (1 - split) * ((pos - before) / (second || 1));
    return before - first + share * joined;
  };
}

/**
 * Moves a corner. Markers keep their position along their segments, so they follow the pipe.
 * @param {Route} route @param {string} pointId @param {Pt} pt
 * @returns {Route}
 */
export function movePoint(route, pointId, pt) {
  if (indexOfPoint(route, pointId) < 0) throw new RangeError(`No point ${pointId}`);
  return { ...route, points: route.points.map((p) => (p.id === pointId ? { ...p, x: pt.x, y: pt.y } : p)) };
}

/**
 * @typedef {{ routeId: string, pointId: string, dx?: number, dy?: number }} PointRef
 *   `dx`, `dy` keep a point that far from the place the others go to; left out, it goes exactly there.
 */

/**
 * The other points that move with a dragged corner or end: on every route of the page, each time it passes within
 * JUNCTION_TOUCH_PT of where the dragged one is. A route that only passes by in the middle of a segment has none.
 * Where another route has a few neighbouring points there (one corner drawn as two or three points), the nearest goes to the place
 * and the rest keep their distance to it, so the corner keeps its shape. The dragged point's own neighbours stay: they are
 * dragged one by one. The two ends of a closed loop always go together, so it stays closed.
 * @param {{ routes: Route[] }} page @param {string} routeId @param {string} pointId
 * @returns {PointRef[]} without the dragged point itself
 */
export function joinedPoints(page, routeId, pointId) {
  const at = page.routes.find((r) => r.id === routeId)?.points.find((p) => p.id === pointId);
  if (!at) return [];
  const out = [];
  for (const route of page.routes) {
    const pts = route.points;
    const visits = [];
    pts.forEach((p, i) => {
      if (distance(p, at) > JUNCTION_TOUCH_PT) return;
      if (visits.at(-1)?.at(-1) === pts[i - 1] && i > 0) visits.at(-1).push(p);
      else visits.push([p]);
    });
    const refs = [];
    for (const visit of visits) {
      if (visit.includes(at)) continue;
      const lead = visit.reduce((a, b) => (distance(b, at) < distance(a, at) ? b : a));
      for (const p of visit) refs.push(p === lead ? { routeId: route.id, pointId: p.id } : { routeId: route.id, pointId: p.id, dx: p.x - lead.x, dy: p.y - lead.y });
    }
    if (isLoop(pts)) {
      const moves = (p) => p === at || refs.some((r) => r.pointId === p.id);
      const [first, last] = [pts[0], pts.at(-1)];
      if (moves(first) !== moves(last)) refs.push({ routeId: route.id, pointId: (moves(first) ? last : first).id });
    }
    out.push(...refs);
  }
  return out;
}

/**
 * Moves several points to one place. Returns the routes that changed, in the order they are first named.
 * @param {{ routes: Route[] }} page @param {PointRef[]} refs @param {Pt} pt
 * @returns {Route[]}
 */
export function movePoints(page, refs, pt) {
  const moved = new Map();
  for (const { routeId, pointId, dx = 0, dy = 0 } of refs) {
    const route = moved.get(routeId) ?? page.routes.find((r) => r.id === routeId);
    moved.set(routeId, movePoint(route, pointId, { x: pt.x + dx, y: pt.y + dy }));
  }
  return [...moved.values()];
}

/** The place at `t` on the piece `a`-`b` of a pipe, after the pipe changed. A corner put in between splits the piece where it was nearest. */
function placeAfter(points, a, b, t) {
  const i = points.findIndex((p) => p.id === a.id);
  if (points[i + 1].id === b.id) return pointAt(points[i], points[i + 1], t);
  const mid = points[i + 1];
  const split = Math.min(1 - EPS, Math.max(EPS, projectOnSegment(mid, a, b).t));
  return t <= split ? pointAt(points[i], mid, t / split) : pointAt(mid, points[i + 2], (t - split) / (1 - split));
}

/**
 * Takes the branches along when a pipe moves: a route end joined partway along a piece that moved keeps its place on it, as
 * a share of the piece's length. A branch moves its own pieces with it, so branches of branches follow too.
 * @param {{ routes: Route[] }} page as it was @param {Route[]} changed the routes that moved, or got one new corner
 * @param {PointRef[]} [fixed] points that are placed already and are not taken along
 * @returns {Route[]} `changed` and the routes taken along, in that order
 */
export function carryBranches(page, changed, fixed = []) {
  const now = new Map(changed.map((r) => [r.id, r]));
  const key = (route, p) => `${route.id} ${p.id}`;
  const placed = new Set(fixed.map((f) => `${f.routeId} ${f.pointId}`));
  const joins = [];
  const shiftOf = ({ pipe, i, t }) => {
    const [a, b] = [pipe.points[i], pipe.points[i + 1]];
    const from = pointAt(a, b, t);
    const to = placeAfter(now.get(pipe.id).points, a, b, t);
    return { x: to.x - from.x, y: to.y - from.y };
  };
  /** Every route end joined partway along the pipe as it was. Worked out once per pipe. */
  const endsOn = new Map();
  const joinsOf = (id) => {
    if (endsOn.has(id)) return endsOn.get(id);
    const pipe = page.routes.find((r) => r.id === id);
    const box = boundingBox(pipe.points);
    const pad = JUNCTION_TOUCH_PT;
    const list = [];
    for (const route of page.routes) {
      for (const end of ['start', 'end']) {
        const p = end === 'start' ? route.points[0] : route.points.at(-1);
        if (!p || p.x < box.minX - pad || p.y < box.minY - pad || p.x > box.maxX + pad || p.y > box.maxY + pad) continue;
        const join = joinPartway(pipe, route, end);
        if (join) list.push({ pipe, route, end, p, i: join.i, t: projectOnSegment(p, pipe.points[join.i], pipe.points[join.i + 1]).t });
      }
    }
    endsOn.set(id, list);
    return list;
  };
  const findJoins = () => {
    const before = joins.length;
    for (const id of [...now.keys()]) {
      for (const found of joinsOf(id)) {
        const { route, end, p } = found;
        if (placed.has(key(route, p))) continue;
        const shift = shiftOf(found);
        if (Math.hypot(shift.x, shift.y) <= EPS) continue;
        // An end drawn as a few close points keeps its shape, and a loop stays closed.
        const pts = end === 'start' ? route.points : [...route.points].reverse();
        const away = pts.findIndex((q) => distance(p, q) > JUNCTION_TOUCH_PT);
        found.points = [...pts.slice(0, away < 0 ? pts.length : away), ...(isLoop(pts) ? [pts.at(-1)] : [])].filter((q) => !placed.has(key(route, q)));
        for (const q of found.points) placed.add(key(route, q));
        joins.push(found);
      }
    }
    return joins.length > before;
  };
  const settle = () => {
    let moved = false;
    for (const join of joins) {
      const shift = shiftOf(join);
      for (const q of join.points) {
        const route = now.get(join.route.id) ?? join.route;
        const at = route.points.find((r) => r.id === q.id);
        const to = { x: q.x + shift.x, y: q.y + shift.y };
        if (distance(at, to) <= EPS) continue;
        now.set(route.id, movePoint(route, q.id, to));
        moved = true;
      }
    }
    return moved;
  };
  // One pass per level of branches; routes joined to each other in a ring settle or stop at the limit.
  for (let pass = 0; pass < MAX_BRANCH_PASSES; pass++) {
    const found = findJoins();
    if (!settle() && !found) break;
  }
  return [...now.values()];
}

/** Adds a corner after the last point. @param {Route} route @param {Pt} pt @param {string} [id] @returns {Route} */
export function appendPoint(route, pt, id) {
  return pruneBends({ ...route, points: [...route.points, createRoutePt({ id, x: pt.x, y: pt.y })] });
}

/** Adds a corner before the first point. @param {Route} route @param {Pt} pt @param {string} [id] @returns {Route} */
export function prependPoint(route, pt, id) {
  return pruneBends({ ...route, points: [createRoutePt({ id, x: pt.x, y: pt.y }), ...route.points] });
}

// ---------------------------------------------------------------- splitting and merging

/** Two route ends this close (page points) are one corner when routes are joined. */
const JOIN_TOUCH_PT = 0.5;

/**
 * Cuts a route in two. `at` is a corner id, or `{ pointId, t }` anywhere on the segment that starts at that corner.
 * The first part keeps the id, name and colour; the second gets a new id, the next free name and the next colour of
 * `page` (anything with `routes`: the routes of the whole file; by default just the route itself). Both keep the scale. The two lengths add up to
 * the original, and every fitting stays where it is on the drawing, on exactly one part: one exactly at the cut goes to
 * the first. The cut becomes an end of both parts, so an elbow there is no longer counted: `lost` says how many of each
 * kind that cost. A correction made at the cut corner goes with it. Cutting at an end of the route gives null.
 * A pipe size set across the cut holds for both halves.
 * @param {Route} route @param {string | { pointId: string, t: number }} at
 * @param {{ page?: { routes: Route[] }, id?: string }} [options]
 * @returns {{ first: Route, second: Route, atCorner: boolean, lost: { count90: number, count45: number } } | null}
 */
export function splitRoute(route, at, { page, id } = {}) {
  const pts = route.points;
  let index = indexOfPoint(route, typeof at === 'string' ? at : at.pointId);
  let t = typeof at === 'string' ? 0 : Math.min(1, Math.max(0, at.t));
  if (index < 0) throw new RangeError('No such point on the route');
  if (index === pts.length - 1) t = 0;
  else {
    const len = distance(pts[index], pts[index + 1]);
    if (t * len <= EPS) t = 0;
    else if ((1 - t) * len <= EPS) {
      index += 1;
      t = 0;
    }
  }
  if (t === 0 && (index === 0 || index === pts.length - 1)) return null;
  const atCorner = t === 0;

  const cutA = createRoutePt({ ...(atCorner ? pts[index] : pointAt(pts[index], pts[index + 1], t)), id: atCorner ? pts[index].id : undefined });
  const cutB = createRoutePt({ x: cutA.x, y: cutA.y });
  const firstPts = atCorner ? pts.slice(0, index + 1) : [...pts.slice(0, index + 1), cutA];
  const secondPts = [cutB, ...pts.slice(index + 1)];

  const firstMarkers = [];
  const secondMarkers = [];
  for (const m of route.markers) {
    const k = indexOfPoint(route, m.pointId);
    if (k < 0) continue;
    if (k < index) firstMarkers.push(m);
    else if (k > index) secondMarkers.push(m);
    else if (atCorner) {
      // On the segment that starts at the cut corner: only a fitting right on the corner goes to the first part.
      if (m.t === 0) firstMarkers.push({ ...m, pointId: pts[index - 1].id, t: 1 });
      else secondMarkers.push({ ...m, pointId: cutB.id });
    } else if (m.t <= t) firstMarkers.push({ ...m, t: Math.min(1, m.t / t) });
    else secondMarkers.push({ ...m, pointId: cutB.id, t: Math.min(1, (m.t - t) / (1 - t)) });
  }

  const keep = (points) => {
    const ids = new Set(points.map((p) => p.id));
    return Object.fromEntries(Object.entries(route.bends ?? {}).filter(([id]) => ids.has(id)));
  };
  const first = pruneBends({ ...route, points: firstPts, bends: keep(firstPts), markers: firstMarkers });
  const context = page ?? { routes: [route] };
  const second = pruneBends(createRoute({
    id: id ?? createId('r'), name: nextName(context), color: nextColor(context), scaleId: route.scaleId,
    points: secondPts, bends: keep(secondPts), markers: secondMarkers,
  }));
  const before = elbows(route);
  const a = elbows(first);
  const b = elbows(second);
  const lost = { count90: before.count90 - a.count90 - b.count90, count45: before.count45 - a.count45 - b.count45 };
  const cut = polylineLength(firstPts);
  return {
    first: carrySizes(route, first, (pos) => pos),
    second: carrySizes(route, second, (pos) => pos - cut),
    atCorner,
    lost,
  };
}

/** The same route walked the other way: markers are re-expressed on the segment that now starts at their other end, and a tee's branch is seen from the new direction of travel. */
export function reverseRoute(route) {
  const pts = route.points;
  const markers = route.markers.flatMap((m) => {
    const k = indexOfPoint(route, m.pointId);
    return k < 0 || k >= pts.length - 1 ? [] : [{ ...m, pointId: pts[k + 1].id, t: 1 - m.t, ...(m.kind === 'size' ? { from: 1 - m.to, to: 1 - m.from } : {}), ...(m.branch ? { branch: reverseBranch(m.branch) } : {}) }];
  });
  return { ...route, points: [...pts].reverse(), markers };
}

/** The four ways to join two routes end to end, nearest first. @returns {{ aEnd: 'start'|'end', bEnd: 'start'|'end', gap: number }[]} */
export function endPairs(a, b) {
  const at = (route, end) => (end === 'start' ? route.points[0] : route.points.at(-1));
  const pairs = [];
  for (const aEnd of ['start', 'end']) for (const bEnd of ['start', 'end']) pairs.push({ aEnd, bEnd, gap: distance(at(a, aEnd), at(b, bEnd)) });
  return pairs.sort((x, y) => x.gap - y.gap);
}

/**
 * Which ends to join. If any pair of ends touches, that pair is used (the one nearest the pointer when two touch), so a
 * click can never lay a piece back over a route it already touches. Otherwise the nearest pair, unless the pointer is near
 * an end of either route: that end is then joined to the nearest end of the other route. The zone around an end is
 * `radiusPt` but never more than a third of that route's length, so on a short piece it cannot swallow the whole route.
 * @param {Route} a @param {Route} b @param {Pt|null} pointer @param {number} radiusPt
 */
export function chooseEnds(a, b, pointer, radiusPt) {
  const pairs = endPairs(a, b);
  const at = (route, end) => (end === 'start' ? route.points[0] : route.points.at(-1));
  const touching = pairs.filter((p) => p.gap <= JOIN_TOUCH_PT);
  if (touching.length) {
    if (!pointer || touching.length === 1) return touching[0];
    const near = (p) => distance(pointer, at(a, p.aEnd)) + distance(pointer, at(b, p.bEnd));
    return touching.reduce((best, p) => (near(p) < near(best) ? p : best));
  }
  if (!pointer) return pairs[0];
  let wanted = null;
  for (const [route, side] of [[a, 'a'], [b, 'b']]) {
    const zone = Math.min(radiusPt, polylineLength(route.points) / 3);
    for (const end of ['start', 'end']) {
      const d = distance(pointer, at(route, end));
      if (d <= zone && (!wanted || d < wanted.d)) wanted = { d, side, end };
    }
  }
  return wanted ? pairs.find((p) => p[wanted.side === 'a' ? 'aEnd' : 'bEnd'] === wanted.end) : pairs[0];
}

/**
 * True when an end of one route sits on the middle of the other (a branch), not on an end of it. Such routes cannot be one
 * continuous line.
 * @param {Route} a @param {Route} b @param {number} tolPt
 */
export function meetInMiddle(a, b, tolPt) {
  const onMiddle = (from, to) => [to.points[0], to.points.at(-1)].some((end) => {
    const near = projectOnPolyline(end, from.points);
    return near && near.distance <= tolPt && distance(end, from.points[0]) > tolPt && distance(end, from.points.at(-1)) > tolPt;
  });
  return onMiddle(a, b) || onMiddle(b, a);
}

/**
 * Joins `b` to `a` end to end, reversing either when that is what it takes. `aEnd` and `bEnd` say which end of each is
 * joined. Ends within JOIN_TOUCH_PT become one corner. Further apart, `join: 'straight'` adds a straight piece between them
 * (its length is `added`, in points; `closedBy` is the change in length from closing up ends that were a hair apart) and `join: 'touch'` refuses with a RangeError, so a gap is never bridged by accident.
 * The result keeps a's id, name, colour and scale; the routes must use the same scale. The corrections of both routes stay
 * with their corners.
 * @param {Route} a @param {Route} b
 * With `page`, routes whose own scales have the same ratio count as using the same scale; the caller prunes the entry left unused.
 * @param {{ aEnd?: 'start'|'end', bEnd?: 'start'|'end', join?: 'touch'|'straight', page?: object|null }} [options]
 * @returns {{ route: Route, added: number }}
 */
export function mergeRoutes(a, b, { aEnd = 'end', bEnd = 'start', join = 'touch', page = null } = {}) {
  if (a.id === b.id) throw new RangeError('A route cannot be joined to itself');
  if (!(page ? sameScale(page, a, b) : a.scaleId === b.scaleId)) throw new RangeError('The routes use different scales');
  const left = aEnd === 'end' ? a : reverseRoute(a);
  const right = bEnd === 'start' ? b : reverseRoute(b);
  const tail = left.points.at(-1);
  const head = right.points[0];
  const gap = distance(tail, head);
  const touching = gap <= JOIN_TOUCH_PT;
  if (!touching && join !== 'straight') throw new RangeError('The ends are apart; join with a straight piece to bridge them');
  const points = touching ? [...left.points, ...right.points.slice(1)] : [...left.points, ...right.points];
  const markers = [...left.markers, ...right.markers.map((m) => (touching && m.pointId === head.id ? { ...m, pointId: tail.id } : m))];
  const route = pruneBends({ ...left, points, bends: { ...right.bends, ...left.bends }, markers });
  // Closing up a small gap moves the join a little, which can change the length: `closedBy` is that change (signed, in points).
  const closedBy = touching ? polylineLength(points) - polylineLength(a.points) - polylineLength(b.points) : 0;
  return { route, added: touching ? 0 : gap, closedBy: Math.abs(closedBy) < 1e-9 ? 0 : closedBy };
}

/**
 * Whether `b` can be joined to `a`, and at which ends, for the merge preview and click. Never guesses: a refusal has a plain
 * reason. `pointer` (page point) chooses the ends as in `chooseEnds`; `tolPt` is how close an end counts as touching a route.
 * @param {{ scales: { id: string, n: number }[], activeScaleId?: string|null }} page @param {Route} a @param {Route} b
 * @param {{ pointer?: Pt|null, radiusPt: number, tolPt: number }} options
 * @returns {{ ok: true, aEnd: 'start'|'end', bEnd: 'start'|'end', gap: number, touching: boolean } | { ok: false, reason: string, short: string }}
 */
export function planMerge(page, a, b, { pointer = null, radiusPt, tolPt }) {
  if (!sameScale(page, a, b)) {
    const own = (r) => page.scales.find((x) => x.id === r.scaleId);
    const words = (r) => (r.scaleId === page.activeScaleId ? `uses the page scale (${scaleText(own(r).n)})` : `has its own scale (${scaleText(own(r).n)})`);
    const [sa, sb] = [own(a), own(b)];
    const hint = 'Give both the same scale first, with Scale for this route in the route\u2019s breakdown.';
    const reason = sa && sb
      ? `${a.name} ${words(a)} and ${b.name} ${words(b)}, so they can\u2019t be joined into one length. ${hint}`
      : `${sa ? b.name : a.name} has no scale and ${sa ? a.name : b.name} does, so they can\u2019t be joined into one length. ${hint}`;
    return { ok: false, reason, short: 'Different scales: can’t join' };
  }
  const { aEnd, bEnd, gap } = chooseEnds(a, b, pointer, radiusPt);
  const touching = gap <= JOIN_TOUCH_PT;
  if (!touching && meetInMiddle(a, b, tolPt)) {
    return {
      ok: false, short: 'Meet in the middle: can’t join',
      reason: 'These meet in the middle, so they can’t be one continuous line. The totals already add them together.',
    };
  }
  return { ok: true, aEnd, bEnd, gap, touching };
}

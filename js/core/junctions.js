// Junctions and the fitting counts of a route. Pure and never cached: call it whenever the page changes.
//
// Where the END of one route lies on another route that PASSES THROUGH that place (a corner, or anywhere along a
// segment, but not at the other route's own end), the passing route has one tee there, counted by itself. The branch
// route gets nothing at its end. At a corner (a counted elbow, including a swept bend) the tee is a "tee (branch)" and
// replaces the elbow; on a straight stretch, or a turn under 15 degrees, it is a "tee (straight)". A tee placed by
// hand follows the same shape rule, and counts once where it sits on an automatic junction.
//
// Touching means within JUNCTION_TOUCH_PT on paper, whatever the zoom. Routes that only meet end to end (two ends), and
// routes that merely cross, have no junction. Three or more ends at one place with no pipe passing count one tee, on the
// first of the two ends most nearly in line. An end that runs along the other pipe, instead of leaving it, makes no tee.
// A route that ends on its own middle, and a branch at the start of a closed loop, count a tee. A correction at a corner
// (route.bends) wins over the automatic tee there. Nothing here is stored.

import { classifyTurn, elbows, STRAIGHT_BELOW_DEG } from './bends.js';
import { distance, normalizeAngle, projectOnPolyline, projectOnSegment, segmentAngle } from './geometry.js';
import { markerPosition } from './route-edit.js';
import { branchFor, branchToward } from './tee-branch.js';
import { activeMarkers } from './valves.js';

/** A route end this close (page points) to another route touches it. */
export const JUNCTION_TOUCH_PT = 1;

/**
 * @typedef {import('./model.js').Route} Route
 * @typedef {'straight'|'branch'} TeeKind
 * @typedef {{ routeId: string, name: string, end: 'start'|'end' }} Branch
 * @typedef {{ kind: TeeKind, auto: boolean, x: number, y: number, index: number, markerId: string|null, pointId: string|null,
 *             branches: Branch[], branch?: import('./tee-branch.js').TeeBranch, replaces?: TeeInfo[] }} TeeInfo
 *   `index` is the segment the tee is on (the one that starts at points[index]); an automatic tee on a corner sits on the
 *   segment that starts there (or, at the last interior corner, the one before is never needed since ends are skipped).
 *   `pointId` is the corner a tee sits on, else null. `branches` lists the routes that start or end at an automatic tee.
 *   `branch` says which way the third opening points (see tee-branch.js), present only when it is known and fits the tee's
 *   shape: a hand-placed tee's stored value; for an automatic tee, worked out from the direction the branch routes leave in
 *   (left/right of this route's travel on a straight tee, ahead/behind on a corner tee), absent when they disagree or at a
 *   three-way meeting. `replaces` is on a hand-placed tee that takes over automatic ones: those, with their `branches`.
 */

const bounds = (pts, pad) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
};
const inside = (b, p) => p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;

/** A branch end within this many points of a counted corner, along the pipe it ends on, counts as being on that corner. */
const JUNCTION_CORNER_PT = 3;
/** An end that runs along the other pipe within this many degrees, instead of leaving it, makes no tee. */
const JUNCTION_ALONG_DEG = 15;
const SAME_PLACE_EPS = 1e-6;
const DIRECTION_MIN_PT = 0.5;

/** The point the route leaves `p` towards, which is its first point more than a noise distance away. */
function leavesTo(pts, end) {
  const p = end === 'start' ? pts[0] : pts.at(-1);
  for (let k = 1; k < pts.length; k++) {
    const q = end === 'start' ? pts[k] : pts[pts.length - 1 - k];
    if (distance(p, q) >= DIRECTION_MIN_PT) return q;
  }
  return null;
}

/**
 * The place along `pts` (segments `from` up to but not including `to`) that `p` touches: the nearest one, and where
 * two are equally near, one at a corner. Null when none is within the touch distance.
 * @returns {{ i: number, x: number, y: number, d: number, corner: boolean }|null}
 */
function touchedPass(p, pts, from, to) {
  let best = null;
  for (let i = from; i < to; i++) {
    const pr = projectOnSegment(p, pts[i], pts[i + 1]);
    if (pr.distance > JUNCTION_TOUCH_PT) continue;
    const corner = distance(p, pts[i]) <= JUNCTION_TOUCH_PT || distance(p, pts[i + 1]) <= JUNCTION_TOUCH_PT;
    if (!best || pr.distance < best.d - SAME_PLACE_EPS || (pr.distance <= best.d + SAME_PLACE_EPS && corner && !best.corner)) {
      best = { i, x: pr.x, y: pr.y, d: pr.distance, corner };
    }
  }
  return best;
}

/** True when the route's first and last point are one place: a closed loop. */
export const isLoop = (pts) => pts.length >= 3 && distance(pts[0], pts.at(-1)) <= JUNCTION_TOUCH_PT;

/**
 * Where the end `p` of a route (`end`, leaving towards `towards`) touches `route` as a pipe passing through, or null.
 * For the route's own end (`self`), only the stretch that does not include its own end segment counts, and not the
 * corner it shares with the next one, nor the other end of a loop. A pipe that the end runs along, instead of leaving
 * it, is no junction. A loop that something ends on at its start point is passed through there (`loopStart`).
 * @returns {{ i: number, x: number, y: number, k: number, loopStart: boolean }|null}
 */
function passOnRoute(route, p, towards, end, self) {
  const pts = route.points;
  if (pts.length < 2) return null;
  let hit;
  let loopStart = false;
  if (self) {
    const from = end === 'start' ? 1 : 0;
    const to = end === 'start' ? pts.length - 1 : pts.length - 2;
    if (to - from < 1) return null;
    hit = touchedPass(p, pts, from, to);
    if (!hit) return null;
    if (distance(hit, end === 'start' ? pts[1] : pts[pts.length - 2]) <= JUNCTION_TOUCH_PT) return null;
    if (distance(hit, end === 'start' ? pts.at(-1) : pts[0]) <= JUNCTION_TOUCH_PT) return null;
  } else {
    if (distance(p, pts[0]) <= JUNCTION_TOUCH_PT || distance(p, pts.at(-1)) <= JUNCTION_TOUCH_PT) {
      if (!isLoop(pts)) return null; // end to end
      loopStart = true;
    }
    hit = loopStart ? { i: 0, x: pts[0].x, y: pts[0].y } : touchedPass(p, pts, 0, pts.length - 1);
    if (!hit) return null;
  }
  let k = -1;
  if (loopStart) k = 0;
  else if (distance(hit, pts[hit.i]) <= JUNCTION_TOUCH_PT) k = hit.i;
  else if (distance(hit, pts[hit.i + 1]) <= JUNCTION_TOUCH_PT) k = hit.i + 1;
  if (towards && runsAlong(pts, hit.i, k, towards, p, loopStart)) return null;
  return { i: hit.i, x: hit.x, y: hit.y, k, loopStart };
}

/**
 * Where an end of `route` joins `pipe` partway along one of its straight pieces, or null: not within the touch distance of a
 * corner or an end of the pipe (that is a shared corner), and not when the end runs along it. The same test that counts tees. `i` is the piece, which starts at points[i].
 * @param {Route} pipe @param {Route} route @param {'start'|'end'} end @returns {{ i: number }|null}
 */
export function joinPartway(pipe, route, end) {
  const p = end === 'start' ? route.points[0] : route.points.at(-1);
  const pass = p && passOnRoute(pipe, p, leavesTo(route.points, end), end, pipe.id === route.id);
  if (!pass || pass.loopStart || (pass.k >= 0 && distance(p, pipe.points[pass.k]) <= JUNCTION_TOUCH_PT)) return null;
  return { i: pass.i };
}

/**
 * True when an end of `route` lies on `pipe` as on a pipe passing through (its own middle when they are the same route),
 * whether or not a tee is counted there. @param {Route} pipe @param {Route} route @param {'start'|'end'} end
 */
export function touchesPipe(pipe, route, end) {
  const p = end === 'start' ? route.points[0] : route.points.at(-1);
  return !!passOnRoute(pipe, p, leavesTo(route.points, end), end, pipe.id === route.id);
}

/**
 * The direction (degrees) the pipe goes on in from the place `at`, walking `pts` from index `k` back (`step` -1) or on (1):
 * that of the first segment that gets further than the touch distance from the place. Points closer than that are the place
 * itself (a corner drawn as two or three points), and a line drawn to one of them points nowhere useful. Null when there is none.
 */
function legAngle(pts, at, k, step) {
  for (let j = k + step; j >= 0 && j < pts.length; j += step) {
    if (distance(at, pts[j]) > JUNCTION_TOUCH_PT) return segmentAngle(pts[j - step], pts[j]);
  }
  return null;
}

/**
 * True when the end segment from `p` to `towards` runs along the pipe at the place instead of leaving it: it points
 * within the angle of the way the pipe goes on, from the place, in either direction (at a corner, along either leg).
 */
function runsAlong(pts, i, k, towards, p, loopStart) {
  const mine = segmentAngle(p, towards);
  let ways;
  if (loopStart) ways = [legAngle(pts, pts[0], pts.length - 1, -1), legAngle(pts, pts[0], 0, 1)];
  else if (k >= 0) ways = [legAngle(pts, pts[k], k, -1), legAngle(pts, pts[k], k, 1)];
  else ways = [pts[i], pts[i + 1]].filter((w) => distance(p, w) >= DIRECTION_MIN_PT).map((w) => segmentAngle(p, w));
  return ways.some((w) => w != null && Math.abs(normalizeAngle(mine - w)) <= JUNCTION_ALONG_DEG);
}

/** Every route end within the touch distance of `p`, but those of routes that are loops: `{ route, end, towards }`. */
function endsAt(page, p) {
  const out = [];
  for (const route of page.routes) {
    const pts = route.points;
    if (pts.length < 2 || isLoop(pts)) continue;
    for (const end of ['start', 'end']) {
      const q = end === 'start' ? pts[0] : pts.at(-1);
      if (distance(p, q) <= JUNCTION_TOUCH_PT) out.push({ route, end, towards: leavesTo(pts, end) });
    }
  }
  return out;
}

/**
 * Three or more route ends at one place with no pipe passing through make one tee: the two ends most nearly in line
 * are the passing pipe, the tee belongs to whichever of the two comes first in the list, and it is straight when that
 * pair turns less than 15 degrees, else a branch. Null when there is no such tee at `p`.
 * @returns {{ owner: Route, end: 'start'|'end', kind: TeeKind, others: { route: Route, end: 'start'|'end' }[] }|null}
 */
function endsGroupAt(page, p) {
  const ends = endsAt(page, p);
  if (new Set(ends.map((e) => e.route)).size < 3 || ends.some((e) => !e.towards)) return null;
  for (const route of page.routes) {
    if (route.points.length < 2) continue;
    const hit = touchedPass(p, route.points, 0, route.points.length - 1);
    if (!hit) continue;
    const pts = route.points;
    const atOwnEnd = distance(p, pts[0]) <= JUNCTION_TOUCH_PT || distance(p, pts.at(-1)) <= JUNCTION_TOUCH_PT;
    if (!atOwnEnd || isLoop(pts)) return null; // a pipe passes through
  }
  const order = new Map(page.routes.map((r, i) => [r, i]));
  let best = null;
  for (let a = 0; a < ends.length; a++) {
    for (let b = a + 1; b < ends.length; b++) {
      if (ends[a].route === ends[b].route) continue;
      const turn = 180 - Math.abs(normalizeAngle(segmentAngle(p, ends[a].towards) - segmentAngle(p, ends[b].towards)));
      const first = Math.min(order.get(ends[a].route), order.get(ends[b].route));
      const second = Math.max(order.get(ends[a].route), order.get(ends[b].route));
      if (!best || turn < best.turn - SAME_PLACE_EPS || (Math.abs(turn - best.turn) <= SAME_PLACE_EPS && (first < best.first || (first === best.first && second < best.second)))) {
        best = { turn, a, b, first, second };
      }
    }
  }
  const owner = ends[best.a].route === page.routes[best.first] ? ends[best.a] : ends[best.b];
  return {
    owner: owner.route, end: owner.end, kind: best.turn < STRAIGHT_BELOW_DEG - 1e-9 ? 'straight' : 'branch',
    others: ends.filter((e) => e !== owner).map((e) => ({ route: e.route, end: e.end })),
  };
}

/**
 * True when an end of `route` is at a junction that is counted elsewhere: it ends on a pipe that passes through, or it is
 * one of the ends of a three-way meeting. A tee placed by hand there is not counted.
 */
function endIsJunction(page, route, end) {
  const pts = route.points;
  const p = end === 'start' ? pts[0] : pts.at(-1);
  const towards = leavesTo(pts, end);
  if (page.routes.some((r) => passOnRoute(r, p, towards, end, r === route))) return true;
  return !!endsGroupAt(page, p);
}

/**
 * Automatic tees on `route` before they are checked against tees placed by hand.
 * `info` is `elbows(route)` for the route, passed in so it is worked out once.
 * @param {{ routes: Route[] }} page @param {Route} route @param {ReturnType<typeof elbows>} info
 * @returns {TeeInfo[]}
 */
function automaticTees(page, route, info) {
  const pts = route.points;
  if (pts.length < 2) return [];
  const box = bounds(pts, JUNCTION_TOUCH_PT);
  const first = pts[0];
  const last = pts.at(-1);
  const loop = isLoop(pts);
  /** @type {TeeInfo[]} */
  const tees = [];
  const byGroup = new Map();
  /** The directions (degrees) the branch routes of each tee leave in, to tell which way its third opening points. */
  const leaves = new Map();

  const add = (branch, hit, dir) => {
    const i = hit.i;
    // A corner the place is on, within a few points along the pipe of a counted corner, or inside one swept bend.
    let k = hit.loopStart ? -1 : hit.k;
    if (k < 0 && !hit.loopStart) {
      const near = [i, i + 1].filter((j) => distance(hit, pts[j]) <= JUNCTION_CORNER_PT && (info.byPoint.get(pts[j].id)?.shape ?? 'none') !== 'none');
      if (near.length) k = near.reduce((u, v) => (distance(hit, pts[u]) <= distance(hit, pts[v]) ? u : v));
    }
    let corner = k >= 0 ? info.byPoint.get(pts[k].id) : undefined;
    if (!corner && k < 0 && !hit.loopStart) {
      const a = info.byPoint.get(pts[i].id);
      const b = info.byPoint.get(pts[i + 1].id);
      if (a && b && a.lead === b.lead) corner = a;
    }
    if (corner) {
      if (!corner.auto) return; // a correction wins over the automatic tee
      const existing = byGroup.get(corner.lead);
      if (existing) {
        existing.branches.push(branch);
        leaves.get(existing).push(dir);
        return;
      }
      const lead = pts.findIndex((q) => q.id === corner.lead);
      const tee = {
        kind: corner.shape === 'none' ? 'straight' : 'branch', auto: true, x: pts[lead].x, y: pts[lead].y,
        index: Math.min(lead, pts.length - 2), markerId: null, pointId: corner.lead, branches: [branch],
      };
      byGroup.set(corner.lead, tee);
      leaves.set(tee, [dir]);
      tees.push(tee);
      return;
    }
    const at = hit.loopStart ? first : hit;
    const same = tees.find((t) => !t.pointId && distance(t, at) <= JUNCTION_TOUCH_PT);
    if (same) {
      same.branches.push(branch);
      leaves.get(same).push(dir);
      return;
    }
    let kind = 'straight';
    if (hit.loopStart) kind = classifyTurn(Math.abs(normalizeAngle(segmentAngle(pts.at(-2), last) - segmentAngle(first, pts[1])))) === 'none' ? 'straight' : 'branch';
    const tee = { kind, auto: true, x: at.x, y: at.y, index: hit.loopStart ? 0 : i, markerId: null, pointId: null, branches: [branch] };
    leaves.set(tee, [dir]);
    tees.push(tee);
  };

  for (const other of page.routes) {
    if (other.points.length < 2) continue;
    const self = other === route;
    for (const end of ['start', 'end']) {
      const p = end === 'start' ? other.points[0] : other.points.at(-1);
      if (!self && !inside(box, p)) continue;
      const towards = leavesTo(other.points, end);
      const hit = passOnRoute(route, p, towards, end, self);
      if (hit) add({ routeId: other.id, name: other.name, end }, hit, towards ? segmentAngle(p, towards) : null);
    }
  }
  // The third opening points where the branch routes leave. Branches that disagree give no direction.
  for (const [tee, dirs] of leaves) {
    const sides = new Set(dirs.map((d) => (d == null ? undefined : branchToward(route, tee, info.byPoint, d))));
    if (sides.size === 1 && !sides.has(undefined)) tee.branch = [...sides][0];
  }
  // Three or more ends at one place with nothing passing: one tee on the first of the two most nearly in line.
  for (const end of ['start', 'end']) {
    const p = end === 'start' ? first : last;
    if (loop && end === 'end') continue;
    const group = endsGroupAt(page, p);
    if (!group || group.owner !== route || group.end !== end) continue;
    tees.push({
      kind: group.kind, auto: true, x: p.x, y: p.y, index: end === 'start' ? 0 : pts.length - 2, markerId: null, pointId: null,
      branches: group.others.map((o) => ({ routeId: o.route.id, name: o.route.name, end: o.end })),
    });
  }
  return tees;
}

/** The point id a hand-placed tee sits on when it is on a corner (t = 0 on a point, or t = 1 on the one before), else null. */
function markerCorner(route, marker) {
  const pts = route.points;
  const k = pts.findIndex((p) => p.id === marker.pointId);
  if (k < 0) return null;
  if (marker.t <= 1e-6) return pts[k].id;
  if (marker.t >= 1 - 1e-6 && k + 1 < pts.length) return pts[k + 1].id;
  return null;
}

/**
 * The tees that other routes' ends make on this route by themselves, before a hand-placed tee takes one over: where a route
 * ends on this pipe, or three ends meet. @param {{ routes: Route[] }} page @param {Route} route @returns {TeeInfo[]}
 */
export function autoJunctions(page, route, options) {
  return automaticTees(page, route, elbows(route, options));
}

/**
 * Everything a route counts as fittings, with where each tee is. Elbows are the counted ones after tees replace them.
 * @param {{ routes: Route[] }} page the page the route is on (its other routes make the junctions)
 * @param {Route} route
 * @param {Parameters<typeof elbows>[1]} [options] passed to `elbows`
 * @returns {{ count90: number, count45: number, teesStraight: number, teesBranch: number, tees: TeeInfo[], byPoint: ReturnType<typeof elbows>['byPoint'] }}
 */
export function routeFittings(page, route, options) {
  const base = elbows(route, options);
  const pts = route.points;
  const auto = automaticTees(page, route, base);
  /** @type {TeeInfo[]} */
  const placed = [];
  for (const marker of activeMarkers(route)) {
    if (marker.kind !== 'tee') continue;
    const at = markerPosition(route, marker);
    if (!at) continue;
    // A tee on an end that is a junction counted elsewhere (on the pipe it ends on, or in a three-way meeting) is not counted.
    const onEnd = distance(at, pts[0]) <= JUNCTION_TOUCH_PT ? 'start' : distance(at, pts.at(-1)) <= JUNCTION_TOUCH_PT ? 'end' : null;
    if (onEnd && endIsJunction(page, route, onEnd)) continue;
    const pointId = markerCorner(route, marker);
    const info = pointId ? base.byPoint.get(pointId) : undefined;
    const tee = {
      kind: info && info.shape !== 'none' ? 'branch' : 'straight', auto: false, x: at.x, y: at.y,
      index: pts.findIndex((p) => p.id === marker.pointId), markerId: marker.id, pointId, branches: [],
    };
    const branch = branchFor(tee.kind, marker.branch);
    if (branch) tee.branch = branch;
    placed.push(tee);
  }
  // A tee placed by hand at an automatic junction counts once: the placed one is kept, and remembers which it replaces.
  const samePlace = (a, m) => (a.pointId && m.pointId && base.byPoint.get(m.pointId)?.lead === a.pointId) || distance(a, m) <= JUNCTION_TOUCH_PT;
  for (const m of placed) {
    const replaced = auto.filter((a) => samePlace(a, m));
    if (replaced.length) m.replaces = replaced;
  }
  const counted = auto.filter((a) => !placed.some((m) => samePlace(a, m)));
  const tees = [...placed, ...counted];
  const cornerTees = new Set(counted.filter((t) => t.pointId).flatMap((t) => base.byPoint.get(t.pointId).group));
  const final = cornerTees.size ? elbows(route, { ...options, teePoints: cornerTees }) : base;
  return {
    count90: final.count90, count45: final.count45, tees, byPoint: final.byPoint,
    teesStraight: tees.filter((t) => t.kind === 'straight').length,
    teesBranch: tees.filter((t) => t.kind === 'branch').length,
  };
}

/**
 * The tees on a route that exist because another route starts or ends on it. For drawing and for words.
 * @param {{ routes: Route[] }} page @param {Route} route @returns {TeeInfo[]}
 */
export function junctionTees(page, route) {
  return routeFittings(page, route).tees.filter((t) => t.auto);
}

/**
 * Every automatic junction on a page as keys that name who joins whom, so two states of a page can be compared.
 * @param {{ routes: Route[] }} page
 * @returns {Map<string, { passing: Route, branch: Branch, kind: TeeKind }>}
 */
export function junctionKeys(page) {
  const out = new Map();
  for (const route of page.routes) {
    for (const tee of junctionTees(page, route)) {
      for (const b of tee.branches) out.set(`${route.id}|${b.routeId}|${b.end}`, { passing: route, branch: b, kind: tee.kind });
    }
  }
  return out;
}

/**
 * What a hand-placed tee at `place` would be on this route: on a corner (a counted elbow) a branch, else straight. `index`,
 * `pointId` and `byPoint` are what `teeFrame` and `branchToward` (tee-branch.js) need to say which way it points.
 * @param {Route} route @param {{ pointId: string, t: number }} place
 * @returns {{ kind: TeeKind, index: number, pointId: string|null, byPoint: ReturnType<typeof elbows>['byPoint'] }}
 */
export function teeShapeAt(route, place) {
  const pointId = markerCorner(route, place);
  const { byPoint } = elbows(route);
  const info = pointId ? byPoint.get(pointId) : undefined;
  return { kind: info && info.shape !== 'none' ? 'branch' : 'straight', index: route.points.findIndex((p) => p.id === place.pointId), pointId, byPoint };
}

/** The kind of tee a hand-placed tee at `place` would be on this route. @param {Route} route @param {{ pointId: string, t: number }} place @returns {TeeKind} */
export function teeKindAt(route, place) {
  return teeShapeAt(route, place).kind;
}

/**
 * An end of `route` that stops just short of another route: more than the touch distance from it but within `radiusPt`, so it
 * looks joined and counts no tee. Ends that already touch another route, that are at a junction, or whose nearest place on the
 * other route is that route's own end (nothing to make a tee of) are not near misses. The nearest miss is returned.
 * @param {{ routes: Route[] }} page @param {Route} route @param {('start'|'end')[]} ends the ends to look at @param {number} radiusPt
 * @returns {{ end: 'start'|'end', other: Route, x: number, y: number, distance: number }|null}
 */
export function nearMiss(page, route, ends, radiusPt) {
  const pts = route.points;
  let best = null;
  for (const end of ends) {
    const p = end === 'start' ? pts[0] : pts.at(-1);
    if (!p || pts.length < 2) continue;
    let touching = false;
    let miss = null;
    for (const other of page.routes) {
      if (other === route || other.points.length < 2) continue;
      const near = projectOnPolyline(p, other.points);
      if (near.distance <= JUNCTION_TOUCH_PT) touching = true;
      else if (near.distance <= radiusPt && !(distance(near, other.points[0]) <= JUNCTION_TOUCH_PT || distance(near, other.points.at(-1)) <= JUNCTION_TOUCH_PT)
        && (!miss || near.distance < miss.distance)) miss = { end, other, x: near.x, y: near.y, distance: near.distance };
    }
    if (!touching && miss && (!best || miss.distance < best.distance)) best = miss;
  }
  return best;
}

/**
 * The automatic tee that counts an end of `route` that is at a junction, and the route that has it: where the end ends on
 * a pipe passing through, that pipe's tee; in a three-way meeting, the owner's. Null when the end is not at a junction, or
 * is not at `at`. A tee placed by hand on such an end is not counted, so a click there is sent to this one instead.
 * @param {{ routes: Route[] }} page @param {Route} route @param {{ x: number, y: number }} at a place on the route
 * @returns {{ route: Route, tee: TeeInfo }|null}
 */
export function junctionTeeAtEnd(page, route, at) {
  const pts = route.points;
  const end = distance(at, pts[0]) <= JUNCTION_TOUCH_PT ? 'start' : distance(at, pts.at(-1)) <= JUNCTION_TOUCH_PT ? 'end' : null;
  if (!end || !endIsJunction(page, route, end)) return null;
  for (const other of page.routes) {
    for (const tee of routeFittings(page, other).tees) {
      if (tee.auto && tee.branches.some((b) => b.routeId === route.id && b.end === end)) return { route: other, tee };
    }
  }
  return null;
}

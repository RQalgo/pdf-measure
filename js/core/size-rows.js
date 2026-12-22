// Pipe sizes along a route, as the breakdown shows them: the route cut into stretches, the sizes of those (core/pipe-sizes.js),
// and the runs of a breakdown given a size each, split where the user put a point at a change of size. Pure.
//
// A part is a stretch: the piece of a run between two of the user's own points (or fittings). A size the user sets is kept on
// the route as a marker `{ kind: 'size', pointId, t, dn }` in the middle of a part, so it moves with the pipe through every
// edit, and holds for that part.

import { itemSpans, routeBreakdown } from './breakdown.js';
import { distance, pointAt, polylineLength } from './geometry.js';
import { createMarker } from './model.js';
import { guessSizes } from './pipe-sizes.js';

/** Runs shorter than this (page points) have no size of their own. */
const MIN_STRETCH_PT = 0.01;
/** A shorter piece between points (placed almost on each other) is not a part: it goes with the piece beside it. */
const MIN_PART_PT = 1;
const EPS_PT = 1e-6;
const RANK = { guess: 1, label: 2, user: 3 };

/** @typedef {import('./pipe-sizes.js').PipeSize} PipeSize */
/** @typedef {{ from: number, to: number, a: {x:number,y:number}, b: {x:number,y:number} }} Stretch  `from`/`to`: page points along the route */
/** @typedef {{ stretches: Stretch[], sizes: (PipeSize|null)[] }} RouteSizes */
/** @typedef {{ from: number, to: number }} Span */

/** How far along the polyline each of its points is. */
function alongOf(pts) {
  const along = new Array(pts.length);
  for (let i = 0; i < pts.length; i++) along[i] = i ? along[i - 1] + distance(pts[i - 1], pts[i]) : 0;
  return along;
}

/** The first index from `lo` to `hi` for which `past` holds, where it holds for every later one too. */
function firstWhere(lo, hi, past) {
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (past(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** The segment `pos` points along the route falls on, and how far along it (0 to 1). `along` is `alongOf` its points. */
function placeAt(along, pos) {
  const i = firstWhere(0, along.length - 2, (k) => along[k + 1] > pos);
  const len = along[i + 1] - along[i];
  return { index: i, t: len ? Math.min(1, Math.max(0, (pos - along[i]) / len)) : 0 };
}

/** The points from `from` to `to` of one run as parts: `{ from, to }`, with `main` the longest piece, which gives the direction. */
function partsOf(cuts) {
  const parts = [];
  for (let i = 1; i < cuts.length; i++) {
    const piece = [cuts[i - 1], cuts[i]];
    const last = parts.at(-1);
    if (last && (piece[1] - piece[0] < MIN_PART_PT || last.to - last.from < MIN_PART_PT)) {
      last.to = piece[1];
      if (piece[1] - piece[0] > last.main[1] - last.main[0]) last.main = piece;
    } else parts.push({ from: piece[0], to: piece[1], main: piece });
  }
  return parts;
}

/**
 * The route cut into parts at its points and at the fittings of its breakdown `b`.
 * @param {import('./model.js').Route} route @param {import('./breakdown.js').RouteBreakdown} b
 * @returns {Stretch[]}
 */
export function stretchesOf(route, b) {
  const pts = route.points;
  if (pts.length < 2) return [];
  const along = alongOf(pts);
  const fittings = itemSpans(b).filter((span, i) => span && b.items[i].type === 'fitting').map((span) => span.from);
  const at = (pos) => {
    const { index, t } = placeAt(along, pos);
    return pointAt(pts[index], pts[index + 1], t);
  };
  const out = [];
  let from = 0;
  let next = 0; // the first point of the route past `from`
  for (const to of [...fittings, along.at(-1)].sort((x, y) => x - y)) {
    if (to - from < MIN_STRETCH_PT) continue;
    const cuts = [from];
    for (; next < along.length && along[next] < to; next++) if (along[next] > from) cuts.push(along[next]);
    cuts.push(to);
    out.push(...partsOf(cuts).map((part) => ({ from: part.from, to: part.to, a: at(part.main[0]), b: at(part.main[1]) })));
    from = to;
  }
  return out;
}

/**
 * The parts of one run (`span`), grouped into rows. A new row starts where the sizes of two touching parts differ and either
 * one was set by the user, or each is read from a label or set by the user, or carried from such a size on its own side.
 */
function groups(all, { from, to }) {
  const middle = (k) => (all[k].from + all[k].to) / 2;
  const first = firstWhere(0, all.length, (k) => middle(k) >= from);
  const parts = all.slice(first, firstWhere(first, all.length, (k) => middle(k) > to));
  /** Whether part `i`, or one of the same size next to it going `step`, has a size from a label or the user. */
  const firm = (i, step) => {
    for (let k = i; parts[k]?.size?.dn === parts[i].size.dn; k += step) if (parts[k].size.how !== 'guess') return true;
    return false;
  };
  const out = [];
  parts.forEach((part, i) => {
    const a = parts[i - 1]?.size;
    const b = part.size;
    const change = !!a && !!b && a.dn !== b.dn && (a.how === 'user' || b.how === 'user' || (firm(i - 1, -1) && firm(i, 1)));
    if (!out.length) out.push({ from, to, parts: [] });
    else if (change) {
      out.at(-1).to = part.from;
      out.push({ from: part.from, to, parts: [] });
    }
    out.at(-1).parts.push(part);
  });
  return out;
}

/** The one size of a row: a size set by the user wins over a label, a label over a guess, and then the most length. */
function rowSize(parts) {
  const sized = parts.filter((p) => p.size);
  if (!sized.length) return null;
  const rank = Math.max(...sized.map((p) => RANK[p.size.how]));
  const best = sized.filter((p) => RANK[p.size.how] === rank);
  const length = (p) => p.to - p.from;
  const total = (dn) => best.reduce((sum, p) => sum + (p.size.dn === dn ? length(p) : 0), 0);
  const { dn } = best.reduce((a, b) => (total(b.size.dn) > total(a.size.dn) ? b : a)).size;
  const { how, why } = best.filter((p) => p.size.dn === dn).reduce((a, b) => (length(b) > length(a) ? b : a)).size;
  return { dn, how, why };
}

/** The size markers of a route with how far along it each one sits, in that order. */
function sizeMarkers(route, along = alongOf(route.points)) {
  const index = new Map(route.points.map((p, i) => [p.id, i]));
  return (route.markers ?? []).filter((m) => m.kind === 'size').flatMap((marker) => {
    const i = index.get(marker.pointId);
    return i === undefined || i >= along.length - 1 ? [] : [{ marker, pos: along[i] + marker.t * (along[i + 1] - along[i]) }];
  }).sort((x, y) => x.pos - y.pos);
}

/** Whether `pos` falls on a part; a place where two parts meet belongs to the second. `end` is the route's length. */
const inPart = (pos, { from, to }, end) => pos >= from - EPS_PT && (pos < to - EPS_PT || to >= end - EPS_PT);

/** The markers of `sizeMarkers` that lie on a part. */
function markersOn(markers, part, end) {
  const out = [];
  for (let k = firstWhere(0, markers.length, (i) => markers[i].pos >= part.from - EPS_PT); k < markers.length && inPart(markers[k].pos, part, end); k++) out.push(markers[k]);
  return out;
}

const middleOf = (s) => (s.from + s.to) / 2;

/**
 * The size the user set on each stretch: from the marker on it that is nearest its middle. A stretch without one takes the
 * size of the nearest stretch that has one with none of the route's own points between them, so a size still covers the
 * whole pipe between two points when a tee has since cut it.
 */
function userSizes(route, stretches) {
  const along = alongOf(route.points);
  const markers = sizeMarkers(route, along);
  const end = along.at(-1);
  const out = stretches.map((s) => {
    const off = (m) => Math.abs(m.pos - middleOf(s));
    const on = markersOn(markers, s, end);
    return on.length ? on.reduce((a, b) => (off(b) < off(a) ? b : a)).marker.dn : undefined;
  });
  const atPoint = (pos) => along[firstWhere(0, along.length, (k) => along[k] > pos - MIN_PART_PT)] < pos + MIN_PART_PT;
  const own = [...out];
  let first = 0;
  stretches.forEach((s, last) => {
    if (last < stretches.length - 1 && !atPoint(s.to)) return;
    const sized = [];
    for (let i = first; i <= last; i++) if (own[i]) sized.push(i);
    let k = 0; // the nearest sized stretch only moves forwards
    for (let i = first; sized.length && i <= last; i++) {
      const off = (j) => Math.abs(middleOf(stretches[sized[j]]) - middleOf(stretches[i]));
      while (k + 1 < sized.length && off(k + 1) < off(k)) k += 1;
      out[i] = own[sized[k]];
    }
    first = last + 1;
  });
  return out;
}

/**
 * The sizes of every route of a page.
 * @param {ReturnType<typeof import('./pipe-sizes.js').createEvidence>} evidence
 * @param {import('./model.js').PageData} page @param {number|null} n the page scale, 1:n, for a route that has none of its own
 * @returns {Map<string, RouteSizes>} by route id
 */
export function pageSizes(evidence, page, n) {
  const cache = new Map();
  const routes = page.routes.map((route) => {
    const b = routeBreakdown(page, route, undefined, cache);
    const stretches = stretchesOf(route, b);
    const user = userSizes(route, stretches);
    return { id: route.id, n: b.scaleN, stretches, asked: stretches.map((s, i) => (user[i] ? { ...s, user: user[i] } : s)) };
  });
  const sizes = guessSizes(evidence, routes.map((r) => ({ id: r.id, n: r.n, stretches: r.asked })), { n });
  return new Map(routes.map((r) => [r.id, { stretches: r.stretches, sizes: sizes.get(r.id) }]));
}

/**
 * A breakdown with a `size` on every run (null when there is nothing to go by) and the `parts` it is made of, each
 * `{ from, to, size }`. A run becomes several, with a 'size-change' between them, at a point where the size changes (see
 * `groups`); each of those has `piece`, its place among them from 0. Without `entry` the breakdown is returned as it is.
 * @param {import('./breakdown.js').RouteBreakdown} b @param {RouteSizes|null|undefined} entry
 */
export function sizedBreakdown(b, entry) {
  if (!entry) return b;
  const spans = itemSpans(b);
  const all = entry.stretches.map((s, i) => ({ from: s.from, to: s.to, size: entry.sizes[i] }));
  const items = b.items.flatMap((item, k) => {
    if (item.type !== 'run') return [item];
    const rows = groups(all, spans[k]);
    if (!rows.length) return [{ ...item, size: null, parts: [{ ...spans[k], size: null }] }];
    return rows.flatMap((row, i) => {
      const pt = row.to - row.from;
      const share = pt / item.pt;
      const run = { type: 'run', m: item.m == null ? null : item.m * share, mm: item.mm * share, pt, size: rowSize(row.parts), parts: row.parts };
      if (rows.length > 1) run.piece = i;
      return i ? [{ type: 'fitting', kind: 'size-change', auto: true }, run] : [run];
    });
  });
  return { ...b, items };
}

/** `route` with one size marker more in the middle of each of `sized`: `{ from, to, dn }`. */
function withSizes(route, sized) {
  if (!sized.length) return route;
  const along = alongOf(route.points);
  const added = sized.map((p) => {
    const { index, t } = placeAt(along, middleOf(p));
    return createMarker({ kind: 'size', pointId: route.points[index].id, t, dn: p.dn });
  });
  return { ...route, markers: [...route.markers, ...added] };
}

/**
 * The route with the size of some parts set, or given back to the app (`dn` null): their markers are replaced by one in the
 * middle of each. The route itself is returned when that would change nothing.
 * @param {import('./model.js').Route} route @param {Span[]} parts of a run of `sizedBreakdown` @param {number|null} dn
 */
export function setSize(route, parts, dn) {
  const along = alongOf(route.points);
  const markers = sizeMarkers(route, along);
  const found = parts.map((p) => markersOn(markers, p, along.at(-1)));
  if (found.every((on) => (dn == null ? !on.length : on.length === 1 && on[0].marker.dn === dn))) return route;
  const gone = new Set(found.flat().map((m) => m.marker.id));
  const bare = { ...route, markers: route.markers.filter((m) => !gone.has(m.id)) };
  return dn == null ? bare : withSizes(bare, parts.map((p) => ({ from: p.from, to: p.to, dn })));
}

/** The stretches of a route on its page, with the size the user set on each. */
function userStretches(page, route) {
  const context = { scales: [], ...page, routes: [route, ...(page?.routes ?? []).filter((r) => r.id !== route.id)] };
  const stretches = stretchesOf(route, routeBreakdown(context, route));
  return { stretches, user: userSizes(route, stretches) };
}

const withoutSizes = (route) => ({ ...route, markers: route.markers.filter((m) => m.kind !== 'size') });

/**
 * After part of a route has been cut away: `next` is what is left of `route` from `lo` to `hi` points along it. Every part
 * with a size set by the user that reaches into what is left keeps it there; a part that is gone takes its size with it.
 * @param {{ routes?: import('./model.js').Route[], scales?: object[] }|null} page the page the route is on, for the tees
 *   other routes make on it
 * @param {import('./model.js').Route} route @param {import('./model.js').Route} next @param {number} lo @param {number} hi
 */
export function keepSizes(page, route, next, lo, hi) {
  if (!route.markers.some((m) => m.kind === 'size')) return next;
  const { stretches, user } = userStretches(page, route);
  return withSizes(withoutSizes(next), stretches.flatMap((s, i) => {
    const from = Math.max(s.from, lo);
    const to = Math.min(s.to, hi);
    return user[i] && to - from > Math.min(MIN_PART_PT, s.to - s.from) - EPS_PT ? [{ from: from - lo, to: to - lo, dn: user[i] }] : [];
  }));
}

/**
 * After a corner has been added: `next` is `route` with a new point inside segment `index`. Every part of `next` takes the
 * size the user set on the part of `route` it comes from, so both sides of the new point keep it.
 * @param {Parameters<typeof keepSizes>[0]} page
 * @param {import('./model.js').Route} route @param {import('./model.js').Route} next @param {number} index
 */
export function splitSizes(page, route, next, index) {
  if (!route.markers.some((m) => m.kind === 'size')) return next;
  const old = userStretches(page, route);
  const before = alongOf(route.points);
  const after = alongOf(next.points);
  // The new point may be away from the old segment (a dragged midpoint): the two new segments share its length in proportion.
  const share = (before[index + 1] - before[index]) / (after[index + 2] - after[index] || 1);
  const origin = (pos) => {
    if (pos <= after[index]) return pos;
    if (pos >= after[index + 2]) return pos - after[index + 2] + before[index + 1];
    return before[index] + (pos - after[index]) * share;
  };
  const bare = withoutSizes(next);
  return withSizes(bare, userStretches(page, bare).stretches.flatMap((s) => {
    const k = old.stretches.findIndex((o) => inPart(origin(middleOf(s)), o, before.at(-1)));
    return old.user[k] ? [{ from: s.from, to: s.to, dn: old.user[k] }] : [];
  }));
}

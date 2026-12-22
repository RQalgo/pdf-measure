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

const alongOf = (pts) => pts.reduce((out, p, i) => [...out, i ? out[i - 1] + distance(pts[i - 1], p) : 0], []);

/** The segment `pos` points along the route falls on, and how far along it (0 to 1). */
function placeAt(pts, pos) {
  const along = alongOf(pts);
  let i = 0;
  while (i < pts.length - 2 && along[i + 1] <= pos) i += 1;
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
    const { index, t } = placeAt(pts, pos);
    return pointAt(pts[index], pts[index + 1], t);
  };
  const out = [];
  let from = 0;
  for (const to of [...fittings, along.at(-1)].sort((x, y) => x - y)) {
    if (to - from < MIN_STRETCH_PT) continue;
    const cuts = [from, ...along.filter((p) => p > from && p < to), to];
    out.push(...partsOf(cuts).map((part) => ({ from: part.from, to: part.to, a: at(part.main[0]), b: at(part.main[1]) })));
    from = to;
  }
  return out;
}

/**
 * The parts of one run (`span`), grouped into rows. A new row starts where the sizes of two touching parts differ and either
 * one was set by the user, or each is read from a label or set by the user, or carried from such a size on its own side.
 */
function groups(entry, { from, to }) {
  const parts = entry.stretches.map((s, i) => ({ from: s.from, to: s.to, size: entry.sizes[i] }))
    .filter((p) => (p.from + p.to) / 2 >= from && (p.from + p.to) / 2 <= to);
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

/** The size markers of a route with how far along it each one sits. */
function sizeMarkers(route) {
  const along = alongOf(route.points);
  return (route.markers ?? []).filter((m) => m.kind === 'size').flatMap((marker) => {
    const i = route.points.findIndex((p) => p.id === marker.pointId);
    return i < 0 || i >= route.points.length - 1 ? [] : [{ marker, pos: along[i] + marker.t * (along[i + 1] - along[i]) }];
  });
}

/** Whether `pos` falls on a part; a place where two parts meet belongs to the second. `end` is the route's length. */
const inPart = (pos, { from, to }, end) => pos >= from - EPS_PT && (pos < to - EPS_PT || to >= end - EPS_PT);

/** The size the user set on each stretch, from the markers of the route: the one nearest the middle counts. */
function userSizes(route, stretches) {
  const markers = sizeMarkers(route);
  const end = polylineLength(route.points);
  return stretches.map((s) => {
    const middle = (s.from + s.to) / 2;
    const [nearest] = markers.filter((m) => inPart(m.pos, s, end)).sort((x, y) => Math.abs(x.pos - middle) - Math.abs(y.pos - middle));
    return nearest?.marker.dn;
  });
}

/**
 * The sizes of every route of a page.
 * @param {ReturnType<typeof import('./pipe-sizes.js').createEvidence>} evidence
 * @param {import('./model.js').PageData} page @param {number|null} n the page scale, 1:n
 * @returns {Map<string, RouteSizes>} by route id
 */
export function pageSizes(evidence, page, n) {
  const cache = new Map();
  const routes = page.routes.map((route) => {
    const stretches = stretchesOf(route, routeBreakdown(page, route, undefined, cache));
    const user = userSizes(route, stretches);
    return { id: route.id, stretches, asked: stretches.map((s, i) => (user[i] ? { ...s, user: user[i] } : s)) };
  });
  const sizes = guessSizes(evidence, routes.map((r) => ({ id: r.id, stretches: r.asked })), { n });
  return new Map(routes.map((r) => [r.id, { stretches: r.stretches, sizes: sizes.get(r.id) }]));
}

/**
 * A breakdown with a `size` on every run (null when there is nothing to go by) and the `parts` it is made of, each
 * `{ from, to, size }`. A run becomes several, with a 'size-change' between them, at a point where the size changes (see
 * `groups`). Without `entry` the breakdown is returned as it is.
 * @param {import('./breakdown.js').RouteBreakdown} b @param {RouteSizes|null|undefined} entry
 */
export function sizedBreakdown(b, entry) {
  if (!entry) return b;
  const spans = itemSpans(b);
  const items = b.items.flatMap((item, k) => {
    if (item.type !== 'run') return [item];
    const rows = groups(entry, spans[k]);
    if (!rows.length) return [{ ...item, size: null, parts: [{ ...spans[k], size: null }] }];
    return rows.flatMap((row, i) => {
      const pt = row.to - row.from;
      const share = pt / item.pt;
      const run = { type: 'run', m: item.m == null ? null : item.m * share, mm: item.mm * share, pt, size: rowSize(row.parts), parts: row.parts };
      return i ? [{ type: 'fitting', kind: 'size-change', auto: true }, run] : [run];
    });
  });
  return { ...b, items };
}

/**
 * The route with the size of some parts set, or given back to the app (`dn` null): their markers are replaced by one in the
 * middle of each.
 * @param {import('./model.js').Route} route @param {Span[]} parts of a run of `sizedBreakdown` @param {number|null} dn
 */
export function setSize(route, parts, dn) {
  const end = polylineLength(route.points);
  const gone = new Set(sizeMarkers(route).filter((m) => parts.some((p) => inPart(m.pos, p, end))).map((m) => m.marker.id));
  const added = dn == null ? [] : parts.map((p) => {
    const { index, t } = placeAt(route.points, (p.from + p.to) / 2);
    return createMarker({ kind: 'size', pointId: route.points[index].id, t, dn });
  });
  return { ...route, markers: [...route.markers.filter((m) => !gone.has(m.id)), ...added] };
}

/**
 * After part of a route has been cut away: `next` is what is left of `route` from `lo` to `hi` points along it. Every part
 * with a size set by the user that reaches into what is left keeps it there; a part that is gone takes its size with it.
 * @param {{ routes?: import('./model.js').Route[], scales?: object[] }|null} page the page the route is on, for the tees
 *   other routes make on it
 * @param {import('./model.js').Route} route @param {import('./model.js').Route} next @param {number} lo @param {number} hi
 */
export function keepSizes(page, route, next, lo, hi) {
  if (!route.markers.some((m) => m.kind === 'size')) return next;
  const context = { scales: [], ...page, routes: [route, ...(page?.routes ?? []).filter((r) => r.id !== route.id)] };
  const stretches = stretchesOf(route, routeBreakdown(context, route));
  const user = userSizes(route, stretches);
  let out = { ...next, markers: next.markers.filter((m) => m.kind !== 'size') };
  stretches.forEach((s, i) => {
    const from = Math.max(s.from, lo);
    const to = Math.min(s.to, hi);
    if (user[i] && to - from > Math.min(MIN_PART_PT, s.to - s.from) - EPS_PT) out = setSize(out, [{ from: from - lo, to: to - lo }], user[i]);
  });
  return out;
}

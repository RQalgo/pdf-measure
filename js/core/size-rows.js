// Pipe sizes along a route, as the breakdown shows them: the route cut into stretches, the sizes of those (core/pipe-sizes.js),
// and the runs of a breakdown given a size each, split where the user put a point at a change of size. Pure.
//
// A part is a stretch: the piece of a run between two of the user's own points (or fittings). A size the user sets is kept on
// the route as a marker `{ kind: 'size', pointId, t, dn, from, to }`: `from` and `to` are the extent it was set for, as
// fractions of its segment, and `t` is their middle. It sizes the parts whose middle lies in that extent, so it moves with
// the pipe through every edit and both halves keep it when a tee appears on it later. Extents never overlap.

import { itemSpans, routeBreakdown } from './breakdown.js';
import { distance, pointAt } from './geometry.js';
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

/**
 * The extents of the route that the user sized, as page points along it, in order.
 * @returns {{ marker: import('./model.js').Marker, from: number, to: number, dn: number }[]}
 */
function sizedExtents(route, along = alongOf(route.points)) {
  const index = new Map(route.points.map((p, i) => [p.id, i]));
  return (route.markers ?? []).filter((m) => m.kind === 'size').flatMap((marker) => {
    const i = index.get(marker.pointId);
    if (i === undefined || i >= along.length - 1) return [];
    const len = along[i + 1] - along[i];
    return [{ marker, from: along[i] + marker.from * len, to: along[i] + marker.to * len, dn: marker.dn }];
  }).sort((x, y) => x.from - y.from);
}

const middleOf = (s) => (s.from + s.to) / 2;
const overlap = (a, b) => Math.min(a.to, b.to) - Math.max(a.from, b.from);

/** The size the user set on each stretch: that of the extent its middle lies in. */
function userSizes(route, stretches) {
  const extents = sizedExtents(route);
  return stretches.map((s) => {
    const middle = middleOf(s);
    const found = extents[firstWhere(0, extents.length, (i) => extents[i].to >= middle - EPS_PT)];
    return found && found.from <= middle + EPS_PT ? found.dn : undefined;
  });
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

/** `route` with a marker for each of `extents` (`{ from, to, dn }` along it), one per segment an extent reaches into. */
function withSizes(route, extents) {
  if (!extents.length) return route;
  const along = alongOf(route.points);
  const added = extents.flatMap((extent) => {
    const out = [];
    for (let i = firstWhere(0, along.length - 1, (k) => along[k + 1] > extent.from); i < along.length - 1 && along[i] < extent.to; i++) {
      const piece = { from: Math.max(extent.from, along[i]), to: Math.min(extent.to, along[i + 1]) };
      if (piece.to - piece.from < MIN_STRETCH_PT) continue;
      const len = along[i + 1] - along[i];
      const from = Math.max(0, (piece.from - along[i]) / len);
      const to = Math.min(1, (piece.to - along[i]) / len);
      out.push(createMarker({ kind: 'size', pointId: route.points[i].id, t: (from + to) / 2, dn: extent.dn, from, to }));
    }
    return out;
  });
  return { ...route, markers: [...route.markers, ...added] };
}

/**
 * The route with the size of some parts set, or given back to the app (`dn` null): exactly those stretches are cut out of
 * the extents sized before, and each gets an extent of its own. The route itself is returned when that would change nothing.
 * @param {import('./model.js').Route} route @param {Span[]} parts of a run of `sizedBreakdown` @param {number|null} dn
 */
export function setSize(route, parts, dn) {
  const extents = sizedExtents(route);
  const reaches = (a, b) => overlap(a, b) >= MIN_STRETCH_PT;
  const covered = (p) => extents.reduce((sum, e) => sum + (e.dn === dn ? Math.max(0, overlap(e, p)) : 0), 0) > p.to - p.from - MIN_STRETCH_PT;
  if (dn == null ? !parts.some((p) => extents.some((e) => reaches(e, p))) : parts.every(covered)) return route;
  const hit = extents.filter((e) => parts.some((p) => reaches(e, p)));
  const left = parts.reduce((kept, p) => kept.flatMap((e) => (reaches(e, p)
    ? [{ ...e, to: p.from }, { ...e, from: p.to }].filter((rest) => rest.to - rest.from >= MIN_STRETCH_PT)
    : [e])), hit);
  const gone = new Set(hit.map((e) => e.marker.id));
  const bare = { ...route, markers: route.markers.filter((m) => !gone.has(m.id)) };
  return withSizes(bare, [...left, ...(dn == null ? [] : parts.map((p) => ({ from: p.from, to: p.to, dn })))]);
}

/**
 * After an edit that changes the route's segments: `next` gets the sized extents of `route`, each end moved to where
 * `place` says that spot of `route` now is along `next`. What falls off either end of `next` is gone.
 * @param {import('./model.js').Route} route @param {import('./model.js').Route} next @param {(pos: number) => number} place
 */
export function carrySizes(route, next, place) {
  if (!route.markers.some((m) => m.kind === 'size')) return next;
  const bare = { ...next, markers: next.markers.filter((m) => m.kind !== 'size') };
  return withSizes(bare, sizedExtents(route).map((e) => ({ from: place(e.from), to: place(e.to), dn: e.dn })));
}

// A route written out as a sequence: straight runs and the fittings between them, in the order a pipe fitter would
// walk it. Pure and never cached. It builds on `routeFittings` (elbows, noise runs, corrections, automatic and
// hand-placed tees) and the scale of totals.js, so its counts and lengths are the same numbers the totals show.

import { distance, normalizeAngle, polylineLength, segmentAngle } from './geometry.js';
import { formatMetres, formatPaperMm, roundHalf } from './format.js';
import { JUNCTION_TOUCH_PT, autoJunctions, routeFittings } from './junctions.js';
import { metres, ptToMm } from './scale.js';
import { ownScaleOf, scaleText } from './scale-ops.js';

/**
 * @typedef {{ type: 'run', m: number|null, mm: number, pt: number }
 *   | { type: 'fitting', kind: '90'|'45'|'tee-straight'|'tee-branch', side?: 'left'|'right', branch?: 'left'|'right'|'ahead'|'behind', auto: boolean }
 *   | { type: 'note', text: string }} BreakdownItem
 *   A run has `m` (real metres, null without a scale), `mm` (on paper) and `pt` (page points). A fitting has `side`
 *   for elbows and branch tees, as seen on the drawing in the direction of travel. A tee also has `branch` when its third opening
 *   points a known way: 'left'/'right' on a tee (straight), 'ahead' (inlet at straight) or 'behind' (inlet at branch) on a tee (branch).
 * @typedef {{ count90: number, count45: number, teesStraight: number, teesBranch: number }} FittingCounts
 * @typedef {{ name: string, total: number|null, paperMm: number, lengthPt: number, scaleN: number|null, ownScaleN: number|null,
 *   items: BreakdownItem[], counts: FittingCounts }} RouteBreakdown
 *   `ownScaleN` is the ratio when the route has a scale of its own (not the page's), else null.
 */

/** Positions closer than this (page points) along the route are one place. */
const SAME_PLACE_PT = 1e-6;

const scaleN = (page, scaleId) => {
  if (scaleId == null) return null;
  const scale = (page.scales ?? []).find((s) => s.id === scaleId);
  return scale && Number.isFinite(scale.n) && scale.n > 0 ? scale.n : null;
};

/** Which way a turn goes as seen on the page. y grows downwards, so a positive angle is a turn to the right. */
const sideOf = (turn) => (turn > 0 ? 'right' : turn < 0 ? 'left' : undefined);

/**
 * The signed turn of a group of corners (the points of one elbow, noise run or swept bend), in degrees: the direction
 * leaving the group against the direction entering it.
 */
function groupTurn(pts, group) {
  const first = pts.findIndex((p) => p.id === group[0]);
  const last = pts.findIndex((p) => p.id === group.at(-1));
  if (first < 1 || last < 0 || last >= pts.length - 1) return 0;
  return normalizeAngle(segmentAngle(pts[last], pts[last + 1]) - segmentAngle(pts[first - 1], pts[first]));
}

/** @param {{ routes: import('./model.js').Route[] }} page @param {import('./model.js').Route} route */
function fittingsOf(page, route, options, cache) {
  if (!cache) return routeFittings(page, route, options);
  if (!cache.has(route)) cache.set(route, routeFittings(page, route, options));
  return cache.get(route);
}

/** The notes for an end of the route that starts or ends on another route (that route owns the tee). */
function endNotes(page, route, options, cache) {
  const notes = { start: null, end: null };
  for (const other of page.routes ?? []) {
    if (other === route) continue;
    // The automatic tees, not the counted ones: a tee placed by hand takes the count over, but the route still starts there.
    const key = `auto:${other.id}`;
    if (cache && !cache.has(key)) cache.set(key, autoJunctions(page, other, options));
    for (const tee of cache ? cache.get(key) : autoJunctions(page, other, options)) {
      for (const b of tee.branches) {
        if (b.routeId === route.id && !notes[b.end]) notes[b.end] = `${b.end === 'start' ? 'starts' : 'ends'} on ${other.name}`;
      }
    }
  }
  return notes;
}

/**
 * The breakdown of one route, walked from its first point to its last.
 * @param {{ scales: { id: string, n: number }[], routes?: import('./model.js').Route[] }} page
 * @param {import('./model.js').Route} route
 * @param {{ mergeWithinPt?: number }} [options] passed to `routeFittings`
 * @param {Map} [cache] `routeFittings` results by route, to share between the routes of one page
 * @returns {RouteBreakdown}
 */
export function routeBreakdown(page, route, options, cache) {
  const pts = route.points;
  const n = scaleN(page, route.scaleId);
  const lengthPt = polylineLength(pts);
  const along = [0];
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + distance(pts[i - 1], pts[i]));
  const at = (i) => along[Math.max(0, Math.min(i, pts.length - 1))];
  const pageWithRoutes = { ...page, routes: page.routes ?? [route] };

  const fit = fittingsOf(pageWithRoutes, route, options, cache);
  /** @type {{ pos: number, item: BreakdownItem }[]} */
  const found = [];
  for (const [id, info] of fit.byPoint) {
    if (id !== info.lead || info.kind === 'none') continue;
    found.push({ pos: at(pts.findIndex((p) => p.id === id)), item: { type: 'fitting', kind: info.kind, side: sideOf(groupTurn(pts, info.group)), auto: info.auto } });
  }
  for (const tee of fit.tees) {
    const corner = tee.pointId ? fit.byPoint.get(tee.pointId) : null;
    let pos;
    let side;
    if (corner) {
      pos = at(pts.findIndex((p) => p.id === corner.lead));
      side = sideOf(groupTurn(pts, corner.group));
    } else {
      pos = at(tee.index) + distance(pts[Math.min(Math.max(tee.index, 0), pts.length - 1)], tee);
      // A branch tee that is on no corner has a turn of this route only where a closed loop starts: the last segment into
      // the first. Where routes meet three ways (the route just ends there) this route has no turn, so no side is given.
      const closed = pts.length >= 3 && distance(pts[0], pts.at(-1)) <= JUNCTION_TOUCH_PT;
      if (tee.kind === 'branch' && closed && tee.index === 0) side = sideOf(normalizeAngle(segmentAngle(pts[0], pts[1]) - segmentAngle(pts.at(-2), pts.at(-1))));
    }
    const item = { type: 'fitting', kind: tee.kind === 'branch' ? 'tee-branch' : 'tee-straight', auto: tee.auto };
    if (tee.kind === 'branch' && side) item.side = side;
    if (tee.branch) item.branch = tee.branch;
    found.push({ pos, item });
  }
  found.sort((a, b) => a.pos - b.pos);

  /** @type {BreakdownItem[]} */
  const items = [];
  const run = (pt) => {
    if (pt > SAME_PLACE_PT) items.push({ type: 'run', m: n == null ? null : metres(pt, n), mm: ptToMm(pt), pt });
  };
  let done = 0;
  for (const { pos, item } of found) {
    const p = Math.min(Math.max(pos, done), lengthPt);
    run(p - done);
    done = p;
    if (!item.side) delete item.side;
    items.push(item);
  }
  run(lengthPt - done);

  if (pts.length >= 2) {
    const notes = endNotes(pageWithRoutes, route, options, cache);
    if (notes.start) items.unshift({ type: 'note', text: notes.start });
    if (notes.end) items.push({ type: 'note', text: notes.end });
  }
  return {
    name: route.name, total: n == null ? null : metres(lengthPt, n), paperMm: ptToMm(lengthPt), lengthPt, scaleN: n, ownScaleN: ownScaleOf(page, route)?.n ?? null, items,
    counts: { count90: fit.count90, count45: fit.count45, teesStraight: fit.teesStraight, teesBranch: fit.teesBranch },
  };
}

const KIND_WORDS = { 90: '90° elbow', 45: '45° elbow', 'tee-straight': 'tee (straight)', 'tee-branch': 'tee (branch)' };

const INLET_WORDS = { ahead: 'inlet at straight', behind: 'inlet at branch' };

/** One item as words: "3.00 m", "90° elbow right", "tee (straight), branch left", "tee (branch) right, inlet at straight", "starts on Route 1". @param {BreakdownItem} item @param {boolean} scaled */
export function itemText(item, scaled = true) {
  if (item.type === 'run') return scaled ? formatMetres(item.m) : formatPaperMm(item.mm);
  if (item.type === 'note') return item.text;
  const base = item.side ? `${KIND_WORDS[item.kind]} ${item.side}` : KIND_WORDS[item.kind];
  if (!item.branch) return base;
  return item.kind === 'tee-straight' ? `${base}, branch ${item.branch}` : `${base}, ${INLET_WORDS[item.branch]}`;
}

/** The total, as "6.00 m total", or "120.0 mm on paper (no scale)" when the route has no scale. @param {RouteBreakdown} b */
export function totalText(b) {
  return b.scaleN == null ? `${formatPaperMm(b.paperMm)} on paper (no scale)` : `${formatMetres(b.total)} total`;
}

/**
 * One line: "6.00 m total = 3.00 m > 90° elbow right > 2.00 m > 90° elbow left > 1.00 m". With `withName`, "Route 2: " comes first.
 * A route without a scale gives its runs in paper millimetres.
 * @param {RouteBreakdown} b @param {{ withName?: boolean }} [options]
 */
export function breakdownText(b, { withName = false } = {}) {
  const own = b.ownScaleN != null ? ` (own scale ${scaleText(b.ownScaleN)})` : '';
  const head = `${withName ? `${b.name}${own}: ` : ''}${totalText(b)}`;
  return b.items.length ? `${head} = ${b.items.map((i) => itemText(i, b.scaleN != null)).join(' > ')}` : head;
}

/**
 * For a dialog: the heading line, then one item per line, numbered. @param {RouteBreakdown} b
 */
export function breakdownLines(b) {
  return [`${b.name}: ${totalText(b)}`, ...b.items.map((i, k) => `${k + 1}. ${itemText(i, b.scaleN != null)}`)].join('\n');
}

/**
 * Where each item sits along the route, in page points from its first point: `{ from, to }` for a run, `{ from, to: from }`
 * for a fitting, null for a note. Runs and fittings follow each other, so the spans tile the route. @param {RouteBreakdown} b
 */
export function itemSpans(b) {
  let at = 0;
  return b.items.map((item) => {
    if (item.type === 'note') return null;
    const from = at;
    if (item.type === 'run') at += item.pt;
    return { from, to: at };
  });
}

/** The points of the polyline from `from` to `to` points along it (both clamped), cut exactly at those distances. @param {{ x: number, y: number }[]} pts */
export function routeSlice(pts, from, to) {
  const out = [];
  let at = 0;
  const lo = Math.max(0, Math.min(from, to));
  const hi = Math.max(from, to);
  const lerp = (a, b, d) => ({ x: a.x + ((b.x - a.x) * d) / distance(a, b), y: a.y + ((b.y - a.y) * d) / distance(a, b) });
  for (let i = 1; i < pts.length; i++) {
    const len = distance(pts[i - 1], pts[i]);
    if (at + len > lo && at < hi && len > 0) {
      const a = at < lo ? lerp(pts[i - 1], pts[i], lo - at) : pts[i - 1];
      const b = at + len > hi ? lerp(pts[i - 1], pts[i], hi - at) : pts[i];
      if (!out.length) out.push({ x: a.x, y: a.y });
      out.push({ x: b.x, y: b.y });
    }
    at += len;
  }
  return out;
}

/**
 * A quiet line when the steps as shown (each rounded by itself) do not add up to the total as shown, else null.
 * @param {RouteBreakdown} b
 */
export function roundingNote(b) {
  const runs = b.items.filter((i) => i.type === 'run');
  if (runs.length < 2) return null;
  const scaled = b.scaleN != null;
  const digits = scaled ? 2 : 1;
  const units = (v) => Math.round(roundHalf(v, digits) * 10 ** digits);
  const sum = runs.reduce((acc, r) => acc + units(scaled ? r.m : r.mm), 0);
  if (sum === units(scaled ? b.total : b.paperMm)) return null;
  return `Each step is rounded to ${scaled ? '0.01 m' : '0.1 mm'}, so they may not add up exactly.`;
}

const emptyTotals = () => ({ routes: 0, unscaledRoutes: 0, metres: null, paperMm: 0, count90: 0, count45: 0, teesStraight: 0, teesBranch: 0 });

function addTo(sum, b) {
  sum.routes += 1;
  sum.paperMm += b.paperMm;
  sum.count90 += b.counts.count90;
  sum.count45 += b.counts.count45;
  sum.teesStraight += b.counts.teesStraight;
  sum.teesBranch += b.counts.teesBranch;
  if (b.total == null) sum.unscaledRoutes += 1;
  else sum.metres = (sum.metres ?? 0) + b.total;
}

/**
 * Every route of a page, with the same totals as `pageTotals`.
 * @param {import('./model.js').PageData} page @param {{ mergeWithinPt?: number }} [options]
 */
export function pageBreakdown(page, options) {
  const cache = new Map();
  const routes = (page.routes ?? []).map((r) => routeBreakdown(page, r, options, cache));
  const totals = emptyTotals();
  for (const b of routes) addTo(totals, b);
  return { routes, totals };
}

/**
 * Every route of a file, grouped by page (page numbers from 1, pages without routes left out), with the summed counts
 * of `projectTotals({ documents: [doc] })`.
 * @param {{ pages: Record<string, import('./model.js').PageData> }} doc @param {{ mergeWithinPt?: number }} [options]
 */
export function fileBreakdown(doc, options) {
  const pages = Object.entries(doc.pages)
    .map(([key, page]) => ({ number: Number(key) + 1, page }))
    .filter(({ page }) => (page.routes ?? []).length)
    .sort((a, b) => a.number - b.number)
    .map(({ number, page }) => ({ number, ...pageBreakdown(page, options) }));
  const totals = { ...emptyTotals(), pages: pages.length };
  for (const p of pages) {
    for (const key of ['routes', 'unscaledRoutes', 'paperMm', 'count90', 'count45', 'teesStraight', 'teesBranch']) totals[key] += p.totals[key];
    if (p.totals.metres != null) totals.metres = (totals.metres ?? 0) + p.totals.metres;
  }
  return { pages, totals };
}

/**
 * The file's breakdowns as text for a dialog: a "Page n" line, then one line per route.
 * @param {ReturnType<typeof fileBreakdown>} file
 */
export function fileBreakdownText(file) {
  return file.pages.map((p) => [`Page ${p.number}`, ...p.routes.map((b) => breakdownText(b, { withName: true }))].join('\n')).join('\n\n');
}

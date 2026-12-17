// Lengths and counts for a route, a quick measurement or a whole page. Always computed from the current data and
// never cached, so a changed scale or an edited point is reflected the next time any of these is called.

import { distance, polylineLength } from './geometry.js';
import { routeFittings } from './junctions.js';
import { metres, ptToMm } from './scale.js';

/**
 * @typedef {{ lengthPt: number, metres: number|null, paperMm: number, n: number|null }} LengthSummary
 * @typedef {LengthSummary & { count90: number, count45: number, teesStraight: number, teesBranch: number }} RouteSummary
 */

/** Length of a route along its points, in page points. @param {{ points: { x: number, y: number }[] }} route */
export function routeLengthPt(route) {
  return polylineLength(route.points);
}

/** The N of the scale with this id on the page, or null when there is none. */
function scaleN(page, scaleId) {
  if (scaleId == null) return null;
  const scale = (page.scales ?? []).find((s) => s.id === scaleId);
  return scale && Number.isFinite(scale.n) && scale.n > 0 ? scale.n : null;
}

export function lengthSummary(page, scaleId, lengthPt) {
  const n = scaleN(page, scaleId);
  return { lengthPt, metres: n == null ? null : metres(lengthPt, n), paperMm: ptToMm(lengthPt), n };
}

/**
 * Everything the results panel shows for one route. `metres` and `n` are null when the route has no scale (or its
 * scale was removed); `paperMm` is always there.
 * The counts take the page's other routes into account: a route that starts on this one gives it a tee.
 * @param {{ scales: { id: string, n: number }[], routes?: import('./model.js').Route[] }} page
 * @param {import('./model.js').Route} route
 * @param {{ mergeWithinPt?: number }} [options] passed to `elbows`
 * @returns {RouteSummary}
 */
export function routeSummary(page, route, options) {
  const { count90, count45, teesStraight, teesBranch } = routeFittings({ routes: page.routes ?? [] }, route, options);
  return { ...lengthSummary(page, route.scaleId, routeLengthPt(route)), count90, count45, teesStraight, teesBranch };
}

/**
 * The same for a two-point measurement. Measurements are kept out of route totals and have no fittings.
 * @param {{ scales: { id: string, n: number }[] }} page
 * @param {import('./model.js').Measure} measure
 * @returns {LengthSummary}
 */
export function measureSummary(page, measure) {
  return lengthSummary(page, measure.scaleId, distance(measure.a, measure.b));
}

/**
 * Totals over every route on a page. `metres` is null when no route has a scale. Routes without a scale add to `unscaledRoutes` and `paperMm` but not to
 * `metres`, so the caller can say the total is incomplete. Quick measurements are not included.
 * @param {import('./model.js').PageData} page
 * @param {{ mergeWithinPt?: number }} [options]
 */
export function pageTotals(page, options) {
  const totals = { routes: 0, unscaledRoutes: 0, metres: null, paperMm: 0, count90: 0, count45: 0, teesStraight: 0, teesBranch: 0 };
  for (const route of page.routes ?? []) {
    const s = routeSummary(page, route, options);
    totals.routes += 1;
    totals.paperMm += s.paperMm;
    totals.count90 += s.count90;
    totals.count45 += s.count45;
    totals.teesStraight += s.teesStraight;
    totals.teesBranch += s.teesBranch;
    if (s.metres == null) totals.unscaledRoutes += 1;
    else totals.metres = (totals.metres ?? 0) + s.metres;
  }
  return totals;
}

/**
 * Totals over every route of every file given, in the shape of `pageTotals` (plus `pages`, how many pages have a route). Lengths
 * are summed at full precision, so rounding happens once, when the total is shown. A route with no scale is not in `metres`, but
 * its fittings are in the counts, and `unscaledRoutes` says how many there are. Used for one file (`{ documents: [doc] }`) and by
 * the save file's summary.
 * @param {{ documents: { pages: Record<string, import('./model.js').PageData> }[] }} project
 * @param {{ mergeWithinPt?: number }} [options]
 */
export function projectTotals(project, options) {
  const sum = { routes: 0, unscaledRoutes: 0, metres: null, paperMm: 0, count90: 0, count45: 0, teesStraight: 0, teesBranch: 0, pages: 0 };
  for (const doc of project.documents) {
    for (const page of Object.values(doc.pages)) {
      const t = pageTotals(page, options);
      if (!t.routes) continue;
      sum.pages += 1;
      for (const key of ['routes', 'unscaledRoutes', 'paperMm', 'count90', 'count45', 'teesStraight', 'teesBranch']) sum[key] += t[key];
      if (t.metres != null) sum.metres = (sum.metres ?? 0) + t.metres;
    }
  }
  return sum;
}

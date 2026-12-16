// What a route's results say, as plain data and as tab-separated text for a spreadsheet. Pure: no DOM, no store.
//
// Copied text uses a point for decimals and no thousands separators, so Excel reads every number as a number.
// A route with no scale is copied with its length on paper, labelled as such, and never as metres.

import { DEFAULT_NOISE_PT, STRAIGHT_BELOW_DEG, elbows } from './bends.js';
import { distance } from './geometry.js';
import { scaleText } from './scale-ops.js';
import { routeSummary } from './totals.js';

/** A cell of copied text: no tab or line break may survive, or the cell would split. */
const cell = (text) => String(text).replace(/[\t\r\n]+/g, ' ').trim();

/** Metres with two decimals, or paper millimetres with one, as plain numbers. */
export const plainMetres = (m) => (Math.round(m * 100) / 100 + 0).toFixed(2);
export const plainMm = (mm) => (Math.round(mm * 10) / 10 + 0).toFixed(1);

/**
 * How many straight runs a route has: the stretches between real turns. A turn counts when it is 15 degrees or more
 * (a swept bend of several small close turns counts once, as in the elbow count). Whatever the user decided an elbow
 * counts as does not change this: a corner marked "not an elbow" still ends a run.
 * @param {{ points: { id: string, x: number, y: number }[] }} route
 * @returns {number}
 */
export function straightRuns(route) {
  // Points that are one click count once, as in the elbow count.
  const distinct = [];
  for (const p of route.points) if (!distinct.length || distance(distinct.at(-1), p) >= DEFAULT_NOISE_PT) distinct.push(p);
  if (distinct.length < 2) return 0;
  const { byPoint } = elbows({ points: route.points, bends: {} });
  const turning = new Set();
  for (const info of byPoint.values()) if (info.angle >= STRAIGHT_BELOW_DEG - 1e-9) turning.add(info.lead);
  return 1 + turning.size;
}

/**
 * Everything the results block shows for one route.
 * @param {import('./model.js').PageData} page
 * @param {import('./model.js').Route} route
 */
export function routeResult(page, route) {
  const summary = routeSummary(page, route);
  const scale = route.scaleId == null ? null : page.scales.find((s) => s.id === route.scaleId) ?? null;
  return { name: route.name, summary, scale, runs: straightRuns(route), scaled: summary.metres != null };
}

/**
 * The selected route as item / value / unit rows. `context` adds the file and page it is on.
 * @param {import('./model.js').PageData} page @param {import('./model.js').Route} route
 * @param {{ fileName?: string, pageNumber?: number }} [context]
 */
export function routeCopyText(page, route, { fileName, pageNumber } = {}) {
  const r = routeResult(page, route);
  const s = r.summary;
  const rows = [['Item', 'Value', 'Unit'], ['Route', r.name, '']];
  if (fileName) rows.push(['File', fileName, '']);
  if (pageNumber) rows.push(['Page', String(pageNumber), '']);
  rows.push(r.scaled ? ['Length', plainMetres(s.metres), 'm'] : ['Length on paper (no scale)', plainMm(s.paperMm), 'mm']);
  rows.push(
    ['90° elbows', String(s.count90), ''],
    ['45° elbows', String(s.count45), ''],
    ['Tees', String(s.tees), ''],
    ['Valves', String(s.valves), ''],
    ['Straight runs', String(r.runs), ''],
    ['Scale', r.scale ? scaleText(r.scale.n) : 'none, length is paper mm', ''],
  );
  return rows.map((row) => row.map(cell).join('\t')).join('\n');
}

/**
 * Every route on the page as a table with a header row. Length (m) is empty for a route with no scale; its paper
 * length is always in its own column, and its scale column says so.
 * @param {import('./model.js').PageData} page
 */
export function routesTableText(page) {
  const rows = [['Route', 'Length (m)', 'Paper length (mm)', '90° elbows', '45° elbows', 'Tees', 'Valves', 'Scale']];
  for (const route of page.routes) {
    const r = routeResult(page, route);
    const s = r.summary;
    rows.push([
      r.name, r.scaled ? plainMetres(s.metres) : '', plainMm(s.paperMm),
      String(s.count90), String(s.count45), String(s.tees), String(s.valves),
      r.scale ? scaleText(r.scale.n) : 'none, paper mm only',
    ]);
  }
  return rows.map((row) => row.map(cell).join('\t')).join('\n');
}

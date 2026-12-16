// What a route's results say, as plain data and as tab-separated text for a spreadsheet. Pure: no DOM, no store.
//
// Copied text uses a point for decimals and no thousands separators, so Excel reads every number as a number.
// A route with no scale is copied with its length on paper, labelled as such, and never as metres.

import { DEFAULT_NOISE_PT, STRAIGHT_BELOW_DEG, elbows } from './bends.js';
import { roundHalf } from './format.js';
import { distance } from './geometry.js';
import { pageTotals, routeSummary } from './totals.js';
import { unscaledNote } from './totals-text.js';

/** A cell of copied text: no tab or line break may survive, or the cell would split. */
const clean = (text) => String(text).replace(/[\t\r\n]+/g, ' ').trim();

/**
 * A cell that must stay text in a spreadsheet (a route or file name): `{ text }`. Other cells are plain strings and are
 * left for the spreadsheet to read as numbers.
 */
const asText = (text) => ({ text: clean(text) });
const cellText = (c) => (typeof c === 'string' ? clean(c) : c.text);

/** Metres with two decimals, or paper millimetres with one, as plain numbers, rounded the way the screen rounds. */
export const plainMetres = (m) => (roundHalf(m, 2) + 0).toFixed(2);
export const plainMm = (mm) => (roundHalf(mm, 1) + 0).toFixed(1);

/** N as a plain number: "50", "37.5". */
const plainN = (n) => String(Math.round(n * 1e4) / 1e4);

/**
 * Rows of cells as tab-separated text. A name that starts with = + - or @ gets a leading apostrophe, so a spreadsheet
 * does not run it as a formula.
 * @param {(string | { text: string })[][]} rows
 */
export function rowsToPlain(rows) {
  return rows.map((row) => row.map((c) => {
    const text = cellText(c);
    return typeof c !== 'string' && /^[=+\-@]/.test(text) ? `'${text}` : text;
  }).join('\t')).join('\n');
}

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
 * The route as item / value / unit rows. Name and file cells are `{ text }` cells. `context` adds the file and page.
 * @param {import('./model.js').PageData} page @param {import('./model.js').Route} route
 * @param {{ fileName?: string, pageNumber?: number }} [context]
 */
export function routeCopyRows(page, route, { fileName, pageNumber } = {}) {
  const r = routeResult(page, route);
  const s = r.summary;
  const rows = [['Item', 'Value', 'Unit'], ['Route', asText(r.name), '']];
  if (fileName) rows.push(['File', asText(fileName), '']);
  if (pageNumber) rows.push(['Page', String(pageNumber), '']);
  rows.push(r.scaled ? ['Length', plainMetres(s.metres), 'm'] : ['Length on paper (no scale)', plainMm(s.paperMm), 'mm']);
  rows.push(
    ['90° elbows', String(s.count90), ''],
    ['45° elbows', String(s.count45), ''],
    ['Tees', String(s.tees), ''],
    ['Valves', String(s.valves), ''],
    ['Straight runs', String(r.runs), ''],
    ['Scale 1:N', r.scale ? plainN(r.scale.n) : 'none, length is paper mm', ''],
  );
  return rows;
}

/**
 * Every route on the page as rows with a header. Length (m) is empty for a route with no scale; its paper length is
 * always in its own column. The scale column holds N alone ("Scale 1:N" is the header), or says there is none. The last row is
 * the total of the page.
 * @param {import('./model.js').PageData} page
 */
export function routesTableRows(page) {
  const rows = [['Route', 'Length (m)', 'Paper length (mm)', '90° elbows', '45° elbows', 'Tees', 'Valves', 'Scale 1:N']];
  for (const route of page.routes) {
    const r = routeResult(page, route);
    const s = r.summary;
    rows.push([
      asText(r.name), r.scaled ? plainMetres(s.metres) : '', plainMm(s.paperMm),
      String(s.count90), String(s.count45), String(s.tees), String(s.valves),
      r.scale ? plainN(r.scale.n) : 'none, paper mm only',
    ]);
  }
  if (page.routes.length) {
    // The total row says what it is, and says so when a route without a scale is left out of its length.
    const t = pageTotals(page);
    rows.push([
      asText(`TOTAL, ${page.routes.length === 1 ? '1 route' : `${page.routes.length} routes`}`), t.metres != null ? plainMetres(t.metres) : '', plainMm(t.paperMm),
      String(t.count90), String(t.count45), String(t.tees), String(t.valves),
      unscaledNote(t) ? asText(unscaledNote(t)) : '',
    ]);
  }
  return rows;
}

export const routeCopyText = (page, route, context) => rowsToPlain(routeCopyRows(page, route, context));
export const routesTableText = (page) => rowsToPlain(routesTableRows(page));

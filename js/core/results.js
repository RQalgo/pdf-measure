// What a route's results say, as plain data and as tab-separated text for a spreadsheet. Pure: no DOM, no store.
//
// Copied text uses a point for decimals and no thousands separators, so Excel reads every number as a number.
// A route with no scale is copied with its length on paper, labelled as such, and never as metres.

import { DEFAULT_NOISE_PT } from './bends.js';
import { roundHalf } from './format.js';
import { distance } from './geometry.js';
import { lengthSummary, pageTotals, routeSummary } from './totals.js';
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
 * Everything the results block shows for one route.
 * @param {import('./model.js').PageData} page
 * @param {import('./model.js').Route} route
 */
export function routeResult(page, route) {
  const summary = routeSummary(page, route);
  const scale = route.scaleId == null ? null : page.scales.find((s) => s.id === route.scaleId) ?? null;
  return { name: route.name, summary, scale, scaled: summary.metres != null };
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
    ['Tees (straight)', String(s.teesStraight), ''],
    ['Tees (branch)', String(s.teesBranch), ''],
    ['Scale 1:N', r.scale ? plainN(r.scale.n) : 'none, length is paper mm', ''],
  );
  // One row per stretch between two clicked points, in route order, so the pieces can be checked against the drawing.
  let number = 0;
  route.points.forEach((p, i) => {
    const next = route.points[i + 1];
    if (!next || distance(p, next) < DEFAULT_NOISE_PT) return;
    const seg = lengthSummary(page, route.scaleId, distance(p, next));
    rows.push([`Segment ${++number}`, r.scaled ? plainMetres(seg.metres) : plainMm(seg.paperMm), r.scaled ? 'm' : 'mm']);
  });
  return rows;
}

/**
 * Every route on the page as rows with a header. Length (m) is empty for a route with no scale; its paper length is
 * always in its own column. The scale column holds N alone ("Scale 1:N" is the header), or says there is none. The last row is
 * the total of the page.
 * @param {import('./model.js').PageData} page
 */
export function routesTableRows(page) {
  const rows = [['Route', 'Length (m)', 'Paper length (mm)', '90° elbows', '45° elbows', 'Tees (straight)', 'Tees (branch)', 'Scale 1:N']];
  for (const route of page.routes) {
    const r = routeResult(page, route);
    const s = r.summary;
    rows.push([
      asText(r.name), r.scaled ? plainMetres(s.metres) : '', plainMm(s.paperMm),
      String(s.count90), String(s.count45), String(s.teesStraight), String(s.teesBranch),
      r.scale ? plainN(r.scale.n) : 'none, paper mm only',
    ]);
  }
  if (page.routes.length) {
    // The total row says what it is, and says so when a route without a scale is left out of its length.
    const t = pageTotals(page);
    rows.push([
      asText(`TOTAL, ${page.routes.length === 1 ? '1 route' : `${page.routes.length} routes`}`), t.metres != null ? plainMetres(t.metres) : '', plainMm(t.paperMm),
      String(t.count90), String(t.count45), String(t.teesStraight), String(t.teesBranch),
      unscaledNote(t) ? asText(unscaledNote(t)) : '',
    ]);
  }
  return rows;
}

export const routeCopyText = (page, route, context) => rowsToPlain(routeCopyRows(page, route, context));
export const routesTableText = (page) => rowsToPlain(routesTableRows(page));

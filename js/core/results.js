// What a route's results say, and the Export table of a file, as plain data and as tab-separated text for a spreadsheet. Pure: no DOM, no store.
//
// Copied text uses a point for decimals and no thousands separators, so Excel reads every number as a number.
// A route with no scale is copied with its length on paper, labelled as such, and never as metres.

import { roundHalf } from './format.js';
import { pageTotals, projectTotals, routeSummary } from './totals.js';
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
 * The Export table of a file: one row per route of every page, with its page, then one empty row and the totals. Columns: Page, Route, Length (m), Paper length (mm)
 * (only when some route has no scale), 90° and 45° elbows, tees (straight), tees (branch) and the scale as N alone ("Scale 1:N" is
 * the header). A route with no scale has an empty metres cell. When routes are on more than one page, each page then gets a total
 * row after the routes, and the file always ends with its total row, which says so when a route without a scale is left out of its length.
 * Rows are plain data (strings, and `{ text }` for names), so a writer for another format only has to turn them into text.
 * @param {{ pages: Record<string, import('./model.js').PageData> }} doc
 */
export function exportRows(doc) {
  const pages = Object.entries(doc.pages).map(([key, page]) => ({ number: Number(key) + 1, page })).filter(({ page }) => page.routes.length)
    .sort((a, b) => a.number - b.number);
  const anyUnscaled = pages.some(({ page }) => pageTotals(page).unscaledRoutes > 0);
  const header = ['Page', 'Route', 'Length (m)', ...(anyUnscaled ? ['Paper length (mm)'] : []), '90° elbows', '45° elbows', 'Tees (straight)', 'Tees (branch)', 'Scale 1:N'];
  const rows = [header];
  const line = (first, name, t, scale) => [
    first, name, t.metres != null ? plainMetres(t.metres) : '', ...(anyUnscaled ? [plainMm(t.paperMm)] : []),
    String(t.count90), String(t.count45), String(t.teesStraight), String(t.teesBranch), scale,
  ];
  const totalRow = (first, t, what = 'TOTAL') => line(first, asText(`${what}, ${t.routes === 1 ? '1 route' : `${t.routes} routes`}`), t, unscaledNote(t) ? asText(unscaledNote(t)) : '');
  for (const { number, page } of pages) {
    for (const route of page.routes) {
      const r = routeResult(page, route);
      rows.push(line(String(number), asText(r.name), r.summary, r.scale ? plainN(r.scale.n) : 'none'));
    }
  }
  if (!pages.length) return rows;
  // The routes come first with nothing between them, so a column of them can be summed or filtered; then one empty row and the totals.
  rows.push(header.map(() => ''));
  if (pages.length > 1) for (const { number, page } of pages) rows.push(totalRow(String(number), pageTotals(page)));
  rows.push(totalRow('', projectTotals({ documents: [doc] }), pages.length > 1 ? 'TOTAL, WHOLE FILE' : 'TOTAL'));
  return rows;
}

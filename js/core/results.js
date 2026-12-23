// What a route's results say, and the CSV text of a table for a spreadsheet. Pure: no DOM, no store.
//
// Numbers have a point for decimals and no thousands separators, so Excel reads every number as a number.

import { roundHalf } from './format.js';
import { routeSummary } from './totals.js';

/** Metres with two decimals as a plain number, rounded the way the screen rounds. */
export const plainMetres = (m) => (roundHalf(m, 2) + 0).toFixed(2);

/**
 * Rows of cells as CSV: commas, CRLF line ends and a byte order mark, so Excel reads the file as UTF-8. A field with a comma,
 * a quote or a line break is quoted. A name that starts with = + - or @, after any apostrophes, gets one more apostrophe, so
 * a spreadsheet does not run it as a formula and reading can take exactly one away again. A cell that is such a name is given as `{ text }`; other cells are plain strings.
 * @param {(string | { text: string })[][]} rows
 */
export function rowsToCsv(rows) {
  const field = (c) => {
    let text = typeof c === 'string' ? c : c.text;
    if (typeof c !== 'string' && /^'*[=+\-@]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const width = Math.max(0, ...rows.map((row) => row.length));
  return `\uFEFF${rows.map((row) => `${row.map(field).join(',')}${','.repeat(width - Math.max(1, row.length))}\r\n`).join('')}`;
}

/** The name of the downloaded table: the PDF's name without ".pdf", with what a file name cannot hold replaced. */
export function csvFileName(pdfName) {
  return `${String(pdfName).replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')} - pipe lengths.csv`;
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

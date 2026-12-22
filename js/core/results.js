// What a route's results say, and the Export table of a file, as plain data and as CSV text for a spreadsheet. Pure: no DOM, no store.
//
// The table uses a point for decimals and no thousands separators, so Excel reads every number as a number.
// A route with no scale is listed with its length on paper, labelled as such, and never as metres.

import { sizedBreakdown } from './size-rows.js';
import { pageBreakdown, runRows } from './breakdown.js';
import { roundHalf } from './format.js';
import { metres } from './scale.js';
import { pageTotals, projectTotals, routeSummary } from './totals.js';
import { unscaledNote } from './totals-text.js';

/**
 * A cell that must stay text in a spreadsheet (a route name, or words made with one): `{ text }`. Other cells are plain
 * strings and are left for the spreadsheet to read as numbers or words.
 */
const asText = (text) => ({ text: String(text).trim() });

/** Metres with two decimals, or paper millimetres with one, as plain numbers, rounded the way the screen rounds. */
export const plainMetres = (m) => (roundHalf(m, 2) + 0).toFixed(2);
export const plainMm = (mm) => (roundHalf(mm, 1) + 0).toFixed(1);

/** N as a plain number: "50", "37.5". */
const plainN = (n) => String(Math.round(n * 1e4) / 1e4);

/**
 * Rows of cells as CSV: commas, CRLF line ends and a byte order mark, so Excel reads the file as UTF-8. A field with a comma,
 * a quote or a line break is quoted. A name that starts with = + - or @ gets a leading apostrophe, so a spreadsheet does
 * not run it as a formula.
 * @param {(string | { text: string })[][]} rows
 */
export function rowsToCsv(rows) {
  const field = (c) => {
    let text = typeof c === 'string' ? c : c.text;
    if (typeof c !== 'string' && /^[=+\-@]/.test(text)) text = `'${text}`;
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

const FITTING_NAMES = { 90: '90° elbow', 45: '45° elbow', 'tee-straight': 'Tee (straight)', 'tee-branch': 'Tee (branch)', 'size-change': 'Size change' };
const SIZE_SOURCE = { user: 'set by you', label: 'label', guess: 'guess' };
const BRANCH_WORDS = { left: 'Branch left', right: 'Branch right', ahead: 'Inlet at straight', behind: 'Inlet at branch' };
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The rows of one route's runs, as the breakdown dialog shows them (`runRows`). "From start" is how far along the route the
 * row's run ends, which is where its fitting is. Lengths in metres are empty for a route without a scale, and the DN when
 * there is nothing to go by.
 */
function runCells(page, b, paper) {
  const { start, rows } = runRows(b);
  const scaled = b.scaleN != null;
  let done = 0; // page points along the route
  return rows.map((row, i) => {
    if (row.run) done = row.runSpan.to;
    else if (row.fitting) done = row.fittingSpan.from;
    const notes = [i === 0 ? start : null, row.end === 'End' ? null : row.end].filter(Boolean).map(capital);
    const { fitting } = row;
    return [
      page, asText(b.name), row.number == null ? '' : String(row.number),
      row.run && scaled ? plainMetres(row.run.m) : '', ...paper(row.run ? plainMm(row.run.mm) : ''),
      row.run?.size ? String(row.run.size.dn) : '', row.run?.size ? SIZE_SOURCE[row.run.size.how] : '',
      scaled ? plainMetres(metres(done, b.scaleN)) : '',
      fitting ? FITTING_NAMES[fitting.kind] : row.end ? 'End' : '',
      fitting?.side ? capital(fitting.side) : '',
      fitting?.branch ? BRANCH_WORDS[fitting.branch] : '',
      notes.length ? asText(notes.join('; ')) : '',
    ];
  });
}

/**
 * The Export table of a file, in two parts with one empty row between them. First a summary: one row per route of every page,
 * then, when routes are on more than one page, a total row per page, and the file's total row, which says so when a route
 * without a scale is left out of its length. Then every run of every route. "Paper length (mm)" is there only when some route
 * has no scale. The scale is N alone ("Scale 1:N" is the header).
 * Rows are plain data (strings, and `{ text }` for names), so a writer for another format only has to turn them into text.
 * @param {{ pages: Record<string, import('./model.js').PageData> }} doc
 * @param {{ sizesOf?: (pageIndex: number) => ReturnType<typeof import('./size-rows.js').pageSizes>|null|undefined }} [options]
 *   the pipe sizes of each page; without them the DN columns are empty
 */
export function exportRows(doc, { sizesOf = () => null } = {}) {
  const pages = Object.entries(doc.pages).map(([key, page]) => ({ number: Number(key) + 1, page })).filter(({ page }) => page.routes.length)
    .sort((a, b) => a.number - b.number);
  const anyUnscaled = pages.some(({ page }) => pageTotals(page).unscaledRoutes > 0);
  const paper = (cell) => (anyUnscaled ? [cell] : []);
  const rows = [['Page', 'Route', 'Runs', 'Length (m)', ...paper('Paper length (mm)'), '90° elbows', '45° elbows', 'Tees (straight)', 'Tees (branch)', 'Scale 1:N']];
  if (!pages.length) return rows;
  const runs = [['Page', 'Route', 'Run', 'Length (m)', ...paper('Paper length (mm)'), 'DN', 'DN source', 'From start (m)', 'Fitting at its end', 'Direction', 'Branch / inlet', 'Note']];
  const line = (first, name, count, t, scale) => [
    first, name, String(count), t.metres != null ? plainMetres(t.metres) : '', ...paper(plainMm(t.paperMm)),
    String(t.count90), String(t.count45), String(t.teesStraight), String(t.teesBranch), scale,
  ];
  const totalRow = (first, count, t, what = 'TOTAL') => line(first, asText(`${what}, ${t.routes === 1 ? '1 route' : `${t.routes} routes`}`), count, t, unscaledNote(t) ? asText(unscaledNote(t)) : '');
  const pageRuns = new Map();
  for (const { number, page } of pages) {
    const sizes = sizesOf(number - 1);
    const breakdowns = pageBreakdown(page).routes.map((b, i) => sizedBreakdown(b, sizes?.get(page.routes[i].id)));
    page.routes.forEach((route, i) => {
      const r = routeResult(page, route);
      const cells = runCells(String(number), breakdowns[i], paper);
      const count = breakdowns[i].items.filter((item) => item.type === 'run').length;
      pageRuns.set(number, (pageRuns.get(number) ?? 0) + count);
      rows.push(line(String(number), asText(r.name), count, r.summary, r.scale ? plainN(r.scale.n) : 'none'));
      runs.push(...cells);
    });
  }
  if (pages.length > 1) for (const { number, page } of pages) rows.push(totalRow(String(number), pageRuns.get(number), pageTotals(page)));
  const all = [...pageRuns.values()].reduce((a, b) => a + b, 0);
  rows.push(totalRow('', all, projectTotals({ documents: [doc] }), pages.length > 1 ? 'TOTAL, WHOLE FILE' : 'TOTAL'));
  return [...rows, [], ...runs];
}

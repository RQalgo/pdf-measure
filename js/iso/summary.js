// The second sheet of a downloaded workbook: totals of the pipe list, as values (docs/ISOMETRIC.md section 1). Pure. What
// a row or a section counts comes from `endKinds` and `tableOf`; nothing is counted by another rule here.

import { plainMetres } from '../core/results.js';
import { endKinds, pipeListSheet } from './pipe-list.js';
import { tableOf } from './sections.js';
import { tableRows } from './table-rows.js';

/**
 * @typedef {import('./sections.js').Counts} Counts
 * @typedef {{ distance: number|null, incomplete: boolean, counts: Counts }} Amount  a row or a section
 * @typedef {{ title: string, line?: string, columns: string[], items: (Amount & { keys: (string|number)[], group?: unknown })[] }} Block
 */

const MADE = 'Made from the pipe list when it was downloaded. If you change the list, load it in Isometric gen and download again.';
const FIGURES = ['Distance (m)', 'Bends', 'Tees', '90\u00b0', '45\u00b0', 'Tees straight', 'Tees branch', 'Note'];
const COUNT_OF = { 90: 'count90', 45: 'count45', 'tee-straight': 'teesStraight', 'tee-branch': 'teesBranch' };

const noCounts = () => ({ count90: 0, count45: 0, teesStraight: 0, teesBranch: 0 });

/** The sum of some rows or sections. With some length unknown and nothing known, the distance is null. */
function added(items) {
  const counts = noCounts();
  for (const item of items) for (const key of Object.keys(counts)) counts[key] += item.counts[key];
  const known = items.filter((item) => item.distance !== null);
  const sum = known.reduce((total, item) => total + item.distance, 0);
  const incomplete = items.some((item) => item.incomplete);
  return { distance: known.length && !(incomplete && sum === 0) ? sum : null, incomplete, counts };
}

/** The figures of one line, in the order of FIGURES. */
function figures({ distance, incomplete, counts }, bold) {
  const style = bold ? 'bold' : undefined;
  const number = (v) => ({ v, style });
  const { count90, count45, teesStraight, teesBranch } = counts;
  return [
    distance === null ? null : { v: Number(plainMetres(distance)), style: bold ? 'boldMetres' : 'metres' },
    ...[count90 + count45, teesStraight + teesBranch, count90, count45, teesStraight, teesBranch].map(number),
    incomplete ? { v: 'Some lengths are not known', style } : null,
  ];
}

/** A title, the column names, a line for each group in the order they first come, and the total. */
function blockRows({ title, line, columns, items }) {
  const groups = new Map();
  for (const item of items) {
    const key = item.group ?? JSON.stringify(item.keys);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [
    [{ v: title, style: 'bold' }],
    ...(line ? [[line]] : []),
    [...columns, ...FIGURES].map((v) => ({ v, style: 'head' })),
    ...[...groups.values()].map((group) => [...group[0].keys, ...figures(added(group), false)]),
    [{ v: 'Total', style: 'bold' }, ...columns.slice(1).map(() => null), ...figures(added(items), true)],
  ];
}

const summarySheet = (blocks) => ({
  name: 'Summary', widths: [34, ...Array(10).fill(14)], rows: [[MADE], ...blocks.flatMap((block) => [[], ...blockRows(block)])],
});

const dnOf = (dn) => dn ?? '-';
const floorOf = (floor) => floor || '-';

/**
 * The workbook of PDF Measure's Export: the list, then its totals by page and size and by route. A route starts with each
 * row that has a From.
 * @param {import('./pipe-list.js').PipeRow[]} rows as `pipeRows` gives them
 */
export function measureWorkbook(rows) {
  const kinds = endKinds(rows);
  let route = 0;
  const amounts = rows.map((row, i) => {
    if (row.from !== '') route += 1;
    const counts = noCounts();
    if (kinds[i]) counts[COUNT_OF[kinds[i]]] = 1;
    return { row, route, distance: row.length, incomplete: row.length === null, counts };
  });
  return [pipeListSheet(rows), summarySheet([
    { title: 'By page and DN', columns: ['Page', 'DN'], items: amounts.map((a) => ({ ...a, keys: [a.row.floor, dnOf(a.row.dn)] })) },
    { title: 'By route', columns: ['Route', 'Page'], items: amounts.map((a) => ({ ...a, keys: [a.row.route, a.row.floor], group: a.route })) },
  ])];
}

/**
 * The workbook of Isometric gen: the list, the table of the sheet as it shows, then the totals of the whole list by floor
 * and size.
 * @param {import('./pipe-list.js').PipeRow[]} rows all of them
 * @param {ReturnType<typeof tableOf>} table the one on the sheet
 * @param {{ path?: object|null, hidden?: boolean[] }} [view] as `viewOf` gives it, and as that table was made with
 */
export function sheetWorkbook(rows, table, view = {}) {
  // A path that can't be followed, after an unjoin, leaves the table that of the whole sheet.
  const along = Boolean(view.path) && tableRows(rows, endKinds(rows), view).along;
  const line = [along && 'A path is picked, so only its pipes are in this table.',
    view.hidden?.some(Boolean) && 'Hidden floors and routes are left out of this table.'].filter(Boolean).join(' ');
  return [pipeListSheet(rows), summarySheet([
    { title: 'Table on the sheet', line, columns: ['Section', 'Floor', 'DN'],
      // Each section has a line of its own, also two with the same names.
      items: table.sections.map((s) => ({ ...s, keys: [s.name, floorOf(s.floor), dnOf(s.dn)], group: s })) },
    // The empty column keeps DN and the figures under those of the block above.
    { title: 'By floor and DN', columns: ['Floor', '', 'DN'],
      items: tableOf(rows).sections.map((s) => ({ ...s, keys: [floorOf(s.floor), null, dnOf(s.dn)] })) },
  ])];
}

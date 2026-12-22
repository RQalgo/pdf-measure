import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureName, measureWords } from '../../js/core/measure-text.js';
import { csvFileName, exportRows, plainMetres, plainMm, routeResult, rowsToCsv } from '../../js/core/results.js';

const pts = (coords, prefix = 'p') => coords.map(([x, y], i) => ({ id: `${prefix}${i}`, x, y }));
const route = (over = {}) => ({ id: 'r1', name: 'Route 1', color: '#00a152', scaleId: 's1', bends: {}, markers: [], points: pts([[0, 0], [1000, 0], [1000, 500], [1500, 500]]), ...over });
const page = (routes = [], extra = {}) => ({
  width: 3000, height: 2000, activeScaleId: 's1', scales: [{ id: 's1', name: 'Scale 1', n: 100 }, { id: 's2', name: 'Scale 2', n: 50 }], routes, measures: [], ...extra,
});
/** A file whose pages are these, in order. */
const doc = (pages) => ({ pages: Object.fromEntries(pages.map((p, i) => [i, p])) });
/** The rows as plain strings, names unwrapped. */
const table = (d) => exportRows(d).map((row) => row.map((c) => (typeof c === 'string' ? c : c.text)));
/** The summary and the runs, which one empty row parts. */
const parts = (d) => {
  const all = table(d);
  const gap = all.findIndex((r) => !r.length);
  return { summary: all.slice(0, gap), runs: all.slice(gap + 1) };
};

test('plain numbers: point, no thousands separator, no negative zero', () => {
  assert.equal(plainMetres(1234.5678), '1234.57');
  assert.equal(plainMetres(0.004), '0.00');
  assert.equal(plainMetres(-0.001), '0.00');
  assert.equal(plainMm(98765.43), '98765.4');
});

test('a route with no scale is not scaled', () => {
  const p = page([route({ scaleId: null })]);
  assert.equal(routeResult(p, p.routes[0]).scaled, false);
});

test('a route whose scale was removed counts as having none', () => {
  const p = page([route({ scaleId: 'gone' })]);
  assert.equal(routeResult(p, p.routes[0]).scaled, false);
  assert.equal(table(doc([p]))[1].at(-1), 'none');
});

const NOTE = '1 route has no scale and is not in the length (its fittings are counted)';

test('export: a summary row per route with its runs; metres blank when there is no scale, paper column only then', () => {
  const a = route();
  const b = route({ id: 'r2', name: 'Branch riser', scaleId: 's2', points: pts([[0, 500], [100, 500]], 'q'), markers: [{ id: 'k', kind: 'tee', pointId: 'q0', t: 0.5 }] });
  const c = route({ id: 'r3', name: 'No scale', scaleId: null, points: pts([[0, 900], [72, 900]], 'z') });
  const { summary, runs } = parts(doc([page([a, b, c])]));
  assert.deepEqual(summary, [
    ['Page', 'Route', 'Runs', 'Length (m)', 'Paper length (mm)', '90° elbows', '45° elbows', 'Tees (straight)', 'Tees (branch)', 'Scale 1:N'],
    ['1', 'Route 1', '3', '70.56', '705.6', '2', '0', '0', '0', '100'],
    ['1', 'Branch riser', '2', '1.76', '35.3', '0', '0', '1', '0', '50'],
    ['1', 'No scale', '1', '', '25.4', '0', '0', '0', '0', 'none'],
    // The total adds the routes that have a scale and says, in its last cell, that the route without one is left out of the length.
    ['', 'TOTAL, 3 routes', '6', '72.32', '766.2', '2', '0', '1', '0', NOTE],
  ]);
  assert.deepEqual(runs[0], ['Page', 'Route', 'Run', 'Length (m)', 'Paper length (mm)', 'DN', 'DN source', 'From start (m)', 'Fitting at its end', 'Direction', 'Branch / inlet', 'Note']);
  assert.deepEqual(runs.slice(1), [
    ['1', 'Route 1', '1', '35.28', '352.8', '', '', '35.28', '90° elbow', 'Right', '', ''],
    ['1', 'Route 1', '2', '17.64', '176.4', '', '', '52.92', '90° elbow', 'Left', '', ''],
    ['1', 'Route 1', '3', '17.64', '176.4', '', '', '70.56', 'End', '', '', ''],
    ['1', 'Branch riser', '1', '0.88', '17.6', '', '', '0.88', 'Tee (straight)', '', '', ''],
    ['1', 'Branch riser', '2', '0.88', '17.6', '', '', '1.76', 'End', '', '', ''],
    ['1', 'No scale', '1', '', '25.4', '', '', '', 'End', '', '', ''],
  ]);
  assert.equal(exportRows(doc([page([])])).length, 1, 'only the header for a file with no routes');
});

test('export: without an unscaled route there is no paper column; several pages get a total row each and one for the file', () => {
  const p1 = page([route(), route({ id: 'r2', name: 'Route 2' })]);
  const p2 = page([route({ id: 'r3', name: 'Route 3', points: pts([[0, 0], [720, 0]]) })]);
  const { summary, runs } = parts({ pages: { 0: p1, 1: page([]), 3: p2 } });
  assert.deepEqual(summary[0], ['Page', 'Route', 'Runs', 'Length (m)', '90° elbows', '45° elbows', 'Tees (straight)', 'Tees (branch)', 'Scale 1:N']);
  assert.deepEqual(summary.slice(1).map((r) => [r[0], r[1], r[2], r[3]]), [
    ['1', 'Route 1', '3', '70.56'], ['1', 'Route 2', '3', '70.56'], ['4', 'Route 3', '1', '25.40'],
    ['1', 'TOTAL, 2 routes', '6', '141.11'], ['4', 'TOTAL, 1 route', '1', '25.40'], ['', 'TOTAL, WHOLE FILE, 3 routes', '7', '166.51'],
  ]);
  assert.equal(summary.at(-1).at(-1), '', 'nothing is left out, so no note');
  assert.equal(runs[0].length, 11);
  assert.equal(runs.length, 8);
});

test('export: fittings in words, start and end notes, and a fitting with no run before it', () => {
  const M = 72; // any length will do
  const main = route({ name: 'Main', points: pts([[0, 0], [10 * M, 0], [10 * M, 4 * M]], 'm'), markers: [{ id: 'a', kind: 'tee', pointId: 'm0', t: 0, branch: 'left' }, { id: 'b', kind: 'tee', pointId: 'm1', t: 0, branch: 'behind' }] });
  const spur = route({ id: 'r2', name: '=Spur', points: pts([[5 * M, 3 * M], [5 * M, 0]], 's') });
  const { runs } = parts(doc([page([main, spur])]));
  const rows = runs.slice(1).map((r) => [r[1], r[2], r[6], r[7], r[8], r[9]]);
  assert.deepEqual(rows[0], ['Main', '', '0.00', 'Tee (straight)', '', 'Branch left'], 'no run and no run number');
  assert.deepEqual(rows.filter((r) => r[3] === 'Tee (branch)').map((r) => r.slice(3)), [['Tee (branch)', 'Right', 'Inlet at branch']]);
  assert.equal(runs.at(-1)[1], '=Spur');
  assert.equal(runs.at(-1).at(-1), 'Ends on Main');
  assert.equal(runs.at(-1)[7], 'End');
});

test('CSV: commas and CRLF after a byte order mark; fields with a comma, quote or line break are quoted', () => {
  assert.equal(rowsToCsv([['a', 'b,c', 'say "hi"', 'two\nlines'], [], ['90°', '']]), '\uFEFFa,"b,c","say ""hi""","two\nlines"\r\n,,,\r\n90°,,,\r\n', 'every row has the same number of fields');
});

test('the file is named after the PDF, without what a file name cannot hold', () => {
  assert.equal(csvFileName('Sample plan.PDF'), 'Sample plan - pipe lengths.csv');
  assert.equal(csvFileName('a/b:c?.pdf'), 'a_b_c_ - pipe lengths.csv');
});

test('measurement names follow the list, and words follow the scale rules', () => {
  const m1 = { id: 'a', scaleId: 's1', a: { x: 0, y: 0 }, b: { x: 720, y: 0 } };
  const m2 = { id: 'b', scaleId: null, a: { x: 0, y: 0 }, b: { x: 72, y: 0 } };
  const p = page([], { measures: [m1, m2] });
  assert.equal(measureName(p, 'a'), 'M1');
  assert.equal(measureName(p, 'b'), 'M2');
  assert.deepEqual(measureWords(p, m1), { length: '25.40 m', scale: null }, 'a measurement at the page scale names no scale');
  const other = { ...m1, scaleId: 's2' };
  assert.deepEqual(measureWords(p, other), { length: '12.70 m', scale: '1:50' }, 'one that kept another scale from an older file names it');
  assert.deepEqual(measureWords(p, m2), { length: '25.4 mm, no scale', scale: null });
  assert.deepEqual(measureWords(p, m2, { compact: true }), { length: '25.4 mm', scale: null });
});

test('the scale is a plain number, never something a spreadsheet reads as a time', () => {
  const p = page([route({ id: 'x', scaleId: 's1' })], { scales: [{ id: 's1', name: 'Scale 1', n: 37.5 }] });
  assert.equal(table(doc([p]))[1].at(-1), '37.5');
  assert.doesNotMatch(rowsToCsv(exportRows(doc([p]))), /\d:\d/);
});

test('names that a spreadsheet would run as a formula get a leading apostrophe in the CSV only', () => {
  for (const name of ['=1+1', '+SUM(A1)', '-B2 drain', '@home']) {
    const p = page([route({ name })]);
    assert.equal(rowsToCsv(exportRows(doc([p]))).split('\r\n')[1].split(',')[1], `'${name}`, name);
    // the structured rows keep the name as it is, marked as text
    assert.deepEqual(exportRows(doc([p]))[1][1], { text: name });
  }
  const p = page([route({ name: '3/4 riser' }), route({ id: 'r2', name: '0012' })]);
  assert.deepEqual(table(doc([p])).slice(1, 3).map((r) => r[1]), ['3/4 riser', '0012'], 'other names are left alone');
  assert.equal(rowsToCsv([[{ text: '=x' }, '=1']]), "\uFEFF'=x,=1\r\n", 'only name cells are touched');
});

test('exported metres round the way the screen does at an exact half', () => {
  assert.equal(plainMetres(1.005), '1.01');
  assert.equal(plainMetres(2.675), '2.68');
  assert.equal(plainMm(0.25), '0.3');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureName, measureWords } from '../../js/core/measure-text.js';
import { exportRows, plainMetres, plainMm, routeResult, rowsToPlain } from '../../js/core/results.js';

const pts = (coords, prefix = 'p') => coords.map(([x, y], i) => ({ id: `${prefix}${i}`, x, y }));
const route = (over = {}) => ({ id: 'r1', name: 'Route 1', color: '#00a152', scaleId: 's1', bends: {}, markers: [], points: pts([[0, 0], [1000, 0], [1000, 500], [1500, 500]]), ...over });
const page = (routes = [], extra = {}) => ({
  width: 3000, height: 2000, activeScaleId: 's1', scales: [{ id: 's1', name: 'Scale 1', n: 100 }, { id: 's2', name: 'Scale 2', n: 50 }], routes, measures: [], ...extra,
});
/** A file whose pages are these, in order. */
const doc = (pages) => ({ pages: Object.fromEntries(pages.map((p, i) => [i, p])) });
const exportText = (doc) => rowsToPlain(exportRows(doc));
const rows = (text) => text.split('\n').map((line) => line.split('\t'));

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
  assert.equal(rows(exportText(doc([p])))[1].at(-1), 'none');
});

test('export: one row per route with its page, metres blank when there is no scale, paper column only then', () => {
  const a = route();
  const b = route({ id: 'r2', name: 'Branch\tto\nriser', scaleId: 's2', points: pts([[0, 500], [100, 500]], 'q'), markers: [{ id: 'k', kind: 'tee', pointId: 'q0', t: 0.5 }] });
  const c = route({ id: 'r3', name: 'No scale', scaleId: null, points: pts([[0, 900], [72, 900]], 'z') });
  const table = rows(exportText(doc([page([a, b, c])])));
  assert.deepEqual(table[0], ['Page', 'Route', 'Length (m)', 'Paper length (mm)', '90° elbows', '45° elbows', 'Tees (straight)', 'Tees (branch)', 'Scale 1:N']);
  assert.equal(table.length, 6, 'a header, one row each, an empty row and the file total');
  assert.ok(table.every((r) => r.length === 9), 'a tab or line break in a name does not split a row');
  assert.deepEqual(table[1], ['1', 'Route 1', '70.56', '705.6', '2', '0', '0', '0', '100']);
  assert.deepEqual(table[2], ['1', 'Branch to riser', '1.76', '35.3', '0', '0', '1', '0', '50']);
  assert.deepEqual(table[3], ['1', 'No scale', '', '25.4', '0', '0', '0', '0', 'none']);
  // The total adds the routes that have a scale and says, in its last cell, that the route without one is left out of the length.
  assert.deepEqual(table[4], ['', '', '', '', '', '', '', '', ''], 'one empty row after the routes');
  assert.deepEqual(table[5], ['', 'TOTAL, 3 routes', '72.32', '766.2', '2', '0', '1', '0', '1 route has no scale and is not in the length (its fittings are counted)']);
  assert.equal(exportRows(doc([page([])])).length, 1, 'only the header for a file with no routes');
});

test('export: without an unscaled route there is no paper column; several pages get a total row each and one for the file', () => {
  const p1 = page([route(), route({ id: 'r2', name: 'Route 2' })]);
  const p2 = page([route({ id: 'r3', name: 'Route 3', points: pts([[0, 0], [720, 0]]) })]);
  const table = rows(exportText({ pages: { 0: p1, 1: page([]), 3: p2 } }));
  assert.deepEqual(table[0], ['Page', 'Route', 'Length (m)', '90° elbows', '45° elbows', 'Tees (straight)', 'Tees (branch)', 'Scale 1:N']);
  assert.deepEqual(table.map((r) => [r[0], r[1]]).slice(1), [['1', 'Route 1'], ['1', 'Route 2'], ['4', 'Route 3'], ['', ''], ['1', 'TOTAL, 2 routes'], ['4', 'TOTAL, 1 route'], ['', 'TOTAL, WHOLE FILE, 3 routes']], 'routes together, then the totals');
  assert.equal(table[1][2], '70.56');
  assert.equal(table[3][2], '25.40');
  assert.equal(table[5][2], '141.11');
  assert.equal(table[6][2], '25.40');
  assert.equal(table[7][2], '166.51', 'the file total adds every page');
  assert.ok(Math.abs(table.slice(1, 4).reduce((n, r) => n + Number(r[2]), 0) - 166.51) <= 0.011, 'the route rows alone add up to the file total (to the rounding of each row)');
  assert.equal(table[7].at(-1), '', 'nothing is left out, so no note');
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
  assert.equal(rows(exportText(doc([p])))[1].at(-1), '37.5');
  assert.doesNotMatch(exportText(doc([p])), /\d:\d/);
});

test('names that a spreadsheet would run as a formula get a leading apostrophe in the text format only', () => {
  for (const name of ['=1+1', '+SUM(A1)', '-B2 drain', '@home']) {
    const p = page([route({ name })]);
    assert.equal(rows(exportText(doc([p])))[1][1], `'${name}`, name);
    // the structured rows keep the name as it is, marked as text
    assert.deepEqual(exportRows(doc([p]))[1][1], { text: name });
  }
  const p = page([route({ name: '3/4 riser' }), route({ id: 'r2', name: '0012' })]);
  assert.deepEqual(rows(exportText(doc([p]))).slice(1, 3).map((r) => r[1]), ['3/4 riser', '0012'], 'other names are left alone');
  assert.equal(rowsToPlain([[{ text: '=x' }, '=1']]), "'=x\t=1", 'only name cells are touched');
});

test('copied metres round the way the screen does at an exact half', () => {
  assert.equal(plainMetres(1.005), '1.01');
  assert.equal(plainMetres(2.675), '2.68');
  assert.equal(plainMm(0.25), '0.3');
});

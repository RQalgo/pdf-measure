import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureName, measureWords } from '../../js/core/measure-text.js';
import { csvFileName, plainMetres, routeResult, rowsToCsv } from '../../js/core/results.js';

const pts = (coords, prefix = 'p') => coords.map(([x, y], i) => ({ id: `${prefix}${i}`, x, y }));
const route = (over = {}) => ({ id: 'r1', name: 'Route 1', color: '#00a152', scaleId: 's1', bends: {}, markers: [], points: pts([[0, 0], [1000, 0], [1000, 500], [1500, 500]]), ...over });
const page = (routes = [], extra = {}) => ({
  width: 3000, height: 2000, activeScaleId: 's1', scales: [{ id: 's1', name: 'Scale 1', n: 100 }, { id: 's2', name: 'Scale 2', n: 50 }], routes, measures: [], ...extra,
});

test('plain numbers: point, no thousands separator, no negative zero', () => {
  assert.equal(plainMetres(1234.5678), '1234.57');
  assert.equal(plainMetres(0.004), '0.00');
  assert.equal(plainMetres(-0.001), '0.00');
});

test('a route with no scale is not scaled', () => {
  const p = page([route({ scaleId: null })]);
  assert.equal(routeResult(p, p.routes[0]).scaled, false);
});

test('a route whose scale was removed counts as having none', () => {
  const p = page([route({ scaleId: 'gone' })]);
  assert.equal(routeResult(p, p.routes[0]).scaled, false);
  assert.equal(routeResult(p, p.routes[0]).scale, null);
});

test('CSV: commas and CRLF after a byte order mark; fields with a comma, quote or line break are quoted', () => {
  assert.equal(rowsToCsv([['a', 'b,c', 'say "hi"', 'two\nlines'], [], ['90°', '']]), '\uFEFFa,"b,c","say ""hi""","two\nlines"\r\n,,,\r\n90°,,,\r\n', 'every row has the same number of fields');
});

test('a name that a spreadsheet would run as a formula gets a leading apostrophe; other cells are left alone', () => {
  for (const name of ['=1+1', '+SUM(A1)', '-B2 drain', '@home']) assert.equal(rowsToCsv([[{ text: name }]]), `\uFEFF'${name}\r\n`);
  assert.equal(rowsToCsv([[{ text: '3/4 riser' }, { text: '=x' }, '=1']]), "\uFEFF3/4 riser,'=x,=1\r\n");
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

test('exported metres round the way the screen does at an exact half', () => {
  assert.equal(plainMetres(1.005), '1.01');
  assert.equal(plainMetres(2.675), '2.68');
});

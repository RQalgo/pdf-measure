import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureName, measureWords } from '../../js/core/measure-text.js';
import { plainMetres, plainMm, routeCopyRows, routeCopyText, routeResult, routesTableRows, routesTableText, rowsToPlain } from '../../js/core/results.js';

const pts = (coords, prefix = 'p') => coords.map(([x, y], i) => ({ id: `${prefix}${i}`, x, y }));
const route = (over = {}) => ({ id: 'r1', name: 'Route 1', color: '#00a152', scaleId: 's1', bends: {}, markers: [], points: pts([[0, 0], [1000, 0], [1000, 500], [1500, 500]]), ...over });
const page = (routes = [], extra = {}) => ({
  width: 3000, height: 2000, activeScaleId: 's1', scales: [{ id: 's1', name: 'Scale 1', n: 100 }, { id: 's2', name: 'Scale 2', n: 50 }], routes, measures: [], ...extra,
});
const rows = (text) => text.split('\n').map((line) => line.split('\t'));

test('a single route copies one row per segment after the summary, skipping clicks that are one place', () => {
  const r = route();
  const out = rows(routeCopyText(page(), r));
  const segs = out.filter((row) => /^Segment /.test(row[0]));
  assert.equal(segs.length, r.points.length - 1);
  assert.deepEqual(segs.map((row) => row[0]), segs.map((_, i) => `Segment ${i + 1}`));
  assert.ok(out.indexOf(segs[0]) > out.findIndex((row) => row[0] === 'Scale 1:N'));
  assert.equal(segs[0][2], 'm');
  assert.ok(!out.some((row) => /Straight runs/.test(row[0])));
  const twin = routeCopyRows(page(), { ...r, points: pts([[0, 0], [100, 0], [100.1, 0], [100, 100]]) }).filter((row) => /^Segment/.test(row[0]));
  assert.equal(twin.length, 2);
});

test('plain numbers: point, no thousands separator, no negative zero', () => {
  assert.equal(plainMetres(1234.5678), '1234.57');
  assert.equal(plainMetres(0.004), '0.00');
  assert.equal(plainMetres(-0.001), '0.00');
  assert.equal(plainMm(98765.43), '98765.4');
});

test('copied route: tab separated item, value, unit rows with a header', () => {
  const p = page([route({ markers: [{ id: 'm1', kind: 'tee', pointId: 'p0', t: 0.5 }, { id: 'm2', kind: 'valve', pointId: 'p1', t: 0.5 }, { id: 'm3', kind: 'valve', pointId: 'p1', t: 0.9 }] })]);
  const text = routeCopyText(p, p.routes[0], { fileName: 'XX-12345 Sample Level 2 Sheet 1.pdf', pageNumber: 2 });
  const table = rows(text);
  assert.ok(table.every((r) => r.length === 3), 'three columns on every row');
  assert.deepEqual(table[0], ['Item', 'Value', 'Unit']);
  const by = Object.fromEntries(table.slice(1).map((r) => [r[0], r.slice(1)]));
  assert.deepEqual(by.Route, ['Route 1', '']);
  assert.deepEqual(by.File, ['XX-12345 Sample Level 2 Sheet 1.pdf', '']);
  assert.deepEqual(by.Page, ['2', '']);
  // 1000 + 500 + 500 points = 2000 pt at 1:100 = 70.5556 m
  assert.deepEqual(by.Length, ['70.56', 'm']);
  assert.deepEqual(by['90° elbows'], ['2', '']);
  assert.deepEqual(by['45° elbows'], ['0', '']);
  assert.deepEqual(by['Tees (straight)'], ['1', '']);
  assert.deepEqual(by['Tees (branch)'], ['0', '']);
  assert.equal(by.Valves, undefined, 'valves are not listed');
  assert.deepEqual(by['Segment 1'], ['35.28', 'm'], 'segment rows follow the summary');
  assert.deepEqual(by['Scale 1:N'], ['100', '']);
  assert.ok(!text.includes(','), 'no thousands separators or decimal commas');
  assert.ok(!text.endsWith('\n'));
});

test('a long route has no thousands separator', () => {
  const long = route({ points: pts([[0, 0], [250000, 0]]) });
  const p = page([long]);
  const length = rows(routeCopyText(p, long)).find((r) => r[0] === 'Length');
  assert.deepEqual(length, ['Length', '8819.44', 'm']);
});

test('a route with no scale is copied as paper mm and labelled', () => {
  const p = page([route({ scaleId: null })]);
  const table = rows(routeCopyText(p, p.routes[0]));
  const by = Object.fromEntries(table.slice(1).map((r) => [r[0], r.slice(1)]));
  assert.equal(by.Length, undefined);
  assert.deepEqual(by['Length on paper (no scale)'], ['705.6', 'mm']);
  assert.match(by['Scale 1:N'][0], /^none/);
  assert.equal(routeResult(p, p.routes[0]).scaled, false);
});

test('a route whose scale was removed counts as having none', () => {
  const p = page([route({ scaleId: 'gone' })]);
  assert.equal(routeResult(p, p.routes[0]).scaled, false);
  assert.match(routesTableText(p), /none, paper mm only/);
});

test('table of every route: one row each, metres blank when there is no scale', () => {
  const a = route();
  const b = route({ id: 'r2', name: 'Branch\tto\nriser', scaleId: 's2', points: pts([[0, 500], [100, 500]], 'q'), markers: [{ id: 'k', kind: 'tee', pointId: 'q0', t: 0.5 }] });
  const c = route({ id: 'r3', name: 'No scale', scaleId: null, points: pts([[0, 900], [72, 900]], 'z') });
  const table = rows(routesTableText(page([a, b, c])));
  assert.deepEqual(table[0], ['Route', 'Length (m)', 'Paper length (mm)', '90° elbows', '45° elbows', 'Tees (straight)', 'Tees (branch)', 'Scale 1:N']);
  assert.equal(table.length, 5, 'a header, one row each and a total');
  assert.ok(table.every((r) => r.length === 8), 'a tab or line break in a name does not split a row');
  assert.deepEqual(table[1], ['Route 1', '70.56', '705.6', '2', '0', '0', '0', '100']);
  assert.deepEqual(table[2], ['Branch to riser', '1.76', '35.3', '0', '0', '1', '0', '50']);
  assert.deepEqual(table[3], ['No scale', '', '25.4', '0', '0', '0', '0', 'none, paper mm only']);
  // The total adds the routes that have a scale and says, in its last cell, that the route without one is left out of the length.
  assert.deepEqual(table[4], ['TOTAL, 3 routes', '72.32', '766.2', '2', '0', '1', '0', '1 route has no scale and is not in the length (its fittings are counted)']);
  assert.equal(routesTableRows(page([])).length, 1, 'no total row for a page with no routes');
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
  assert.deepEqual(rows(routeCopyText(p, p.routes[0])).find((r) => r[0] === 'Scale 1:N'), ['Scale 1:N', '37.5', '']);
  assert.doesNotMatch(routesTableText(p), /\d:\d/);
});

test('names that a spreadsheet would run as a formula get a leading apostrophe in the text format only', () => {
  for (const name of ['=1+1', '+SUM(A1)', '-B2 drain', '@home']) {
    const p = page([route({ name })]);
    assert.equal(rows(routesTableText(p))[1][0], `'${name}`, name);
    assert.equal(rows(routeCopyText(p, p.routes[0], { fileName: name }))[1][1], `'${name}`);
    assert.equal(rows(routeCopyText(p, p.routes[0], { fileName: name })).find((r) => r[0] === 'File')[1], `'${name}`);
    // the structured rows keep the name as it is, marked as text
    assert.deepEqual(routesTableRows(p)[1][0], { text: name });
  }
  const p = page([route({ name: '3/4 riser' }), route({ id: 'r2', name: '0012' })]);
  assert.deepEqual(rows(routesTableText(p)).slice(1, 3).map((r) => r[0]), ['3/4 riser', '0012'], 'other names are left alone');
  assert.equal(rowsToPlain([[{ text: '=x' }, '=1']]), "'=x\t=1", 'only name cells are touched');
  assert.deepEqual(routeCopyRows(page([route()]), route())[1], ['Route', { text: 'Route 1' }, '']);
});

test('copied metres round the way the screen does at an exact half', () => {
  assert.equal(plainMetres(1.005), '1.01');
  assert.equal(plainMetres(2.675), '2.68');
  assert.equal(plainMm(0.25), '0.3');
});

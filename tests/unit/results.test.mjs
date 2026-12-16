import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureName, measureWords } from '../../js/core/measure-text.js';
import { plainMetres, plainMm, routeCopyRows, routeCopyText, routeResult, routesTableRows, routesTableText, rowsToPlain, straightRuns } from '../../js/core/results.js';

const pts = (coords, prefix = 'p') => coords.map(([x, y], i) => ({ id: `${prefix}${i}`, x, y }));
const route = (over = {}) => ({ id: 'r1', name: 'Route 1', color: '#00a152', scaleId: 's1', bends: {}, markers: [], points: pts([[0, 0], [1000, 0], [1000, 500], [1500, 500]]), ...over });
const page = (routes = [], extra = {}) => ({
  width: 3000, height: 2000, activeScaleId: 's1', scales: [{ id: 's1', name: 'Scale 1', n: 100 }, { id: 's2', name: 'Scale 2', n: 50 }], routes, measures: [], ...extra,
});
const rows = (text) => text.split('\n').map((line) => line.split('\t'));

test('straight runs: one run between every real turn', () => {
  assert.equal(straightRuns({ points: pts([[0, 0], [100, 0]]) }), 1);
  assert.equal(straightRuns(route()), 3);
  assert.equal(straightRuns({ points: pts([[0, 0], [100, 0], [200, 0], [300, 0]]) }), 1, 'collinear corners are one run');
  assert.equal(straightRuns({ points: pts([[0, 0], [100, 0], [200, 5], [300, 5]]) }), 1, 'a bend under 15 degrees is not a turn');
  assert.equal(straightRuns({ points: pts([[0, 0], [100, 0], [200, 100], [300, 100]]) }), 3, 'two 45 degree turns');
});

test('straight runs: clicks that are one place count once, a swept bend counts once, a correction changes nothing', () => {
  assert.equal(straightRuns({ points: pts([[0, 0], [100, 0], [100.1, 0.1], [100, 100]]) }), 2);
  // a quarter circle of small close turns is one bend
  const arc = [[0, 0], [100, 0]];
  for (let i = 1; i <= 6; i++) {
    const a = (i * 15 * Math.PI) / 180;
    const prev = arc.at(-1);
    arc.push([prev[0] + 2 * Math.cos(a - Math.PI / 12), prev[1] + 2 * Math.sin(a - Math.PI / 12)]);
  }
  arc.push([arc.at(-1)[0], arc.at(-1)[1] + 100]);
  assert.equal(straightRuns({ points: pts(arc) }), 2);
  const corrected = route({ bends: { p1: 'none', p2: 'none' } });
  assert.equal(straightRuns(corrected), 3);
  assert.equal(straightRuns({ points: [] }), 0);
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
  assert.deepEqual(by.Tees, ['1', '']);
  assert.deepEqual(by.Valves, ['2', '']);
  assert.deepEqual(by['Straight runs'], ['3', '']);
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
  const b = route({ id: 'r2', name: 'Branch\tto\nriser', scaleId: 's2', points: pts([[0, 0], [100, 0]], 'q'), markers: [{ id: 'k', kind: 'tee', pointId: 'q0', t: 0.5 }] });
  const c = route({ id: 'r3', name: 'No scale', scaleId: null, points: pts([[0, 0], [72, 0]], 'z') });
  const table = rows(routesTableText(page([a, b, c])));
  assert.deepEqual(table[0], ['Route', 'Length (m)', 'Paper length (mm)', '90° elbows', '45° elbows', 'Tees', 'Valves', 'Scale 1:N']);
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
  assert.deepEqual(measureWords(p, m1), { length: '25.40 m', scale: '1:100' });
  assert.deepEqual(measureWords(p, m2), { length: '25.4 mm, no scale', scale: null });
  assert.deepEqual(measureWords(p, m2, { compact: true }), { length: '25.4 mm', scale: null });
  const single = page([], { scales: [{ id: 's1', name: 'Scale 1', n: 100 }], measures: [m1] });
  assert.equal(measureWords(single, m1).scale, null, 'the scale is named only when the page has more than one');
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

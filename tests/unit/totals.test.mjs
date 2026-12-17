import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureSummary, pageTotals, routeLengthPt, routeSummary } from '../../js/core/totals.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
const pts = (coords, prefix = 'p') => coords.map(([x, y], i) => ({ id: `${prefix}${i}`, x, y }));

function page() {
  return {
    width: 842, height: 595, activeScaleId: 's1',
    scales: [{ id: 's1', name: '1:100', n: 100 }, { id: 's2', name: '1:50', n: 50 }],
    routes: [], measures: [],
  };
}

test('route length in points', () => {
  assert.equal(routeLengthPt({ points: pts([[0, 0], [3, 4], [3, 14]]) }), 15);
  assert.equal(routeLengthPt({ points: [] }), 0);
});

test('route summary with a scale', () => {
  const p = page();
  const route = {
    id: 'r1', scaleId: 's1', bends: {},
    points: pts([[0, 0], [0, 238.1102362], [238.1102362, 238.1102362]]),
    markers: [{ id: 'm1', kind: 'tee', pointId: 'p0', t: 0.5 }, { id: 'm2', kind: 'valve', pointId: 'p1', t: 0.2 }, { id: 'm3', kind: 'tee', pointId: 'p1', t: 0.9 }],
  };
  const s = routeSummary(p, route);
  near(s.lengthPt, 476.2204724, 1e-6);
  near(s.metres, 16.8, 1e-6);
  near(s.paperMm, 168, 1e-6);
  assert.deepEqual([s.n, s.count90, s.count45, s.teesStraight, s.teesBranch], [100, 1, 0, 2, 0], 'valves are not counted');
});

test('route summary uses the route’s own scale and has no metres without one', () => {
  const p = page();
  const base = { id: 'r', bends: {}, markers: [], points: pts([[0, 0], [0, 100]]) };
  near(routeSummary(p, { ...base, scaleId: 's2' }).metres, 100 * 25.4 / 72 * 50 / 1000);
  for (const scaleId of [null, 'gone']) {
    const s = routeSummary(p, { ...base, scaleId });
    assert.equal(s.metres, null);
    assert.equal(s.n, null);
    near(s.paperMm, 100 * 25.4 / 72);
  }
});

test('summaries follow user bend corrections and are never cached', () => {
  const p = page();
  const route = { id: 'r', scaleId: 's1', bends: {}, markers: [], points: pts([[0, 0], [0, 100], [100, 100]]) };
  assert.equal(routeSummary(p, route).count90, 1);
  route.bends.p1 = 'none';
  assert.equal(routeSummary(p, route).count90, 0);
  route.points.push({ id: 'p3', x: 100, y: 300 });
  near(routeSummary(p, route).lengthPt, 400);
  p.scales[0].n = 200;
  near(routeSummary(p, route).metres, 400 * 25.4 / 72 * 200 / 1000);
  const swept = [[0, 0], [100, 0]];
  for (const deg of [30, 60, 90]) {
    const [x, y] = swept.at(-1);
    swept.push([x + 2 * Math.cos((deg * Math.PI) / 180), y + 2 * Math.sin((deg * Math.PI) / 180)]);
  }
  swept.push([swept.at(-1)[0], swept.at(-1)[1] + 100]);
  const bend = { ...route, bends: {}, points: pts(swept) };
  assert.equal(routeSummary(p, bend).count90, 1);
  const split = routeSummary(p, bend, { mergeWithinPt: 1 });
  assert.deepEqual([split.count90, split.count45], [0, 3], 'options reach elbows');
});

test('measure summary', () => {
  const p = page();
  const s = measureSummary(p, { id: 'q', scaleId: 's1', a: { x: 0, y: 0 }, b: { x: 3, y: 4 } });
  assert.equal(s.lengthPt, 5);
  near(s.metres, 5 * 25.4 / 72 * 100 / 1000);
  assert.equal(s.n, 100);
  assert.equal(measureSummary(p, { id: 'q', scaleId: null, a: { x: 0, y: 0 }, b: { x: 3, y: 4 } }).metres, null);
  assert.equal(measureSummary(p, { id: 'q', scaleId: 's1', a: { x: 1, y: 1 }, b: { x: 1, y: 1 } }).metres, 0);
});

test('page totals add scaled routes and flag the unscaled ones', () => {
  const p = page();
  p.routes = [
    { id: 'a', scaleId: 's1', bends: {}, markers: [{ id: 'm', kind: 'tee', pointId: 'p0', t: 0 }], points: pts([[0, 0], [0, 100], [100, 100]]) },
    { id: 'b', scaleId: 's2', bends: {}, markers: [{ id: 'n', kind: 'valve', pointId: 'p0', t: 0 }], points: pts([[0, 500], [100, 500], [100, 600], [200, 600]]) },
    { id: 'c', scaleId: null, bends: {}, markers: [], points: pts([[0, 900], [50, 900]]) },
  ];
  p.measures = [{ id: 'q', scaleId: 's1', a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } }];
  const t = pageTotals(p);
  assert.deepEqual([t.routes, t.unscaledRoutes, t.count90, t.count45, t.teesStraight, t.teesBranch], [3, 1, 3, 0, 1, 0]);
  near(t.metres, (200 * 100 + 300 * 50) * 25.4 / 72 / 1000);
  near(t.paperMm, 550 * 25.4 / 72);
  assert.equal(pageTotals({ ...p, routes: [] }).routes, 0);
  assert.equal(pageTotals({ ...p, routes: [] }).metres, null);
  assert.equal(pageTotals({ ...p, routes: [p.routes[2]] }).metres, null, 'nothing has a scale');
  assert.ok(pageTotals({ ...p, routes: [p.routes[0]] }).metres > 0);
});

import { projectTotals } from '../../js/core/totals.js';
import { totalCountsText, totalLine, unscaledNote } from '../../js/core/totals-text.js';

const routeOf = (id, scaleId, coords, markers = []) => ({ id, scaleId, bends: {}, points: pts(coords, `${id}p`), markers });
const NINETY = [[0, 0], [100, 0], [100, 100]];
const doc = (id, pages) => ({ id, name: `${id}.pdf`, pageCount: Object.keys(pages).length, pages });

test('project totals add every page of every file at full precision and count pages with routes', () => {
  const p1 = { ...page(), routes: [routeOf('a', 's1', NINETY, [{ id: 'm1', kind: 'tee', pointId: 'ap0', t: 0.5 }]), routeOf('b', 's2', [[0, 500], [100, 500]])] };
  const p2 = { ...page(), routes: [routeOf('c', 's1', [[0, 0], [10, 0], [10, 10], [20, 10]], [{ id: 'm2', kind: 'valve', pointId: 'cp0', t: 0.5 }])] };
  const empty = page();
  const all = projectTotals({ documents: [doc('d1', { 0: p1, 1: empty }), doc('d2', { 0: p2 })] });
  const parts = [p1, p2].map((x) => pageTotals(x));
  assert.equal(all.routes, 3);
  assert.equal(all.pages, 2);
  near(all.metres, parts[0].metres + parts[1].metres, 1e-12);
  near(all.paperMm, parts[0].paperMm + parts[1].paperMm, 1e-12);
  assert.equal(all.count90, 1 + 2);
  assert.equal(all.teesStraight, 1);
  assert.equal(all.teesBranch, 0);
  assert.equal(all.unscaledRoutes, 0);
});

test('totals are summed before they are rounded', () => {
  // Three lengths of 0.004 m: each rounds to 0.00, together they are 0.01 m.
  const mm = (0.004 * 1000) / 100; // paper mm at 1:100
  const ptLen = (mm * 72) / 25.4;
  const r = (id) => routeOf(id, 's1', [[0, 0], [ptLen, 0]]);
  const p = { ...page(), routes: [r('a'), r('b'), r('c')] };
  near(pageTotals(p).metres, 0.012, 1e-9);
  assert.equal(totalLine('Total', pageTotals(p)), 'Total: 3 routes, 0.01 m');
});

test('a route with no scale stays out of the metres but its fittings and paper length are counted, and the note says so', () => {
  const p = { ...page(), routes: [routeOf('a', 's1', [[0, 500], [100, 500]]), routeOf('u', null, NINETY, [{ id: 'm1', kind: 'tee', pointId: 'up0', t: 0.5 }])] };
  const t = projectTotals({ documents: [doc('d1', { 0: p })] });
  assert.equal(t.unscaledRoutes, 1);
  assert.equal(t.count90, 1);
  assert.equal(t.teesStraight, 1);
  near(t.metres, pageTotals(p).metres);
  assert.match(unscaledNote(t), /^1 route has no scale and is not in the length \(its fittings are counted\)$/);
  assert.match(unscaledNote({ unscaledRoutes: 3 }), /^3 routes have no scale and are not in the length \(their fittings are counted\)$/);
  assert.equal(unscaledNote({ unscaledRoutes: 0 }), null);
});

test('with no scale anywhere there are no metres, and the line says it is paper', () => {
  const p = { ...page(), scales: [], routes: [routeOf('u', null, [[0, 0], [72, 0]])] };
  const t = projectTotals({ documents: [doc('d1', { 0: p })] });
  assert.equal(t.metres, null);
  assert.equal(totalLine('Total, this page', t), 'Total, this page: 1 route, 25.4 mm on paper, no scale');
});

test('an empty project has no routes and the counts text keeps zeros', () => {
  const t = projectTotals({ documents: [] });
  assert.equal(t.routes, 0);
  assert.equal(t.metres, null);
  assert.equal(totalCountsText(t), '0 × 90° elbows, 0 × 45° elbows, 0 tees (straight), 0 tees (branch)');
  assert.equal(totalCountsText({ count90: 1, count45: 1, teesStraight: 1, teesBranch: 2 }), '1 × 90° elbow, 1 × 45° elbow, 1 tee (straight), 2 tees (branch)');
});

import { panelLine, quietNote } from '../../js/core/totals-text.js';

test('totals block wording: metres, or paper length with a prompt when nothing has a scale', () => {
  assert.equal(panelLine('This file', { routes: 5, metres: 128.449, paperMm: 10 }), 'This file: 5 routes, 128.45 m');
  assert.equal(panelLine('This page', { routes: 1, metres: null, paperMm: 25.4 }), 'This page: 1 route, 25.4 mm on paper');
  assert.equal(quietNote({ metres: null, unscaledRoutes: 2 }), 'Set a scale to see lengths in metres');
  assert.equal(quietNote({ metres: 3, unscaledRoutes: 1 }), '1 route without a scale isn\u2019t in the length');
  assert.equal(quietNote({ metres: 3, unscaledRoutes: 2 }), '2 routes without a scale aren\u2019t in the length');
  assert.equal(quietNote({ metres: 3, unscaledRoutes: 0 }), null);
  assert.equal(quietNote({ metres: null, unscaledRoutes: 0 }), null);
});

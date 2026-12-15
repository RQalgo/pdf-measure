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
  assert.deepEqual([s.n, s.count90, s.count45, s.tees, s.valves], [100, 1, 0, 2, 1]);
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
    { id: 'b', scaleId: 's2', bends: {}, markers: [{ id: 'n', kind: 'valve', pointId: 'p0', t: 0 }], points: pts([[0, 0], [100, 0], [100, 100], [200, 100]]) },
    { id: 'c', scaleId: null, bends: {}, markers: [], points: pts([[0, 0], [50, 0]]) },
  ];
  p.measures = [{ id: 'q', scaleId: 's1', a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } }];
  const t = pageTotals(p);
  assert.deepEqual([t.routes, t.unscaledRoutes, t.count90, t.count45, t.tees, t.valves], [3, 1, 3, 0, 1, 1]);
  near(t.metres, (200 * 100 + 300 * 50) * 25.4 / 72 / 1000);
  near(t.paperMm, 550 * 25.4 / 72);
  assert.equal(pageTotals({ ...p, routes: [] }).routes, 0);
  assert.equal(pageTotals({ ...p, routes: [] }).metres, null);
  assert.equal(pageTotals({ ...p, routes: [p.routes[2]] }).metres, null, 'nothing has a scale');
  assert.ok(pageTotals({ ...p, routes: [p.routes[0]] }).metres > 0);
});

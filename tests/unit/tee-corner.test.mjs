import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elbows, teeCorners } from '../../js/core/bends.js';
import { addMarker, elbowState, moveMarker, removeMarker, setElbow } from '../../js/core/fittings.js';
import { elbowTotals, teePlacedNote, teeRemovedNote } from '../../js/core/elbow-words.js';
import { mergeRoutes, removePoint, reverseRoute, splitRoute } from '../../js/core/route-edit.js';
import { routeSummary } from '../../js/core/totals.js';
import { routeCopyText, routesTableText } from '../../js/core/results.js';

const mk = (pts, extra = {}) => ({ id: 'r1', name: 'Route 1', color: '#000', scaleId: 's1', bends: {}, markers: [], points: pts.map(([x, y], i) => ({ id: `p${i}`, x, y })), ...extra });
const L = () => mk([[0, 0], [100, 0], [100, 100], [200, 100]]);
const counts = (r) => { const e = elbows(r); return [e.count90, e.count45]; };
const tee = (r, pointId, t = 0) => addMarker(r, 'tee', { pointId, t }, `m${r.markers.length}`);

test('a tee on a corner replaces its elbow; only that corner', () => {
  assert.deepEqual(counts(L()), [2, 0]);
  assert.deepEqual(counts(tee(L(), 'p1')), [1, 0]);
  assert.deepEqual(counts(tee(tee(L(), 'p1'), 'p2')), [0, 0]);
});

test('a tee in the middle of a segment, and valves anywhere, change no elbow', () => {
  assert.deepEqual(counts(tee(L(), 'p0', 0.5)), [2, 0]);
  assert.deepEqual(counts(addMarker(L(), 'valve', { pointId: 'p1', t: 0 })), [2, 0]);
});

test('removing or moving the tee brings the elbow back; nothing is stored', () => {
  const r = tee(L(), 'p1');
  assert.deepEqual(r.bends, {});
  assert.deepEqual(counts(removeMarker(r, 'm0')), [2, 0]);
  assert.deepEqual(counts(moveMarker(r, 'm0', { pointId: 'p0', t: 0.5 })), [2, 0]);
});

test('a user correction at that corner still wins', () => {
  const r = setElbow(tee(L(), 'p1'), 'p1', '90');
  assert.deepEqual(counts(r), [2, 0]);
  assert.deepEqual(counts(tee(mk([[0, 0], [100, 0], [100, 100]], { bends: { p1: 'none' } }), 'p1')), [0, 0]);
});

test('t = 1 on the segment before a corner is the same place (a reversed route)', () => {
  const r = L();
  const flipped = reverseRoute(tee(r, 'p1'));
  assert.deepEqual([...teeCorners(flipped)], ['p1']);
  assert.deepEqual(counts(flipped), [1, 0]);
});

test('a tee on any point of a swept bend counts for the whole group', () => {
  const arc = [[0, 0], [100, 0], [102, 1], [103, 3], [103, 100]];
  const plain = mk(arc);
  assert.deepEqual(counts(plain), [1, 0]);
  for (const id of ['p1', 'p2', 'p3']) assert.deepEqual(counts(tee(plain, id)), [0, 0], id);
});

test('state, totals, copied tables follow the rule', () => {
  const r = tee(L(), 'p1');
  assert.equal(elbowState(r, 'p1').kind, 'none');
  assert.equal(elbowState(r, 'p1').autoKind, 'none');
  assert.equal(elbowState(r, 'p1').tee, 'branch');
  const page = { scales: [{ id: 's1', n: 100 }], routes: [r] };
  assert.equal(routeSummary(page, r).count90, 1);
  assert.equal(routeSummary(page, r).teesBranch, 1);
  assert.equal(routeSummary(page, r).teesStraight, 0);
  assert.match(routeCopyText(page, r), /90° elbows\t1\t/);
  assert.match(routeCopyText(page, r), /Tees \(branch\)\t1\t/);
  assert.match(routesTableText(page), /Route 1\t[\d.]+\t[\d.]+\t1\t0\t0\t1\t100/);
});

test('split and merge follow the rule, and the notes say so', () => {
  const r = tee(L(), 'p1');
  const { first, second } = splitRoute(r, 'p2');
  assert.deepEqual(elbowTotals({ routes: [first, second] }, [first.id, second.id]), { count90: 0, count45: 0 });
  const a = mk([[0, 0], [100, 0]], { id: 'a' });
  const b = tee(mk([[100, 0], [100, 100], [200, 100]], { id: 'b' }), 'p0');
  b.points = b.points.map((p) => ({ ...p, id: `b${p.id}` }));
  b.markers = [{ ...b.markers[0], pointId: 'bp0' }];
  const joined = mergeRoutes(a, b).route;
  assert.deepEqual(counts(joined), [1, 0], 'the tee at the join takes the join, the far corner stays');
});

test('the words', () => {
  assert.equal(teePlacedNote('90'), 'Tee (branch) placed. The 90° elbow at this corner is no longer counted.');
  assert.equal(teePlacedNote('45'), 'Tee (branch) placed. The 45° elbow at this corner is no longer counted.');
  assert.equal(teePlacedNote('none'), null);
  assert.equal(teeRemovedNote('90'), 'Tee (branch) removed. The 90° elbow at this corner is counted again.');
});

test('removing the first point keeps a tee stored on the corner next to it (t = 1 on the first segment)', () => {
  const r = { ...L(), markers: [{ id: 'm0', kind: 'tee', pointId: 'p0', t: 1 }, { id: 'm1', kind: 'valve', pointId: 'p0', t: 0.5 }] };
  const out = removePoint(r, 'p0');
  assert.deepEqual(out.markers.map((m) => [m.id, m.pointId, m.t]), [['m0', 'p1', 0]]);
  assert.equal(out.markers.filter((m) => m.kind === 'tee').length, 1);
});

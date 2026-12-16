import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { appendPoint, insertPoint, markerPosition, movePoint, prependPoint, pruneBends, removePoint } from '../../js/core/route-edit.js';

const route = (pts, extra = {}) => ({
  id: 'r1', name: 'Route 1', color: '#000', scaleId: null,
  points: pts.map(([x, y], i) => ({ id: `p${i}`, x, y })), bends: {}, markers: [], ...extra,
});
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const nearPt = (a, b, eps = 1e-9) => { near(a.x, b.x, eps); near(a.y, b.y, eps); };

describe('insertPoint', () => {
  test('adds a corner after the given point and leaves the input alone', () => {
    const r = route([[0, 0], [10, 0], [10, 10]]);
    const copy = structuredClone(r);
    const out = insertPoint(r, 0, { x: 4, y: 0 }, 'new');
    assert.deepEqual(out.points.map((p) => p.id), ['p0', 'new', 'p1', 'p2']);
    assert.deepEqual(r, copy);
    assert.throws(() => insertPoint(r, 2, { x: 0, y: 0 }), RangeError);
    assert.throws(() => insertPoint(r, -1, { x: 0, y: 0 }), RangeError);
  });

  test('a corner on the segment keeps every marker exactly where it was', () => {
    const r = route([[0, 0], [10, 0], [10, 10]], { markers: [
      { id: 'm1', kind: 'tee', pointId: 'p0', t: 0.2 },
      { id: 'm2', kind: 'valve', pointId: 'p0', t: 0.9 },
      { id: 'm3', kind: 'tee', pointId: 'p1', t: 0.5 },
    ] });
    const out = insertPoint(r, 0, { x: 5, y: 0 }, 'n');
    const at = (id) => markerPosition(out, out.markers.find((m) => m.id === id));
    nearPt(at('m1'), { x: 2, y: 0 });
    nearPt(at('m2'), { x: 9, y: 0 });
    nearPt(at('m3'), { x: 10, y: 5 });
    assert.equal(out.markers.find((m) => m.id === 'm1').pointId, 'p0');
    assert.equal(out.markers.find((m) => m.id === 'm2').pointId, 'n');
    assert.equal(out.markers.find((m) => m.id === 'm3').pointId, 'p1');
  });

  test('a corner dragged off the segment puts each marker on the nearest new segment', () => {
    const r = route([[0, 0], [10, 0]], { markers: [{ id: 'm1', kind: 'tee', pointId: 'p0', t: 0.1 }, { id: 'm2', kind: 'tee', pointId: 'p0', t: 0.9 }] });
    const out = insertPoint(r, 0, { x: 5, y: 8 }, 'n');
    assert.equal(out.markers[0].pointId, 'p0');
    assert.equal(out.markers[1].pointId, 'n');
    for (const m of out.markers) {
      assert.ok(m.t >= 0 && m.t <= 1);
      const pos = markerPosition(out, m);
      const orig = { x: m.id === 'm1' ? 1 : 9, y: 0 };
      assert.ok(Math.hypot(pos.x - orig.x, pos.y - orig.y) < 4, 'stays near its old place');
    }
  });

  test('bend corrections of other points survive', () => {
    const r = route([[0, 0], [10, 0], [10, 10], [20, 10]], { bends: { p1: '45', p2: 'none' } });
    assert.deepEqual(insertPoint(r, 1, { x: 10, y: 5 }).bends, { p1: '45', p2: 'none' });
  });
});

describe('removePoint', () => {
  test('refuses to leave fewer than two points or to remove an unknown point', () => {
    assert.throws(() => removePoint(route([[0, 0], [1, 1]]), 'p0'), /two points/);
    assert.throws(() => removePoint(route([[0, 0], [1, 1], [2, 2]]), 'nope'), /No point/);
  });

  test('removing a straight-through corner keeps markers at the same place', () => {
    const r = route([[0, 0], [5, 0], [10, 0]], { markers: [
      { id: 'a', kind: 'tee', pointId: 'p0', t: 0.5 },
      { id: 'b', kind: 'valve', pointId: 'p1', t: 0.5 },
    ] });
    const out = removePoint(r, 'p1');
    assert.deepEqual(out.points.map((p) => p.id), ['p0', 'p2']);
    nearPt(markerPosition(out, out.markers[0]), { x: 2.5, y: 0 });
    nearPt(markerPosition(out, out.markers[1]), { x: 7.5, y: 0 });
    assert.ok(out.markers.every((m) => m.pointId === 'p0'));
  });

  test('removing an elbow moves markers to the nearest spot on the shortcut', () => {
    const r = route([[0, 0], [10, 0], [10, 10]], { markers: [{ id: 'a', kind: 'tee', pointId: 'p1', t: 1 }] });
    const out = removePoint(r, 'p1');
    const pos = markerPosition(out, out.markers[0]);
    nearPt(pos, { x: 10, y: 10 }); // (10, 10) lies on the diagonal, which now ends there
  });

  test('removing an end drops the markers of the segment that goes with it', () => {
    const r = route([[0, 0], [10, 0], [10, 10]], { markers: [
      { id: 'a', kind: 'tee', pointId: 'p0', t: 0.5 },
      { id: 'b', kind: 'tee', pointId: 'p1', t: 0.5 },
    ] });
    assert.deepEqual(removePoint(r, 'p0').markers.map((m) => m.id), ['b']);
    assert.deepEqual(removePoint(r, 'p2').markers.map((m) => m.id), ['a']);
  });

  test('bends of the removed point go, and entries on points that become ends go too', () => {
    const r = route([[0, 0], [10, 0], [10, 10], [20, 10]], { bends: { p1: '90', p2: '45' } });
    assert.deepEqual(removePoint(r, 'p2').bends, { p1: '90' });
    assert.deepEqual(removePoint(r, 'p1').bends, { p2: '45' });
    assert.deepEqual(removePoint(route([[0, 0], [10, 0], [10, 10]], { bends: { p1: '90' } }), 'p2').bends, {}, 'p1 became an end');
    const longer = route([[0, 0], [10, 0], [10, 10], [20, 10], [20, 20]], { bends: { p1: '90', p2: '45', p3: 'none' } });
    assert.deepEqual(removePoint(longer, 'p2').bends, { p1: '90', p3: 'none' });
    assert.deepEqual(removePoint(longer, 'p4').bends, { p1: '90', p2: '45' });
  });
});

describe('movePoint, appendPoint, prependPoint', () => {
  test('movePoint keeps ids and markers along the segment', () => {
    const r = route([[0, 0], [10, 0], [10, 10]], { markers: [{ id: 'a', kind: 'tee', pointId: 'p0', t: 0.5 }] });
    const out = movePoint(r, 'p1', { x: 20, y: 0 });
    assert.deepEqual(out.points.map((p) => p.id), ['p0', 'p1', 'p2']);
    assert.deepEqual(out.points[1], { id: 'p1', x: 20, y: 0 });
    assert.deepEqual(out.markers, r.markers);
    assert.equal(r.points[1].x, 10);
    assert.throws(() => movePoint(r, 'zz', { x: 0, y: 0 }), RangeError);
  });

  test('append and prepend add at the ends and keep existing corrections', () => {
    const r = route([[0, 0], [10, 0], [10, 5]], { bends: { p1: '90' } });
    const a = appendPoint(r, { x: 10, y: 10 }, 'z');
    assert.deepEqual(a.points.map((p) => p.id), ['p0', 'p1', 'p2', 'z']);
    assert.deepEqual(a.bends, { p1: '90' });
    const b = prependPoint(r, { x: -5, y: 0 }, 'y');
    assert.deepEqual(b.points.map((p) => p.id), ['y', 'p0', 'p1', 'p2']);
    assert.ok(appendPoint(r, { x: 1, y: 1 }).points.at(-1).id, 'gets an id when none is given');
  });
});

describe('pruneBends', () => {
  test('keeps only inner points', () => {
    const r = route([[0, 0], [1, 0], [1, 1]], { bends: { p0: '90', p1: '90', p2: '45', gone: 'none' } });
    assert.deepEqual(pruneBends(r).bends, { p1: '90' });
  });
});

describe('removePoint and a fitting on the corner next to the end', () => {
  const base = () => route([[0, 0], [10, 0], [10, 10], [20, 10]]);
  test('removing the last corner moves a t = 0 fitting on the corner before it to the end of the segment before; others go', () => {
    const r = base();
    r.markers = [{ id: 'a', kind: 'tee', pointId: 'p2', t: 0 }, { id: 'b', kind: 'valve', pointId: 'p2', t: 0.5 }];
    const out = removePoint(r, 'p3');
    assert.deepEqual(out.markers, [{ id: 'a', kind: 'tee', pointId: 'p1', t: 1 }]);
    nearPt(markerPosition(out, out.markers[0]), { x: 10, y: 10 });
  });
  test('removing the first corner keeps a fitting on the corner after it', () => {
    const r = base();
    r.markers = [{ id: 'a', kind: 'tee', pointId: 'p1', t: 0 }, { id: 'b', kind: 'valve', pointId: 'p0', t: 0.5 }];
    assert.deepEqual(removePoint(r, 'p0').markers, [{ id: 'a', kind: 'tee', pointId: 'p1', t: 0 }]);
  });
});

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { elbows } from '../../js/core/bends.js';
import {
  addMarker, elbowState, elbowTags, moveMarker, nextElbowChoice, placementAt, removeMarker, setElbow,
} from '../../js/core/fittings.js';
import { markerPosition, insertPoint, removePoint } from '../../js/core/route-edit.js';
import { fittingParts } from '../../js/core/route-text.js';

const route = (pts, extra = {}) => ({
  id: 'r1', name: 'Route 1', color: '#000', scaleId: null,
  points: pts.map(([x, y], i) => ({ id: `p${i}`, x, y })), bends: {}, markers: [], ...extra,
});
const L = () => route([[0, 0], [100, 0], [100, 100], [200, 100]]);
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

describe('placementAt', () => {
  test('finds the nearest place on a segment', () => {
    const p = placementAt(L(), { x: 40, y: 7 });
    assert.equal(p.pointId, 'p0');
    near(p.t, 0.4);
    near(p.x, 40);
    near(p.y, 0);
    near(p.distance, 7);
  });

  test('a corner always reads as t = 0 on the segment that starts there', () => {
    for (const pt of [{ x: 100, y: 0 }, { x: 103, y: -2 }]) {
      const p = placementAt(L(), pt);
      assert.deepEqual([p.pointId, p.t], ['p1', 0]);
    }
  });

  test('the last corner reads as t = 1 on the last segment, the first as t = 0', () => {
    const end = placementAt(L(), { x: 250, y: 100 });
    assert.deepEqual([end.pointId, end.t], ['p2', 1]);
    const start = placementAt(L(), { x: -30, y: 0 });
    assert.deepEqual([start.pointId, start.t], ['p0', 0]);
  });

  test('a corner within the snap radius wins; outside it the nearest point does', () => {
    const snapped = placementAt(L(), { x: 94, y: 0 }, { cornerRadiusPt: 8 });
    assert.deepEqual([snapped.pointId, snapped.t], ['p1', 0]);
    near(snapped.distance, 6);
    const free = placementAt(L(), { x: 94, y: 0 }, { cornerRadiusPt: 5 });
    assert.equal(free.pointId, 'p0');
    near(free.t, 0.94);
  });

  test('works on a two-point route and gives nothing for fewer', () => {
    const p = placementAt(route([[0, 0], [10, 0]]), { x: 5, y: 3 });
    assert.deepEqual([p.pointId, p.t], ['p0', 0.5]);
    assert.equal(placementAt(route([[0, 0]]), { x: 1, y: 1 }), null);
  });

  test('every placement is readable by markerPosition', () => {
    const r = L();
    for (const pt of [{ x: 40, y: 7 }, { x: 100, y: 0 }, { x: 250, y: 100 }, { x: 100, y: 50 }]) {
      const p = placementAt(r, pt);
      const at = markerPosition(r, p);
      near(at.x, p.x, 1e-9);
      near(at.y, p.y, 1e-9);
    }
  });
});

describe('markers', () => {
  test('add, move and remove leave the input alone', () => {
    const r = L();
    const a = addMarker(r, 'tee', { pointId: 'p0', t: 0.5 }, 'm1');
    assert.equal(r.markers.length, 0);
    assert.deepEqual(a.markers, [{ id: 'm1', kind: 'tee', pointId: 'p0', t: 0.5 }]);
    const b = moveMarker(a, 'm1', { pointId: 'p1', t: 0.25 });
    assert.deepEqual(b.markers[0], { id: 'm1', kind: 'tee', pointId: 'p1', t: 0.25 });
    assert.equal(a.markers[0].pointId, 'p0');
    assert.deepEqual(removeMarker(b, 'm1').markers, []);
  });

  test('a marker keeps its place on the drawing when a corner is added on its segment, and a corner is removed', () => {
    let r = addMarker(L(), 'valve', { pointId: 'p1', t: 0.5 }, 'm1'); // at (100, 50)
    r = insertPoint(r, 1, { x: 100, y: 80 }, 'n');
    let at = markerPosition(r, r.markers[0]);
    near(at.x, 100);
    near(at.y, 50);
    r = removePoint(r, 'n');
    at = markerPosition(r, r.markers[0]);
    near(at.x, 100);
    near(at.y, 50);
  });
});

describe('elbow corrections', () => {
  test('automatic corners have no choice stored and no tag for a straight joint', () => {
    const r = route([[0, 0], [100, 0], [200, 5], [300, 5]]);
    assert.equal(elbowState(r, 'p1').choice, 'auto');
    assert.deepEqual(elbowTags(r).map((t) => [t.pointId, t.kind, t.auto]), []);
    assert.equal(elbowState(r, 'p0'), null);
    assert.equal(elbowState(r, 'p3'), null);
  });

  test('tags: counted elbows are automatic, corrected ones are not, and "not an elbow" shows once corrected', () => {
    let r = L();
    assert.deepEqual(elbowTags(r).map((t) => [t.pointId, t.kind, t.auto]), [['p1', '90', true], ['p2', '90', true]]);
    r = setElbow(r, 'p1', '45');
    r = setElbow(r, 'p2', 'none');
    assert.deepEqual(elbowTags(r).map((t) => [t.pointId, t.kind, t.auto]), [['p1', '45', false], ['p2', 'none', false]]);
    const e = elbows(r);
    assert.deepEqual([e.count90, e.count45], [0, 1]);
  });

  test('setElbow stores the choice on the lead point and Automatic removes it', () => {
    let r = setElbow(L(), 'p1', '45');
    assert.deepEqual(r.bends, { p1: '45' });
    r = setElbow(r, 'p1', 'auto');
    assert.deepEqual(r.bends, {});
    assert.deepEqual(L().bends, {});
  });

  // A swept bend: three 30 degree turns, the segments between them 2 pt long, then a 20 pt run.
  const swept = () => {
    const pts = [[0, 0], [100, 0]];
    let a = 0;
    let [x, y] = pts[1];
    for (let i = 0; i < 3; i++) {
      a += (30 * Math.PI) / 180;
      x += Math.cos(a) * 2;
      y += Math.sin(a) * 2;
      pts.push([x, y]);
    }
    pts.push([x + Math.cos(a) * 100, y + Math.sin(a) * 100]);
    return route(pts, { bends: {} });
  };

  test('a swept bend is one elbow and any of its corners answers with the group', () => {
    const r = swept();
    assert.equal(elbows(r).count90, 1);
    const s = elbowState(r, 'p2');
    assert.equal(s.group.length, 3);
    assert.equal(s.autoKind, '90');
    assert.equal(elbowTags(r).length, 1);
    assert.equal(elbowState(r, 'p1').lead, s.lead);
  });

  test('correcting a swept bend replaces every correction in the group and leaves other corners alone', () => {
    let r = swept();
    const state = elbowState(r, 'p1');
    // An old correction on a non-lead point of the group, and one elsewhere.
    const other = state.group.find((id) => id !== state.lead);
    r = { ...r, bends: { [other]: 'none', p9: '90' } };
    assert.equal(elbowState(r, 'p1').kind, 'none');
    r = setElbow(r, other, '45');
    assert.deepEqual(r.bends, { p9: '90', [state.lead]: '45' });
    assert.equal(elbows(r).count45, 1);
    r = setElbow(r, state.group[0], 'auto');
    assert.deepEqual(r.bends, { p9: '90' });
    assert.equal(elbows(r).count90, 1);
  });

  test('cycling goes Automatic, then each other choice, skipping one that counts the same as Automatic', () => {
    const cycle = (r, id) => {
      const seen = [];
      for (let i = 0; i < 4; i++) {
        const next = nextElbowChoice(elbowState(r, id));
        seen.push(next);
        r = setElbow(r, id, next);
      }
      return seen;
    };
    assert.deepEqual(cycle(L(), 'p1'), ['45', 'none', 'auto', '45']); // automatic is 90, so 90 is skipped
    const gentle = route([[0, 0], [100, 0], [200, 5], [300, 5]]); // automatic is none
    assert.deepEqual(cycle(gentle, 'p1'), ['90', '45', 'auto', '90']);
    const fortyFive = route([[0, 0], [100, 0], [200, 100], [300, 100]]);
    assert.equal(elbowState(fortyFive, 'p1').autoKind, '45');
    assert.deepEqual(cycle(fortyFive, 'p1'), ['90', 'none', 'auto', '90']);
  });

  test('a correction on a corner that is removed goes with it', () => {
    let r = setElbow(L(), 'p1', '45');
    r = removePoint(r, 'p1');
    assert.deepEqual(r.bends, {});
  });
});

describe('fittingParts', () => {
  test('lists non-zero counts only, with plural forms', () => {
    assert.deepEqual(fittingParts({ count90: 3, count45: 1, tees: 2, valves: 1 }), ['3 × 90°', '1 × 45°', '2 tees', '1 valve']);
    assert.deepEqual(fittingParts({ count90: 0, count45: 0, tees: 1, valves: 3 }), ['1 tee', '3 valves']);
    assert.deepEqual(fittingParts({ count90: 0, count45: 0, tees: 0, valves: 0 }), []);
  });
});

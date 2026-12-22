import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeFittings, junctionTees, junctionKeys, junctionTeeAtEnd, nearMiss, teeKindAt, JUNCTION_TOUCH_PT } from '../../js/core/junctions.js';
import { addMarker, elbowState, setElbow } from '../../js/core/fittings.js';
import { junctionChange, junctionScaleClash, autoTeeNote, nearMissNote } from '../../js/core/junction-words.js';
import { deletionTeeNote } from '../../js/core/elbow-words.js';
import { routeSummary, pageTotals, projectTotals } from '../../js/core/totals.js';
import { mergeRoutes, movePoint, splitRoute } from '../../js/core/route-edit.js';
import { createStore } from '../../js/core/store.js';
import { createDoc } from '../../js/core/model.js';

/** A route from [x, y] pairs. Point ids are `<id>p<index>`. */
const mk = (id, pts, extra = {}) => ({
  id, name: `Route ${id.slice(1)}`, color: '#000', scaleId: 's1', bends: {}, markers: [],
  points: pts.map(([x, y], i) => ({ id: `${id}p${i}`, x, y })), ...extra,
});
const page = (...routes) => ({ scales: [{ id: 's1', n: 100 }], routes });
const fit = (p, r) => { const f = routeFittings(p, r); return [f.count90, f.count45, f.teesStraight, f.teesBranch]; };

test('a branch that starts on a straight stretch gives the passing route a tee (straight) and the branch nothing', () => {
  const a = mk('r1', [[0, 0], [100, 0]]);
  const b = mk('r2', [[50, 0], [50, 60]]);
  const p = page(a, b);
  assert.deepEqual(fit(p, a), [0, 0, 1, 0]);
  assert.deepEqual(fit(p, b), [0, 0, 0, 0]);
  const [tee] = junctionTees(p, a);
  assert.equal(tee.kind, 'straight');
  assert.deepEqual([tee.x, tee.y], [50, 0]);
  assert.deepEqual(tee.branches, [{ routeId: 'r2', name: 'Route 2', end: 'start' }]);
});

test('a branch that ends on a corner gives a tee (branch) that replaces the elbow', () => {
  const a = mk('r1', [[0, 0], [50, 0], [50, 50]]);
  assert.deepEqual(fit(page(a), a), [1, 0, 0, 0]);
  const b = mk('r2', [[80, 40], [50, 0]]); // ends on the corner
  const p = page(a, b);
  assert.deepEqual(fit(p, a), [0, 0, 0, 1]);
  assert.deepEqual(fit(p, b), [0, 0, 0, 0]);
  assert.equal(junctionTees(p, a)[0].branches[0].end, 'end');
  assert.equal(junctionTees(p, a)[0].pointId, 'r1p1');
});

test('a corner of 45 degrees is a corner too; a turn under 15 degrees is a straight stretch', () => {
  const a45 = mk('r1', [[0, 0], [50, 0], [100, 50]]);
  const b = mk('r2', [[50, 0], [50, -40]]);
  assert.deepEqual(fit(page(a45, b), a45), [0, 0, 0, 1]);
  const aSlight = mk('r1', [[0, 0], [50, 0], [100, 5]]); // 5.7 degrees
  assert.deepEqual(fit(page(aSlight, b), aSlight), [0, 0, 1, 0]);
});

test('a swept bend is one corner: a branch on any of its points gives one tee (branch) and no elbow', () => {
  // Three small turns of about 30 degrees each, 2 pt apart: one swept 90 degree bend.
  const pts = [[0, 0], [50, 0], [52, 0], [53.7, 1], [54.7, 2.7], [54.7, 4.7], [54.7, 60]];
  const a = mk('r1', pts);
  const alone = routeFittings(page(a), a);
  assert.equal(alone.count90 + alone.count45, 1, 'one swept elbow');
  for (const k of [2, 3, 4]) {
    const b = mk('r2', [[pts[k][0] + 10, pts[k][1] - 30], pts[k]]);
    const f = routeFittings(page(a, b), a);
    assert.deepEqual([f.count90, f.count45, f.teesStraight, f.teesBranch], [0, 0, 0, 1], `branch on point ${k}`);
  }
  const b1 = mk('r2', [[60, -30], pts[2]]);
  const b2 = mk('r3', [[70, 30], pts[3]]);
  assert.deepEqual(fit(page(a, b1, b2), a), [0, 0, 0, 1], 'two branches on one swept bend are one tee');
});

test('routes that meet end to end, and routes that only cross, get nothing', () => {
  const a = mk('r1', [[0, 0], [50, 0]]);
  const b = mk('r2', [[50, 0], [50, 50]]);
  assert.deepEqual(fit(page(a, b), a), [0, 0, 0, 0]);
  assert.deepEqual(fit(page(a, b), b), [0, 0, 0, 0]);
  const c = mk('r1', [[0, 0], [100, 0]]);
  const d = mk('r2', [[50, -30], [50, 30]]);
  assert.deepEqual(fit(page(c, d), c), [0, 0, 0, 0]);
  assert.deepEqual(fit(page(c, d), d), [0, 0, 0, 0]);
  const e = mk('r2', [[50.5, 0], [50.5, 50]]); // an end within 1 pt of the other route's own end
  assert.deepEqual(fit(page(mk('r1', [[0, 0], [50, 0]]), e), mk('r1', [[0, 0], [50, 0]])), [0, 0, 0, 0]);
});

test('touching means within 1 pt on paper, at any zoom', () => {
  assert.equal(JUNCTION_TOUCH_PT, 1);
  const a = mk('r1', [[0, 0], [100, 0]]);
  assert.deepEqual(fit(page(a, mk('r2', [[50, 0.9], [50, 60]])), a), [0, 0, 1, 0]);
  assert.deepEqual(fit(page(a, mk('r2', [[50, 1.1], [50, 60]])), a), [0, 0, 0, 0]);
  assert.deepEqual(fit(page(a, mk('r2', [[50, -0.9], [50, -60]])), a), [0, 0, 1, 0], 'either side');
});

test('several branches at the same place make one tee; at different places, one each', () => {
  const a = mk('r1', [[0, 0], [100, 0]]);
  const up = mk('r2', [[50, 0], [50, 40]]);
  const down = mk('r3', [[50, 0.5], [50, -40]]);
  assert.deepEqual(fit(page(a, up, down), a), [0, 0, 1, 0]);
  assert.equal(junctionTees(page(a, up, down), a)[0].branches.length, 2);
  const far = mk('r4', [[80, 0], [80, 40]]);
  assert.deepEqual(fit(page(a, up, down, far), a), [0, 0, 2, 0]);
});

test('two overlapping routes that both pass through the place each get the tee, and each is counted in the totals', () => {
  const a = mk('r1', [[0, 0], [100, 0]]);
  const a2 = mk('r2', [[0, 0], [100, 0]]); // the same pipe drawn twice
  const b = mk('r3', [[50, 0], [50, 40]]);
  const p = page(a, a2, b);
  assert.deepEqual(fit(p, a), [0, 0, 1, 0]);
  assert.deepEqual(fit(p, a2), [0, 0, 1, 0]);
  assert.equal(pageTotals(p).teesStraight, 2);
  assert.ok(pageTotals(p).paperMm > 0 && Math.abs(pageTotals(p).paperMm - (routeSummary(p, a).paperMm + routeSummary(p, a2).paperMm + routeSummary(p, b).paperMm)) < 1e-9);
});

test("a route's own end on its own start or its own end segment is ignored", () => {
  const closed = mk('r1', [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]); // closes on its own start
  assert.deepEqual(fit(page(closed), closed), [3, 0, 0, 0]);
  const hook = mk('r2', [[0, 0], [100, 0], [100, 0.3]]); // a tiny last leg: the end is on the corner it shares
  assert.equal(junctionTees(page(hook), hook).length, 0);
});

test('a route that ends on its own middle has a tee there, of the kind the place is', () => {
  const six = mk('r1', [[0, 0], [100, 0], [100, 100], [50, 100], [50, 0.2]]);
  const [tee, ...more] = junctionTees(page(six), six);
  assert.equal(more.length, 0);
  assert.equal(tee.kind, 'straight');
  assert.deepEqual(tee.branches.map((b) => [b.routeId, b.end]), [['r1', 'end']]);
  const corner = mk('r2', [[0, 0], [100, 0], [100, 100], [-50, 100], [-50, 50], [100, 0.1]]);
  assert.equal(junctionTees(page(corner), corner)[0].pointId, 'r2p1');
  assert.deepEqual(fit(page(corner), corner).slice(2), [0, 1]);
});

test('a branch at the start point of a closed loop counts a tee on the loop, the branch nothing', () => {
  const loop = mk('r1', [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]);
  const branch = mk('r2', [[0, 0], [-60, -30]]);
  const p = page(loop, branch);
  assert.deepEqual(fit(p, loop), [3, 0, 0, 1], 'the turn at the start is 90 degrees: a branch');
  assert.deepEqual(fit(p, branch), [0, 0, 0, 0]);
  const smooth = mk('r3', [[0, 0], [100, 0], [100, 100], [-100, 100], [-100, 5], [0, 0]]);
  assert.equal(routeFittings(page(smooth, mk('r4', [[0, 0], [30, -30]])), smooth).teesStraight, 1, 'a gentle closing turn is straight');
});

test('a branch end that runs along the other route is no junction; one that leaves is', () => {
  const a = mk('r1', [[0, 0], [100, 0]]);
  const along = mk('r2', [[50, 0], [80, 3]]); // lies along it (about 6 degrees)
  assert.deepEqual(fit(page(a, along), a), [0, 0, 0, 0]);
  const back = mk('r3', [[50, 0], [20, -2]]);
  assert.deepEqual(fit(page(a, back), a), [0, 0, 0, 0]);
  const leaves = mk('r4', [[50, 0], [80, 30]]); // 45 degrees
  assert.deepEqual(fit(page(a, leaves), a), [0, 0, 1, 0]);
  const overlap = mk('r5', [[60, 0], [140, 0]]); // carrying on a pipe with an overlap
  const first = mk('r6', [[0, 0], [80, 0]]);
  assert.deepEqual(fit(page(first, overlap), first), [0, 0, 0, 0]);
  assert.deepEqual(fit(page(first, overlap), overlap), [0, 0, 0, 0]);
  const cornerMain = mk('r7', [[0, 0], [50, 0], [50, 50]]);
  assert.deepEqual(fit(page(cornerMain, mk('r8', [[50, 0], [50, -40]])), cornerMain), [0, 0, 0, 1], 'straight on at a corner leaves the corner');
  assert.deepEqual(fit(page(cornerMain, mk('r9', [[50, 0], [90, 0]])), cornerMain), [0, 0, 0, 1], 'the other way too');
  assert.deepEqual(fit(page(cornerMain, mk('r10', [[50, 0], [50, 30]])), cornerMain), [1, 0, 0, 0], 'along its second leg: no tee');
});

test('at a corner made of two points very close together, a branch counts the same whichever way either route is drawn', () => {
  const corner = [[0, 0], [49.8, 0], [50, 0.2], [50, 50]]; // the two corner points are 0.28 pt apart
  const flip = (pts) => [...pts].reverse();
  const cases = [
    ['along the first leg', [[49.8, 0], [20, 0]], [1, 0, 0, 0]],
    ['along the second leg', [[50, 0.2], [50, 30]], [1, 0, 0, 0]],
    ['along the first leg, from the other point', [[50, 0.2], [20, 0.2]], [1, 0, 0, 0]],
    ['along the second leg, from the other point', [[49.8, 0], [49.8, 30]], [1, 0, 0, 0]],
    ['leaving', [[50, 0.2], [80, 0.2]], [0, 0, 0, 1]],
  ];
  for (const [what, branch, want] of cases) {
    for (const main of [corner, flip(corner)]) {
      for (const pts of [branch, flip(branch)]) {
        const a = mk('r1', main);
        assert.deepEqual(fit(page(a, mk('r2', pts)), a), want, `${what}, main from ${main[0]}, branch from ${pts[0]}`);
      }
    }
  }
});

test('a corner made of a few close points: the legs are those beyond all of them, whichever way the route is drawn', () => {
  const cases = [
    ['three points, a branch leaving at 45 degrees', [[0, 0], [50, 0], [50.3, 0.1], [50.4, 0.4], [50.4, 50]], [[50, 0], [80, 30]], 1],
    ['points 0.7 pt apart, a branch along the second leg', [[0, 0], [49.5, 0], [50, 0.5], [50, 50]], [[50, 0.5], [50, 30]], 0],
    ['a loop that closes with a small gap, a branch along it', [[0, 0], [50, 0], [50, 50], [0, 50], [0, 0.31], [-0.12, -0.28]], [[0, 0], [0, 30]], 0],
  ];
  for (const [what, main, branch, want] of cases) {
    for (const pts of [main, [...main].reverse()]) {
      const a = mk('r1', pts);
      const f = routeFittings(page(a, mk('r2', branch)), a);
      assert.equal(f.teesStraight + f.teesBranch, want, `${what}, main from ${pts[0]}`);
    }
  }
});

test('a loop that starts at two points very close together: a branch along it makes no tee, one that leaves does', () => {
  const loops = [
    [[0, 0], [0.2, 0], [50, 0], [50, 50], [0, 50], [0, 0]],
    [[0, 0], [50, 0], [50, 50], [0, 50], [0, 0.2], [0, 0]],
  ];
  const tees = (main, branch) => { const a = mk('r1', main); const f = routeFittings(page(a, mk('r2', branch)), a); return f.teesStraight + f.teesBranch; };
  for (const loop of loops) {
    for (const main of [loop, [...loop].reverse()]) {
      assert.equal(tees(main, [[0, 0], [30, 0]]), 0, 'along one leg');
      assert.equal(tees(main, [[0, 0], [0, 30]]), 0, 'along the other leg');
      assert.equal(tees(main, [[0, 0], [-30, 0]]), 1, 'leaving');
    }
  }
});

test('a branch ending within 3 pt along the main of a counted corner is that corner', () => {
  const a = mk('r1', [[0, 0], [100, 0], [100, 100]]);
  const near = mk('r2', [[97.5, 0], [97.5, -40]]);
  assert.deepEqual(fit(page(a, near), a), [0, 0, 0, 1], 'one tee (branch) and no elbow');
  const far = mk('r3', [[94, 0], [94, -40]]);
  assert.deepEqual(fit(page(a, far), a), [1, 0, 1, 0], 'past 3 pt it is a tee (straight) and the elbow stays');
  const straightJoint = mk('r4', [[0, 0], [100, 0], [200, 4]]); // a turn under 15 degrees is not a corner
  assert.deepEqual(fit(page(straightJoint, mk('r5', [[98, 0], [98, -40]])), straightJoint), [0, 0, 1, 0]);
});

test('a tee placed by hand on a branch end at a junction is not counted; the passing route keeps its own', () => {
  const a = mk('r1', [[0, 0], [100, 0]]);
  const b = mk('r2', [[50, 0], [50, 60]], { markers: [{ id: 'm', kind: 'tee', pointId: 'r2p0', t: 0 }] });
  assert.deepEqual(fit(page(a, b), b), [0, 0, 0, 0]);
  assert.deepEqual(fit(page(a, b), a), [0, 0, 1, 0]);
  assert.deepEqual(pageTotals(page(a, b)).teesStraight, 1);
  const free = mk('r3', [[200, 0], [200, 60]], { markers: [{ id: 'm', kind: 'tee', pointId: 'r3p0', t: 0 }] });
  assert.deepEqual(fit(page(a, free), free), [0, 0, 1, 0], 'away from a junction an end tee is an ordinary tee');
});

test('the nearest pass decides where a route crosses itself, a corner first on a tie', () => {
  // The route loops back and ends on its first segment; a later corner of its own is 0.8 pt away, but the first segment is nearer.
  const r = mk('r1', [[0, 0], [100, 0], [100, 60], [50, 60], [50, 0.8], [70, 0.8], [70, -30], [50, 0]]);
  const tees = junctionTees(page(r), r);
  assert.equal(tees.length, 1);
  assert.equal(tees[0].pointId, null, 'the nearer pass is the first segment, not the corner');
  assert.equal(tees[0].kind, 'straight');
  // Exactly equal: a route that passes through the same point on a straight stretch and on a corner.
  const cross = mk('r3', [[0, 0], [100, 0], [100, 50], [50, 0], [50, 40]]);
  const branch = mk('r4', [[50, 0], [50, -40]]);
  assert.equal(junctionTees(page(cross, branch), cross)[0].pointId, 'r3p3', 'at a tie the corner wins');
});

test('three or more ends at one place with nothing passing count one tee', () => {
  const a = mk('r1', [[0, 0], [50, 0]]);
  const b = mk('r2', [[50, 0], [100, 0]]);
  const c = mk('r3', [[50, 0], [50, 40]]);
  const p = page(a, b, c);
  assert.deepEqual(fit(p, a), [0, 0, 1, 0], 'the two in line are the pipe; the first of them in the list owns the tee');
  assert.deepEqual(fit(p, b), [0, 0, 0, 0]);
  assert.deepEqual(fit(p, c), [0, 0, 0, 0]);
  assert.deepEqual(fit(page(c, b, a), c), [0, 0, 0, 0]);
  assert.deepEqual(fit(page(c, b, a), b), [0, 0, 1, 0], 'owned by the first of the two in line');
  // At a corner: the two nearest to in line turn 90 degrees, so a branch.
  const d = mk('r4', [[0, 0], [50, 0]]);
  const e = mk('r5', [[50, 0], [50, 50]]);
  const f = mk('r6', [[50, 0], [90, 30]]);
  assert.deepEqual(fit(page(d, e, f), d), [0, 0, 0, 1]);
  assert.equal(pageTotals(page(d, e, f)).teesBranch + pageTotals(page(d, e, f)).teesStraight, 1);
  // Two ends meeting count nothing; a pipe passing through makes the ends branches of that pipe only.
  assert.equal(pageTotals(page(a, b)).teesStraight, 0);
  const through = mk('r7', [[0, 10], [100, 10]]);
  const x = mk('r8', [[50, 10], [50, 60]]);
  const y = mk('r9', [[50, 10], [50, -40]]);
  const z = mk('r10', [[50, 10], [10, 60]]);
  const t = pageTotals(page(through, x, y, z));
  assert.deepEqual([t.teesStraight, t.teesBranch], [1, 0]);
  // A hand tee on an end of the group is not counted twice.
  const hand = mk('r11', [[0, 0], [50, 0]], { markers: [{ id: 'm', kind: 'tee', pointId: 'r11p1', t: 0 }] });
  assert.deepEqual(fit(page(hand, b, c), hand), [0, 0, 1, 0]);
  const handOnOther = mk('r12', [[50, 0], [100, 0]], { markers: [{ id: 'm', kind: 'tee', pointId: 'r12p0', t: 0 }] });
  assert.equal(pageTotals(page(a, handOnOther, c)).teesStraight, 1);
});

test('a correction at a corner wins over the automatic tee; none means no elbow and no tee', () => {
  const branch = mk('r2', [[80, 40], [50, 0]]);
  const a90 = mk('r1', [[0, 0], [50, 0], [50, 50]], { bends: { r1p1: '90' } });
  assert.deepEqual(fit(page(a90, branch), a90), [1, 0, 0, 0]);
  const a45 = mk('r1', [[0, 0], [50, 0], [50, 50]], { bends: { r1p1: '45' } });
  assert.deepEqual(fit(page(a45, branch), a45), [0, 1, 0, 0]);
  const aNone = mk('r1', [[0, 0], [50, 0], [50, 50]], { bends: { r1p1: 'none' } });
  assert.deepEqual(fit(page(aNone, branch), aNone), [0, 0, 0, 0]);
  // Removing the correction brings the tee back.
  const back = setElbow(aNone, 'r1p1', 'auto');
  assert.deepEqual(fit(page(back, branch), back), [0, 0, 0, 1]);
  // A hand-placed tee still counts beside a correction.
  const hand = addMarker(a90, 'tee', { pointId: 'r1p1', t: 0 }, 'm1');
  assert.deepEqual(fit(page(hand, branch), hand), [1, 0, 0, 1]);
});

test('a tee placed by hand follows the shape: branch on a corner, straight elsewhere; valves change nothing', () => {
  const a = mk('r1', [[0, 0], [50, 0], [50, 50]]);
  const onCorner = addMarker(a, 'tee', { pointId: 'r1p1', t: 0 }, 'm1');
  assert.deepEqual(fit(page(onCorner), onCorner), [0, 0, 0, 1], 'replaces the elbow');
  const lastCorner = addMarker(a, 'tee', { pointId: 'r1p0', t: 1 }, 'm1'); // t = 1 on the segment before the corner
  assert.deepEqual(fit(page(lastCorner), lastCorner), [0, 0, 0, 1]);
  const along = addMarker(a, 'tee', { pointId: 'r1p0', t: 0.5 }, 'm1');
  assert.deepEqual(fit(page(along), along), [1, 0, 1, 0]);
  const atEnd = addMarker(a, 'tee', { pointId: 'r1p0', t: 0 }, 'm1');
  assert.deepEqual(fit(page(atEnd), atEnd), [1, 0, 1, 0], 'a route end is not a corner');
  const valve = addMarker(a, 'valve', { pointId: 'r1p0', t: 0.5 }, 'm1');
  assert.deepEqual(fit(page(valve), valve), [1, 0, 0, 0], 'valves are not counted');
  const slight = mk('r1', [[0, 0], [50, 0], [100, 5]]);
  const slightTee = addMarker(slight, 'tee', { pointId: 'r1p1', t: 0 }, 'm1');
  assert.deepEqual(fit(page(slightTee), slightTee), [0, 0, 1, 0], 'a turn under 15 degrees is straight');
  assert.equal(teeKindAt(a, { pointId: 'r1p1', t: 0 }), 'branch');
  assert.equal(teeKindAt(a, { pointId: 'r1p0', t: 0.4 }), 'straight');
  const none = mk('r1', [[0, 0], [50, 0], [50, 50]], { bends: { r1p1: 'none' } });
  assert.equal(teeKindAt(none, { pointId: 'r1p1', t: 0 }), 'straight', 'a corner set to not an elbow is straight');
});

test('a tee placed by hand at an automatic junction counts once, within the same 1 pt', () => {
  const branch = mk('r2', [[50, 0], [50, 60]]);
  const a = mk('r1', [[0, 0], [100, 0]]);
  const exact = addMarker(a, 'tee', { pointId: 'r1p0', t: 0.5 }, 'm1');
  assert.deepEqual(fit(page(exact, branch), exact), [0, 0, 1, 0]);
  const near = addMarker(a, 'tee', { pointId: 'r1p0', t: 0.505 }, 'm1'); // 0.5 pt along
  assert.deepEqual(fit(page(near, branch), near), [0, 0, 1, 0]);
  const away = addMarker(a, 'tee', { pointId: 'r1p0', t: 0.52 }, 'm1'); // 2 pt along
  assert.deepEqual(fit(page(away, branch), away), [0, 0, 2, 0]);
  assert.equal(junctionTees(page(exact, branch), exact).length, 0, 'only the placed one is left');
  const corner = mk('r1', [[0, 0], [50, 0], [50, 50]]);
  const cornerBranch = mk('r2', [[80, 40], [50, 0]]);
  const handCorner = addMarker(corner, 'tee', { pointId: 'r1p1', t: 0 }, 'm1');
  assert.deepEqual(fit(page(handCorner, cornerBranch), handCorner), [0, 0, 0, 1]);
});

test('routes with other scales still make a tee, and lengths follow each route own scale', () => {
  const a = mk('r1', [[0, 0], [100, 0]], { scaleId: 's2' });
  const b = mk('r2', [[50, 0], [50, 60]]);
  const p = { scales: [{ id: 's1', n: 100 }, { id: 's2', n: 50 }], routes: [a, b] };
  assert.equal(routeSummary(p, a).teesStraight, 1);
  assert.equal(routeSummary(p, a).n, 50);
  assert.equal(routeSummary(p, b).n, 100);
  assert.ok(Math.abs(routeSummary(p, a).metres - 100 * 25.4 / 72 * 50 / 1000) < 1e-9);
});

test('summaries, totals and project totals use the same counts', () => {
  const a = mk('r1', [[0, 0], [50, 0], [50, 50], [100, 50]]);
  const b = mk('r2', [[50, 0], [50, -40]]);
  const c = mk('r3', [[75, 50], [75, 90]]);
  const p = page(a, b, c);
  const s = routeSummary(p, a);
  assert.deepEqual([s.count90, s.count45, s.teesStraight, s.teesBranch], [1, 0, 1, 1]);
  assert.equal(s.tees, undefined);
  assert.equal(s.valves, undefined);
  const t = pageTotals(p);
  assert.deepEqual([t.count90, t.count45, t.teesStraight, t.teesBranch], [1, 0, 1, 1]);
  const all = projectTotals({ documents: [{ pages: { 0: p, 1: p } }] });
  assert.deepEqual([all.count90, all.teesStraight, all.teesBranch], [2, 2, 2]);
});

test('elbowState says what a corner counts as with the page taken into account', () => {
  const a = mk('r1', [[0, 0], [50, 0], [50, 50]]);
  const b = mk('r2', [[80, 40], [50, 0]]);
  const state = elbowState(a, 'r1p1', page(a, b));
  assert.equal(state.kind, 'none');
  assert.equal(state.tee, 'branch');
  assert.equal(state.choice, 'auto');
  assert.equal(elbowState(a, 'r1p1').kind, '90');
  assert.equal(elbowState(a, 'r1p1').tee, null);
});

test('junction words: one sentence for one change, a count for several', () => {
  const a = mk('r1', [[0, 0], [100, 0]]);
  const far = mk('r2', [[50, 40], [50, 90]]);
  const on = mk('r2', [[50, 0], [50, 90]]);
  assert.equal(junctionChange(page(a, far), page(a, on), 'r2'), 'Tee (straight) added to Route 1 where Route 2 starts.');
  assert.equal(junctionChange(page(a, on), page(a, far), 'r2'), 'Tee (straight) removed from Route 1: Route 2 no longer starts on it.');
  assert.equal(junctionChange(page(a, on), page(a, on), 'r2'), null);
  assert.equal(junctionChange(page(a, far), page(a, mk('r2', [[50, 90], [50, 0]])), 'r2'), 'Tee (straight) added to Route 1 where Route 2 ends.');
  const corner = mk('r1', [[0, 0], [50, 0], [50, 50]]);
  assert.equal(junctionChange(page(corner), page(corner, mk('r2', [[80, 40], [50, 0]])), 'r2'), 'Tee (branch) added to Route 1 where Route 2 ends.');
  const two = [mk('r2', [[30, 0], [30, 9]]), mk('r3', [[70, 0], [70, 9]])];
  assert.equal(junctionChange(page(a), page(a, ...two), 'r1'), '2 tees added at junctions with Route 1.');
  assert.equal(junctionChange(page(a, ...two), page(a), 'r1'), '2 tees removed at junctions with Route 1.');
  const [t] = junctionTees(page(a, on), a);
  assert.equal(autoTeeNote(t), 'Counted automatically because Route 2 starts here.');
  const both = junctionTees(page(a, on, mk('r3', [[50, 0], [50, -9]])), a)[0];
  assert.equal(autoTeeNote(both), 'Counted automatically because Route 2 and Route 3 start or end here.');
});

// ---------------------------------------------------------------- properties

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function randomPage(rand, count) {
  const routes = [];
  for (let i = 0; i < count; i++) {
    const pts = [[Math.round(rand() * 300), Math.round(rand() * 300)]];
    const len = 2 + Math.floor(rand() * 4);
    for (let k = 1; k < len; k++) {
      const [x, y] = pts.at(-1);
      pts.push(rand() < 0.5 ? [x + Math.round((rand() - 0.5) * 200), y] : [x, y + Math.round((rand() - 0.5) * 200)]);
    }
    routes.push(mk(`r${i + 1}`, pts.filter((p, k) => k === 0 || p[0] !== pts[k - 1][0] || p[1] !== pts[k - 1][1])));
  }
  // Start some routes on others, on a corner or along a segment.
  for (const r of routes.slice(1)) {
    if (rand() < 0.6) {
      const host = routes[Math.floor(rand() * routes.length)];
      if (host === r || host.points.length < 2) continue;
      const i = Math.floor(rand() * (host.points.length - 1));
      const t = rand() < 0.4 ? 0 : rand();
      const a = host.points[i];
      const b = host.points[i + 1];
      r.points[0] = { ...r.points[0], x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
  }
  return page(...routes.filter((r) => r.points.length >= 2));
}

test('property: page totals are the sum of the routes, and a branch never has a tee at its own end', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const p = randomPage(rng(seed), 8);
    const sum = [0, 0, 0, 0];
    for (const r of p.routes) fit(p, r).forEach((v, i) => { sum[i] += v; });
    const t = pageTotals(p);
    assert.deepEqual([t.count90, t.count45, t.teesStraight, t.teesBranch], sum, `seed ${seed}`);
    for (const r of p.routes) {
      for (const tee of junctionTees(p, r)) {
        assert.ok(tee.branches.length >= 1);
        for (const b of tee.branches) assert.notEqual(b.routeId, r.id);
      }
    }
  }
});

test('property: moving a branch end away removes its tee and moving it back restores the counts', () => {
  for (let seed = 100; seed < 140; seed++) {
    const p = randomPage(rng(seed), 6);
    const before = pageTotals(p);
    for (const r of p.routes) {
      const was = junctionKeys(p);
      const mine = [...was.values()].filter((j) => j.branch.routeId === r.id);
      if (!mine.length) continue;
      const first = r.points[0];
      const moved = movePoint(r, first.id, { x: first.x + 500, y: first.y + 500 });
      const away = { ...p, routes: p.routes.map((x) => (x.id === r.id ? moved : x)) };
      assert.ok(junctionKeys(away).size <= was.size, `seed ${seed}`);
      const back = { ...away, routes: away.routes.map((x) => (x.id === r.id ? r : x)) };
      assert.deepEqual(pageTotals(back), before, `seed ${seed}`);
    }
  }
});

test('property: undo restores the counts, through the store', () => {
  for (let seed = 200; seed < 215; seed++) {
    const p = randomPage(rng(seed), 6);
    const store = createStore();
    const doc = createDoc({ name: 'x.pdf', byteLength: 1, fingerprint: 'f', pageSizes: [{ width: 400, height: 400 }] });
    store.addDocument(doc);
    store.commit(doc.id, 'Fill', (d) => { d.pages[0] = { ...d.pages[0], scales: p.scales, routes: p.routes }; });
    store.setActive(doc.id, 0);
    const start = pageTotals(store.activePage());
    const target = store.activePage().routes[0];
    store.commit(doc.id, 'Move', (d) => {
      const route = d.pages[0].routes.find((r) => r.id === target.id);
      route.points[0].x += 3.3;
      route.points[0].y -= 2.2;
    });
    store.commit(doc.id, 'Delete', (d) => { d.pages[0].routes.pop(); });
    store.undo();
    store.undo();
    assert.deepEqual(pageTotals(store.activePage()), start, `seed ${seed}`);
    store.redo();
    store.redo();
    store.undo();
    store.undo();
    assert.deepEqual(pageTotals(store.activePage()), start, `seed ${seed} again`);
  }
});

test('split then merge: away from a junction the counts come back; at a junction the tee goes and then returns', () => {
  const a = mk('r1', [[0, 0], [100, 0], [100, 80]]);
  const b = mk('r2', [[60, 0], [60, -40]]);
  const p = page(a, b);
  const total = (routes) => pageTotals(page(...routes));
  const original = total([a, b]);
  assert.deepEqual([original.count90, original.teesStraight], [1, 1]);
  // Away from the junction (cut on the second segment).
  const away = splitRoute(a, { pointId: 'r1p1', t: 0.5 });
  const joined = mergeRoutes(away.first, away.second, { aEnd: 'end', bEnd: 'start', join: 'touch' });
  const split = total([away.first, away.second, b]);
  assert.equal(split.teesStraight, 1, 'the junction is on the first part');
  assert.equal(split.count90, 1, 'the corner stays in the first part');
  assert.deepEqual(total([joined.route, b]), original);
  // Exactly at the junction: the cut makes three ends at one place, which count one tee (the two in line are the pipe).
  const at = splitRoute(a, { pointId: 'r1p0', t: 0.6 });
  const cut = total([at.first, at.second, b]);
  assert.equal(cut.teesStraight, 1, 'three ends at one place with nothing passing count one tee');
  const again = mergeRoutes(at.first, at.second, { aEnd: 'end', bEnd: 'start', join: 'touch' });
  assert.deepEqual(total([again.route, b]), original);
  assert.deepEqual(p.routes.length, 2);
});

test('with 200 routes on a page a summary of every route stays quick', () => {
  const rand = rng(7);
  const p = randomPage(rand, 200);
  const t0 = performance.now();
  pageTotals(p);
  const one = performance.now() - t0;
  assert.ok(one < 250, `pageTotals took ${one.toFixed(1)} ms`);
  const t1 = performance.now();
  for (const r of p.routes) routeFittings(p, r);
  assert.ok(performance.now() - t1 < 250);
});

test('an end that stops just short of another route is a near miss, with the sentence to say so', () => {
  const main = mk('r1', [[0, 0], [100, 0]]);
  const short = mk('r5', [[50, 4], [50, 60]]);
  const miss = nearMiss(page(main, short), short, ['start', 'end'], 10);
  assert.deepEqual([miss.end, miss.other.id, miss.x, miss.y], ['start', 'r1', 50, 0]);
  assert.equal(nearMissNote(short, miss.other), 'Route 5 stops just short of Route 1, so no tee is counted.');
  assert.equal(nearMiss(page(main, short), short, ['start'], 3), null, 'further than the radius');
  assert.equal(nearMiss(page(main, mk('r6', [[50, 0.5], [50, 60]])), mk('r6', [[50, 0.5], [50, 60]]), ['start'], 10), null, 'within 1 pt it touches');
  assert.equal(nearMiss(page(main, mk('r7', [[104, 0], [150, 0]])), mk('r7', [[104, 0], [150, 0]]), ['start'], 10), null, 'beside the end of a route there is nothing to make a tee of');
  assert.equal(nearMiss(page(main, short), short, ['end'], 10), null, 'the far end is not near anything');
});

test('deleting a branch says how many tees the others lose; deleting a route that took none says nothing', () => {
  const main = mk('r1', [[0, 0], [100, 0], [100, 100]]);
  const b1 = mk('r2', [[40, 0], [40, 50]]);
  const b2 = mk('r3', [[100, 0], [150, 0]]);
  const all = page(main, b1, b2);
  const without = (id) => page(...all.routes.filter((r) => r.id !== id));
  assert.equal(deletionTeeNote(all, without('r2')), '1 tee on Route 1 is no longer counted.');
  const far = mk('r4', [[300, 300], [350, 300]]);
  assert.equal(deletionTeeNote(page(main, b1, far), page(main, b1)), null);
  const two = page(main, b1, mk('r5', [[70, 0], [70, -30]]));
  assert.equal(deletionTeeNote(two, page(main)), '2 tees on Route 1 are no longer counted.');
  const other = mk('r6', [[0, 200], [100, 200], [100, 300]]);
  assert.equal(deletionTeeNote(page(main, b1, other, mk('r7', [[50, 200], [50, 250]])), page(other, mk('r7', [[50, 200], [50, 250]]))), null, 'the deleted route held the tees itself');
  const both = page(main, b1, other, mk('r8', [[50, 200], [50, 250]]));
  assert.equal(deletionTeeNote(both, page(main, other, mk('r8', [[50, 200], [50, 250]]))), '1 tee on Route 1 is no longer counted.');
});

test('a click on a branch end at a junction goes to the tee the passing route already has', () => {
  const a = mk('r1', [[0, 0], [100, 0]]);
  const b = mk('r2', [[50, 0], [50, 60]]);
  const hit = junctionTeeAtEnd(page(a, b), b, { x: 50, y: 0 });
  assert.equal(hit.route.id, 'r1');
  assert.equal(hit.tee.auto, true);
  assert.equal(junctionTeeAtEnd(page(a, b), b, { x: 50, y: 60 }), null, 'the far end is free');
  assert.equal(junctionTeeAtEnd(page(a, b), b, { x: 50, y: 30 }), null, 'not an end');
  // In a three-way meeting every end goes to the owner's tee.
  const m1 = mk('r3', [[0, 0], [50, 0]]);
  const m2 = mk('r4', [[50, 0], [100, 0]]);
  const leg = mk('r5', [[50, 0], [50, 40]]);
  assert.equal(junctionTeeAtEnd(page(m1, m2, leg), leg, { x: 50, y: 0 }).route.id, 'r3');
  assert.equal(junctionTeeAtEnd(page(m1, m2, leg), m2, { x: 50, y: 0 }).route.id, 'r3');
});

test('a junction between routes with different own scales still counts one tee, and each length uses its own scale', () => {
  const a = mk('r1', [[0, 0], [100, 0]]);
  const b = mk('r2', [[50, 0], [50, 60]], { scaleId: 's2' });
  const p = { scales: [{ id: 's1', n: 100 }, { id: 's2', n: 75 }], activeScaleId: 's1', routes: [a, b] };
  assert.deepEqual(fit(p, a), [0, 0, 1, 0]);
  assert.deepEqual(fit(p, b), [0, 0, 0, 0]);
  assert.equal(pageTotals(p).teesStraight, 1);
  assert.ok(routeSummary(p, b).metres < routeSummary({ ...p, scales: [{ id: 's1', n: 100 }, { id: 's2', n: 100 }] }, b).metres);
});

test('a route that joins one at another scale is told so, with the button that gives it that scale', () => {
  const a = mk('r1', [[0, 0], [100, 0]], { scaleId: 's2' });
  const before = { scales: [{ id: 's1', n: 200 }, { id: 's2', n: 75 }], activeScaleId: 's1', routes: [a] };
  const after = { ...before, routes: [a, mk('r2', [[50, 0], [50, 60]])] };
  const clash = junctionScaleClash(before, after, 'r2');
  assert.equal(clash.text, 'Route 2 uses 1:200 but joins Route 1 at 1:75.');
  assert.equal(clash.label, 'Use 1:75 for Route 2');
  assert.equal(clash.otherId, 'r1');
  assert.equal(junctionScaleClash(before, after, 'r1').otherId, 'r2', 'seen from the passing route too');
  const same = { ...after, scales: [{ id: 's1', n: 200 }, { id: 's2', n: 200 }] };
  assert.equal(junctionScaleClash(before, same, 'r2'), null, 'the same ratio is no clash');
  assert.equal(junctionScaleClash(after, after, 'r2'), null, 'nothing new, nothing said');
});

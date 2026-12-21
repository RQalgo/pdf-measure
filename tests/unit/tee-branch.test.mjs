import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeFittings, junctionTees } from '../../js/core/junctions.js';
import { addMarker } from '../../js/core/fittings.js';
import { mergeRoutes, reverseRoute, splitRoute } from '../../js/core/route-edit.js';
import { branchFor, branchToward, reverseBranch, teeFrame } from '../../js/core/tee-branch.js';
import { breakdownLines, breakdownText, routeBreakdown } from '../../js/core/breakdown.js';
import { elbows } from '../../js/core/bends.js';
import { mmToPt } from '../../js/core/scale.js';

const M = mmToPt(10); // one real metre at 1:100
const mk = (id, pts, extra = {}) => ({
  id, name: `Route ${id.slice(1)}`, color: '#000', scaleId: 's1', bends: {}, markers: [],
  points: pts.map(([x, y], i) => ({ id: `${id}p${i}`, x: x * M, y: y * M })), ...extra,
});
const page = (...routes) => ({ scales: [{ id: 's1', n: 100 }], routes });
const tee = (id, pointId, t, branch) => ({ id, kind: 'tee', pointId, t, ...(branch ? { branch } : {}) });
const teeOf = (p, r) => routeFittings(p, r).tees[0];

test('branchFor keeps a value only when it fits the shape of the tee; reverseBranch swaps the pairs', () => {
  assert.equal(branchFor('straight', 'left'), 'left');
  assert.equal(branchFor('straight', 'ahead'), undefined);
  assert.equal(branchFor('branch', 'behind'), 'behind');
  assert.equal(branchFor('branch', 'right'), undefined);
  assert.equal(branchFor('straight', undefined), undefined);
  assert.deepEqual(['left', 'right', 'ahead', 'behind'].map(reverseBranch), ['right', 'left', 'behind', 'ahead']);
});

test('reverseRoute swaps the branch of a tee and leaves a tee without one alone', () => {
  const r = mk('r1', [[0, 0], [3, 0], [3, 2]], { markers: [tee('a', 'r1p0', 0.5, 'left'), tee('b', 'r1p1', 0, 'ahead'), tee('c', 'r1p0', 0.2)] });
  const back = reverseRoute(r);
  const by = (id) => back.markers.find((m) => m.id === id);
  assert.equal(by('a').branch, 'right');
  assert.equal(by('b').branch, 'behind');
  assert.equal(Object.hasOwn(by('c'), 'branch'), false);
  assert.deepEqual(reverseRoute(back).markers.map((m) => m.branch), r.markers.map((m) => m.branch), 'twice is the original');
});

test('a reversed route keeps the physical direction of its tees', () => {
  // East 3 m then south 2 m, tee on the straight run with the branch to the right (south).
  const r = mk('r1', [[0, 0], [3, 0], [3, 2]], { markers: [tee('a', 'r1p0', 0.5, 'right')] });
  const back = reverseRoute(r);
  const f = routeFittings(page(back), back);
  const t = f.tees.find((x) => x.markerId === 'a');
  assert.equal(t.branch, 'left');
  const was = teeFrame(r, routeFittings(page(r), r).tees[0], elbows(r).byPoint, 'right');
  const now = teeFrame(back, t, elbows(back).byPoint, t.branch);
  assert.ok(Math.abs(was.third - 90) < 1e-9 && Math.abs(now.third - 90) < 1e-9, 'both point south on the page');
});

test('a reversed corner tee keeps its third opening: ahead becomes behind', () => {
  const r = mk('r1', [[0, 0], [3, 0], [3, 2]], { markers: [tee('a', 'r1p1', 0, 'ahead')] });
  const f = routeFittings(page(r), r);
  assert.equal(f.tees[0].kind, 'branch');
  const third = teeFrame(r, f.tees[0], f.byPoint, 'ahead').third;
  assert.equal(third, 0, 'ahead continues the incoming leg: east');
  const back = reverseRoute(r);
  const fb = routeFittings(page(back), back);
  assert.equal(fb.tees[0].branch, 'behind');
  assert.equal(teeFrame(back, fb.tees[0], fb.byPoint, 'behind').third, 0, 'still east');
});

test('split keeps each tee with its direction; merge (which reverses) keeps the physical direction', () => {
  const r = mk('r1', [[0, 0], [2, 0], [4, 0]], { markers: [tee('a', 'r1p0', 0.5, 'left'), tee('b', 'r1p1', 0.5, 'right')] });
  const { first, second } = splitRoute(r, 'r1p1');
  assert.equal(first.markers[0].branch, 'left');
  assert.equal(second.markers[0].branch, 'right');
  const physical = (route, id) => {
    const f = routeFittings(page(route), route);
    const t = f.tees.find((x) => x.markerId === id);
    return Math.round(teeFrame(route, t, f.byPoint, t.branch).third);
  };
  assert.equal(physical(first, 'a'), -90, 'left of east travel is north');
  // Join two routes by their starts: the first is walked backwards.
  const a = mk('r2', [[0, 0], [2, 0]], { markers: [tee('x', 'r2p0', 0.5, 'left')] });
  const b = mk('r3', [[0, 0], [0, -3]], { markers: [tee('y', 'r3p0', 0.5, 'right')] });
  const { route: joined } = mergeRoutes(a, b, { aEnd: 'start', bEnd: 'start' });
  assert.equal(joined.markers.find((m) => m.id === 'x').branch, 'right', 'west travel: north is on the right');
  assert.equal(physical(joined, 'x'), -90, 'still north');
  assert.equal(physical(joined, 'y'), 0, 'still east');
});

test('a branch that does not fit the tee is kept in the data but means no direction', () => {
  const r = mk('r1', [[0, 0], [3, 0], [3, 2]], { markers: [tee('a', 'r1p0', 0.5, 'ahead'), tee('b', 'r1p1', 0, 'left')] });
  const f = routeFittings(page(r), r);
  assert.equal(f.tees.length, 2);
  assert.ok(f.tees.every((t) => t.branch === undefined));
  assert.deepEqual(r.markers.map((m) => m.branch), ['ahead', 'left'], 'the data is never cleared');
  assert.equal(teeFrame(r, f.tees[0], f.byPoint, 'ahead'), null);
  assert.match(breakdownText(routeBreakdown(page(r), r)), /tee \(straight\) >.*tee \(branch\) right >/);
  assert.doesNotMatch(breakdownText(routeBreakdown(page(r), r)), /inlet|branch left|branch right/);
});

test('a hand-placed tee carries its stored branch into the breakdown', () => {
  const r = mk('r1', [[0, 0], [3, 0], [3, 2]], { markers: [tee('a', 'r1p0', 0.5, 'left'), tee('b', 'r1p1', 0, 'behind')] });
  const b = routeBreakdown(page(r), r);
  assert.equal(breakdownText(b), '5.00 m total = 1.50 m > tee (straight), branch left > 1.50 m > tee (branch) right, inlet at branch > 2.00 m');
  assert.equal(breakdownLines(b).split('\n')[2], '2. tee (straight), branch left');
});

test('addMarker stores the branch, and leaves the field out when there is none', () => {
  const r = mk('r1', [[0, 0], [3, 0]]);
  const a = addMarker(r, 'tee', { pointId: 'r1p0', t: 0.5 }, 'x', 'right');
  assert.equal(a.markers[0].branch, 'right');
  assert.equal(Object.hasOwn(addMarker(r, 'tee', { pointId: 'r1p0', t: 0.5 }).markers[0], 'branch'), false);
});

test('branchToward: the side of the pipe on a straight tee, the nearer third opening on a corner', () => {
  const s = mk('r1', [[0, 0], [4, 0]]);
  const ts = { kind: 'straight', index: 0, pointId: null };
  assert.equal(branchToward(s, ts, new Map(), 90), 'right');
  assert.equal(branchToward(s, ts, new Map(), -45), 'left');
  assert.equal(branchToward(s, ts, new Map(), 0), undefined);
  const c = mk('r2', [[0, 0], [3, 0], [3, 2]]);
  const tc = { kind: 'branch', index: 1, pointId: 'r2p1' };
  const by = elbows(c).byPoint;
  assert.equal(branchToward(c, tc, by, 10), 'ahead', 'east, the way it arrived');
  assert.equal(branchToward(c, tc, by, -90), 'behind', 'north, the outgoing leg backwards');
});

// Automatic tees -----------------------------------------------------------

test('automatic tee on a straight stretch: left and right of the travel', () => {
  const main = mk('r1', [[0, 0], [4, 0]]);
  const south = mk('r2', [[2, 0], [2, 3]]);
  const north = mk('r3', [[2, 0], [2, -3]]);
  assert.equal(teeOf(page(main, south), main).branch, 'right');
  assert.equal(teeOf(page(main, north), main).branch, 'left');
  assert.equal(teeOf(page(main, north), main).auto, true);
  const route = routeBreakdown(page(main, north), main);
  assert.match(breakdownText(route), /tee \(straight\), branch left/);
  // Walked the other way the sides swap.
  const back = reverseRoute(main);
  assert.equal(teeOf(page(back, north), back).branch, 'right');
});

test('automatic tee on a corner: ahead when the branch leaves the way the pipe arrived, behind when it leaves back along the outgoing leg', () => {
  const main = mk('r1', [[0, 0], [3, 0], [3, 2]]);
  const ahead = mk('r2', [[3, 0], [5, 0]]); // east on, the incoming direction
  const behind = mk('r3', [[3, 0], [3, -2]]); // north, the outgoing leg (south) backwards
  const a = teeOf(page(main, ahead), main);
  assert.equal(a.kind, 'branch');
  assert.equal(a.branch, 'ahead');
  assert.equal(teeOf(page(main, behind), main).branch, 'behind');
  assert.match(breakdownText(routeBreakdown(page(main, behind), main)), /tee \(branch\) right, inlet at branch/);
  // Nearer wins when the branch leaves at an angle.
  const slant = mk('r4', [[3, 0], [5, -1]]);
  assert.equal(teeOf(page(main, slant), main).branch, 'ahead');
});

test('branches that disagree give no direction; so does a three-way meeting', () => {
  const main = mk('r1', [[0, 0], [4, 0]]);
  const south = mk('r2', [[2, 0], [2, 3]]);
  const north = mk('r3', [[2, 0], [2, -3]]);
  const t = teeOf(page(main, south, north), main);
  assert.equal(t.branches.length, 2);
  assert.equal(t.branch, undefined);
  assert.equal(Object.hasOwn(t, 'branch'), false);
  const a = mk('r1', [[0, 0], [2, 0]]);
  const b = mk('r2', [[4, 0], [2, 0]]);
  const c = mk('r3', [[2, 3], [2, 0]]);
  const p = page(a, b, c);
  const all = [a, b, c].flatMap((r) => junctionTees(p, r));
  assert.equal(all.length, 1);
  assert.equal(all[0].branch, undefined);
});

test('a hand-placed tee that takes over an automatic junction keeps its own branch', () => {
  const main = mk('r1', [[0, 0], [4, 0]], { markers: [tee('a', 'r1p0', 0.5, 'left')] });
  const south = mk('r2', [[2, 0], [2, 3]]);
  const t = routeFittings(page(main, south), main).tees;
  assert.equal(t.length, 1);
  assert.equal(t[0].auto, false);
  assert.equal(t[0].branch, 'left');
});

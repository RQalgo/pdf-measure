import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemSpans, routeSlice, fileBreakdown, pageBreakdown, routeBreakdown, runRows } from '../../js/core/breakdown.js';
import { pageTotals, projectTotals, routeLengthPt, routeSummary } from '../../js/core/totals.js';
import { mmToPt } from '../../js/core/scale.js';
import { shortFittingParts } from '../../js/core/route-text.js';
import { breakdownText } from './breakdown-text.mjs';

/** Page points for one real metre at 1:100. */
const M = mmToPt(10);
const mk = (id, coords, extra = {}) => ({
  id, name: `Route ${id.slice(1)}`, color: '#000', scaleId: 's1', bends: {}, markers: [],
  points: coords.map(([x, y], i) => ({ id: `${id}p${i}`, x: x * M, y: y * M })), ...extra,
});
const page = (...routes) => ({ width: 842, height: 595, activeScaleId: 's1', scales: [{ id: 's1', n: 100 }, { id: 's2', n: 50 }], routes, measures: [] });
const kinds = (b) => b.items.map((i) => (i.type === 'run' ? i.m.toFixed(2) : i.type === 'note' ? i.text : `${i.kind}${i.side ? ` ${i.side}` : ''}`));

test('the example: 3 m, elbow right, 2 m, elbow left, 1 m', () => {
  // East 3 m, south 2 m, east 1 m: right turn (east to south on screen), then left turn.
  const r = mk('r1', [[0, 0], [3, 0], [3, 2], [4, 2]]);
  const b = routeBreakdown(page(r), r);
  assert.deepEqual(kinds(b), ['3.00', '90 right', '2.00', '90 left', '1.00']);
  assert.equal(breakdownText(b), '6.00 m total = 3.00 m > 90° elbow right > 2.00 m > 90° elbow left > 1.00 m');
  assert.deepEqual(b.counts, { count90: 2, count45: 0, teesStraight: 0, teesBranch: 0 });
  assert.equal(b.scaleN, 100);
});

test('left and right follow the direction of travel on the drawing (y grows downwards)', () => {
  const east = mk('r1', [[0, 0], [2, 0], [2, 2]]);
  assert.equal(routeBreakdown(page(east), east).items[1].side, 'right', 'east then south on screen is right');
  const north = mk('r1', [[0, 0], [2, 0], [2, -2]]);
  assert.equal(routeBreakdown(page(north), north).items[1].side, 'left');
  const west = mk('r1', [[2, 2], [0, 2], [0, 0]]);
  assert.equal(routeBreakdown(page(west), west).items[1].side, 'right', 'west then north on screen is right');
  const reversed = mk('r1', [[2, 2], [2, 0], [0, 0]]);
  assert.equal(routeBreakdown(page(reversed), reversed).items[1].side, 'left');
});

test('a 45 degree elbow, and a turn under 15 degrees joins the runs', () => {
  const r = mk('r1', [[0, 0], [2, 0], [3, 1], [3, 3]]);
  assert.deepEqual(kinds(routeBreakdown(page(r), r)), ['2.00', '45 right', '1.41', '45 right', '2.00']);
  const slight = mk('r1', [[0, 0], [2, 0], [4, 0.2]]);
  const b = routeBreakdown(page(slight), slight);
  assert.deepEqual(b.items.map((i) => i.type), ['run']);
  near(b.items[0].pt, routeLengthPt(slight));
});

test('a corner corrected to "not an elbow" does not split the run, a correction to 90 makes a manual elbow', () => {
  const r = mk('r1', [[0, 0], [3, 0], [3, 2]], { bends: { r1p1: 'none' } });
  assert.deepEqual(kinds(routeBreakdown(page(r), r)), ['5.00']);
  const slight = mk('r1', [[0, 0], [2, 0], [4, 0.2]], { bends: { r1p1: '90' } });
  const b = routeBreakdown(page(slight), slight);
  assert.deepEqual(kinds(b).map((k) => k.replace(/\d\.\d\d/, 'run')), ['run', '90 right', 'run']);
  assert.equal(b.items[1].auto, false);
});

test('merged noise corners give one elbow', () => {
  // Three clicks within half a point of each other make one corner.
  const r = { id: 'r1', name: 'Route 1', scaleId: 's1', bends: {}, markers: [], points: [
    { id: 'a', x: 0, y: 0 }, { id: 'b', x: 100, y: 0 }, { id: 'c', x: 100.2, y: 0.1 }, { id: 'd', x: 100.3, y: 0.2 }, { id: 'e', x: 100.3, y: 100 },
  ] };
  const b = routeBreakdown(page(r), r);
  assert.equal(b.items.filter((i) => i.type === 'fitting').length, 1);
  assert.equal(b.items.find((i) => i.type === 'fitting').side, 'right');
  assert.deepEqual(b.counts.count90, 1);
  // A swept bend of small turns is one elbow too.
  const swept = { ...r, points: [[0, 0], [100, 0], [102, 0.7], [103, 2.7], [103.5, 100]].map(([x, y], i) => ({ id: `s${i}`, x, y })) };
  const sb = routeBreakdown(page(swept), swept);
  assert.equal(sb.items.filter((i) => i.type === 'fitting').length, sb.counts.count90 + sb.counts.count45);
});

test('a route with no corners is one run; a short or empty route does not crash', () => {
  const r = mk('r1', [[0, 0], [2, 0], [5, 0]]);
  const b = routeBreakdown(page(r), r);
  assert.deepEqual(b.items.map((i) => i.type), ['run']);
  near(b.items[0].m, 5, 1e-9);
  assert.equal(breakdownText(b), '5.00 m total = 5.00 m');
  const one = mk('r1', [[1, 1]]);
  assert.deepEqual(routeBreakdown(page(one), one).items, []);
  assert.equal(breakdownText(routeBreakdown(page(one), one)), '0.00 m total');
  const none = mk('r1', []);
  assert.deepEqual(routeBreakdown(page(none), none).items, []);
});

test('a closed loop and a duplicate point do not crash and keep the length', () => {
  const loop = mk('r1', [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]);
  const lb = routeBreakdown(page(loop), loop);
  assert.deepEqual(lb.counts, routeSummaryCounts(page(loop), loop));
  near(sumRuns(lb) / M, 8, 1e-9);
  const dup = mk('r1', [[0, 0], [2, 0], [2, 0], [2, 3]]);
  const db = routeBreakdown(page(dup), dup);
  assert.equal(db.items.filter((i) => i.type === 'fitting').length, 1);
  near(sumRuns(db) / M, 5, 1e-9);
  const same = mk('r1', [[1, 1], [1, 1]]);
  assert.deepEqual(routeBreakdown(page(same), same).items, []);
});

test('an automatic tee in the middle of a run splits it; the branch route gets a note', () => {
  const main = mk('r1', [[0, 0], [2, 0], [3.5, 0]]);
  const branch = mk('r2', [[2, 0], [2, 3]]);
  const p = page(main, branch);
  const mb = routeBreakdown(p, main);
  assert.equal(breakdownText(mb), '3.50 m total = 2.00 m > tee (straight), branch right > 1.50 m');
  assert.equal(mb.items[1].auto, true);
  const bb = routeBreakdown(p, branch);
  assert.equal(breakdownText(bb), '3.00 m total = starts on Route 1 > 3.00 m');
  assert.deepEqual(bb.counts, { count90: 0, count45: 0, teesStraight: 0, teesBranch: 0 });
  const ends = mk('r3', [[1, -2], [1, 0]]);
  const eb = routeBreakdown(page(main, ends), ends);
  assert.equal(breakdownText(eb), '2.00 m total = 2.00 m > ends on Route 1');
});

test('a branch that ends on a corner replaces the elbow with a tee (branch) with a side', () => {
  const main = mk('r1', [[0, 0], [3, 0], [3, 2]]);
  const branch = mk('r2', [[3, 0], [5, 0]]);
  const b = routeBreakdown(page(main, branch), main);
  assert.equal(breakdownText(b), '5.00 m total = 3.00 m > tee (branch) right, inlet at straight > 2.00 m');
  assert.deepEqual(b.counts, { count90: 0, count45: 0, teesStraight: 0, teesBranch: 1 });
});

test('hand-placed tees: on a segment, on a corner, and valves are skipped', () => {
  const r = mk('r1', [[0, 0], [4, 0], [4, 2]], {
    markers: [{ id: 'm1', kind: 'tee', pointId: 'r1p0', t: 0.25 }, { id: 'm2', kind: 'valve', pointId: 'r1p0', t: 0.5 }, { id: 'm3', kind: 'tee', pointId: 'r1p1', t: 0 }],
  });
  const b = routeBreakdown(page(r), r);
  assert.equal(breakdownText(b), '6.00 m total = 1.00 m > tee (straight) > 3.00 m > tee (branch) right > 2.00 m');
  assert.equal(b.items[1].auto, false);
  assert.deepEqual(b.counts, { count90: 0, count45: 0, teesStraight: 1, teesBranch: 1 });
});

test('a route with its own scale uses it; one without a scale gives paper millimetres', () => {
  const own = mk('r1', [[0, 0], [2, 0], [2, 2]], { scaleId: 's2' });
  const ob = routeBreakdown(page(own), own);
  assert.equal(ob.scaleN, 50);
  assert.equal(breakdownText(ob), '2.00 m total = 1.00 m > 90° elbow right > 1.00 m');
  const bare = mk('r1', [[0, 0], [2, 0], [2, 2]], { scaleId: null });
  const bb = routeBreakdown(page(bare), bare);
  assert.equal(bb.total, null);
  assert.equal(bb.scaleN, null);
  assert.equal(bb.items[0].m, null);
  assert.equal(breakdownText(bb), '40.0 mm on paper (no scale) = 20.0 mm > 90° elbow right > 20.0 mm');
  const gone = mk('r1', [[0, 0], [1, 0]], { scaleId: 'missing' });
  assert.equal(routeBreakdown(page(gone), gone).scaleN, null);
});

// ---- agreement with totals.js on a generated page

function sumRuns(b) { return b.items.filter((i) => i.type === 'run').reduce((s, i) => s + i.pt, 0); }
function near(a, b, eps = 1e-9) { assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`); }
function routeSummaryCounts(p, r) {
  const s = routeSummary(p, r);
  return { count90: s.count90, count45: s.count45, teesStraight: s.teesStraight, teesBranch: s.teesBranch };
}
const countItems = (b) => ({
  count90: b.items.filter((i) => i.kind === '90').length, count45: b.items.filter((i) => i.kind === '45').length,
  teesStraight: b.items.filter((i) => i.kind === 'tee-straight').length, teesBranch: b.items.filter((i) => i.kind === 'tee-branch').length,
});

function generatedPage(seed) {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const routes = [];
  for (let k = 1; k <= 8; k++) {
    let x = Math.round(rnd() * 8);
    let y = Math.round(rnd() * 8);
    const coords = [[x, y]];
    const steps = 2 + Math.floor(rnd() * 5);
    for (let i = 0; i < steps; i++) {
      const dir = Math.floor(rnd() * 8);
      const len = 1 + Math.floor(rnd() * 3);
      x += [1, 1, 0, -1, -1, -1, 0, 1][dir] * len;
      y += [0, 1, 1, 1, 0, -1, -1, -1][dir] * len;
      coords.push([x, y]);
      if (rnd() < 0.15) coords.push([x + 0.001, y]);
    }
    const r = mk(`r${k}`, coords, { scaleId: k === 3 ? 's2' : k === 6 ? null : 's1' });
    if (rnd() < 0.4 && r.points.length > 2) r.bends[r.points[1].id] = ['none', '90', '45'][Math.floor(rnd() * 3)];
    routes.push(r);
  }
  // Routes that start on the middle and the corners of others, and hand-placed tees.
  const t = routes[0];
  routes.push(mk('r9', [[t.points[1].x / M, t.points[1].y / M], [20, 20]]));
  routes.push(mk('r10', [[(t.points[0].x + t.points[1].x) / 2 / M, (t.points[0].y + t.points[1].y) / 2 / M], [30, 30]]));
  routes[1].markers.push({ id: 'm1', kind: 'tee', pointId: routes[1].points[0].id, t: 0.5 }, { id: 'm2', kind: 'valve', pointId: routes[1].points[0].id, t: 0.3 });
  routes[2].markers.push({ id: 'm3', kind: 'tee', pointId: routes[2].points[1].id, t: 0 });
  return page(...routes);
}

test('on generated pages every route agrees with totals.js: lengths within 0.5 mm, counts exact', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const p = generatedPage(seed);
    const pb = pageBreakdown(p);
    assert.equal(pb.routes.length, p.routes.length);
    p.routes.forEach((r, i) => {
      const b = pb.routes[i];
      const s = routeSummary(p, r);
      assert.equal(b.total, s.metres);
      assert.equal(b.scaleN, s.n);
      near(sumRuns(b), s.lengthPt, 1e-6);
      if (s.metres != null) near(b.items.filter((x) => x.type === 'run').reduce((a, x) => a + x.m, 0) * 1000, s.metres * 1000, 0.5);
      assert.deepEqual(b.counts, routeSummaryCounts(p, r), `seed ${seed} ${r.name}`);
      assert.deepEqual(countItems(b), b.counts, `seed ${seed} ${r.name} items match counts`);
    });
    const t = pageTotals(p);
    assert.deepEqual(pb.totals, t);
  }
});

test('the page and file totals equal totals.js, grouped by page, on a page with tees, corrections and an own-scale route', () => {
  const p1 = generatedPage(7);
  const p2 = generatedPage(11);
  const empty = page();
  const doc = { pages: { 2: p2, 0: p1, 1: empty } };
  const fb = fileBreakdown(doc);
  assert.deepEqual(fb.pages.map((x) => x.number), [1, 3]);
  assert.deepEqual(fb.pages.map((x) => x.routes.length), [p1.routes.length, p2.routes.length]);
  assert.deepEqual(fb.totals, { ...projectTotals({ documents: [doc] }), pages: 2 });
  const own = fb.pages[0].routes.find((b) => b.name === 'Route 3');
  assert.equal(own.scaleN, 50);
  const bare = fb.pages[0].routes.find((b) => b.name === 'Route 6');
  assert.equal(bare.total, null);
  assert.ok(fb.totals.unscaledRoutes >= 2);
  assert.ok(fb.totals.teesStraight + fb.totals.teesBranch > 0, 'the page has tees');
});

test('item spans tile the route and routeSlice cuts the polyline at them', () => {
  const r = mk('r1', [[0, 0], [3, 0], [3, 2], [4, 2]]);
  const b = routeBreakdown(page(r), r);
  const spans = itemSpans(b);
  const at = (m) => m * M;
  const close = (a, e) => assert.ok(Math.abs(a - e) < 1e-6, `${a} vs ${e}`);
  assert.equal(spans.length, b.items.length);
  [[0, 3], [3, 3], [3, 5], [5, 5], [5, 6]].forEach(([from, to], i) => { close(spans[i].from, at(from)); close(spans[i].to, at(to)); });
  const middle = routeSlice(r.points, spans[2].from, spans[2].to);
  assert.deepEqual(middle.map((p) => [Math.round(p.x / M), Math.round(p.y / M)]), [[3, 0], [3, 2]]);
  const cut = routeSlice(r.points, at(1), at(4));
  assert.deepEqual(cut.map((p) => [+(p.x / M).toFixed(3), +(p.y / M).toFixed(3)]), [[1, 0], [3, 0], [3, 1]]);
  assert.deepEqual(routeSlice(r.points, at(3), at(3)).length, 0, 'a fitting has no length of its own');
});

test('a note has no span', () => {
  const a = mk('r1', [[0, 0], [4, 0]]);
  const c = mk('r2', [[2, 0], [2, 3]]);
  const b = routeBreakdown(page(a, c), c);
  const spans = itemSpans(b);
  b.items.forEach((item, i) => assert.equal(spans[i] === null, item.type === 'note'));
});

const teeOf = (b) => b.items.find((i) => i.type === 'fitting' && i.kind.startsWith('tee'));

test('a tee (branch) at the start of a closed loop: the side is the turn from the last segment into the first', () => {
  const clockwise = [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]];
  const anticlockwise = [[0, 0], [0, 2], [2, 2], [2, 0], [0, 0]];
  const spur = mk('r2', [[0, 0], [-2, -2]]);
  for (const [coords, side] of [[clockwise, 'right'], [anticlockwise, 'left']]) {
    const loop = mk('r1', coords);
    const b = routeBreakdown(page(loop, spur), loop);
    const tee = teeOf(b);
    assert.equal(tee.kind, 'tee-branch');
    assert.equal(tee.side, side, `${side} for this loop`);
    assert.ok(b.items.filter((i) => i.type === 'fitting' && i.kind === '90').every((i) => i.side === side), 'the same way as its elbows');
  }
  // Drawn mirrored (x to -x), the sides swap.
  const mirrored = mk('r1', clockwise.map(([x, y]) => [-x, y]));
  const spurM = mk('r2', [[0, 0], [2, -2]]);
  assert.equal(teeOf(routeBreakdown(page(mirrored, spurM), mirrored)).side, 'left');
});

test('a three-way meeting gives no side, and moving the first point does not change that', () => {
  const meeting = (first) => {
    const a = mk('r1', [first, [0, 0], [2, 0]]);
    const b = mk('r2', [[2, 0], [2, 2]]);
    const c = mk('r3', [[2, 0], [4, -1]]);
    return [a, b, c];
  };
  for (const first of [[0, 3], [0, -3]]) {
    const routes = meeting(first);
    const all = routes.map((r) => routeBreakdown(page(...routes), r));
    const tees = all.map(teeOf).filter(Boolean);
    assert.equal(tees.length, 1, 'one tee for the meeting');
    assert.equal(tees[0].kind, 'tee-branch');
    assert.equal('side' in tees[0], false, 'a route that only ends there has no turn of its own');
  }
});

test('a route that starts on another keeps its note when a tee is placed by hand at the junction', () => {
  const main = mk('r1', [[0, 0], [4, 0]]);
  const branch = mk('r2', [[2, 0], [2, 3]]);
  const before = routeBreakdown(page(main, branch), branch);
  assert.equal(before.items[0].text, 'starts on Route 1');
  main.markers = [{ id: 'm1', kind: 'tee', pointId: main.points[0].id, t: 0.5 }];
  const placed = routeBreakdown(page(main, branch), branch);
  assert.equal(placed.items[0].text, 'starts on Route 1');
  assert.equal(routeBreakdown(page(main, branch), main).items.filter((i) => i.type === 'fitting' && i.kind.startsWith('tee')).every((i) => !i.auto), true, 'the hand tee is the one counted');
});

test('a route says whether its scale is its own', () => {
  const own = mk('r1', [[0, 0], [4, 0]], { scaleId: 's2' });
  assert.equal(routeBreakdown(page(own), own).ownScaleN, 50);
  const shared = mk('r2', [[0, 0], [4, 0]]);
  assert.equal(routeBreakdown(page(shared), shared).ownScaleN, null);
});

// ---- the table: one row per run with the fitting that ends it

const table = (b) => runRows(b).rows.map((r) => [r.number, r.run?.m.toFixed(2) ?? null, r.fitting?.kind ?? null, r.end]);

test('each run takes the fitting that ends it, and the last one says End', () => {
  const r = mk('r1', [[0, 0], [3, 0], [3, 2], [4, 2]]);
  const b = routeBreakdown(page(r), r);
  assert.deepEqual(table(b), [[1, '3.00', '90', null], [2, '2.00', '90', null], [3, '1.00', null, 'End']]);
  assert.equal(runRows(b).start, null);
  const [first] = runRows(b).rows;
  near(first.runSpan.to, 3 * M, 1e-6);
  assert.equal(first.fittingSpan.from, first.runSpan.to);
});

test('a fitting with no run before it has a row of its own: at the start of a route, or two at one place', () => {
  const r = mk('r1', [[0, 0], [4, 0]], { markers: [{ id: 'm1', kind: 'tee', pointId: 'r1p0', t: 0 }, { id: 'm2', kind: 'tee', pointId: 'r1p0', t: 0.5 }, { id: 'm3', kind: 'tee', pointId: 'r1p0', t: 0.5 }] });
  assert.deepEqual(table(routeBreakdown(page(r), r)), [
    [null, null, 'tee-straight', null], [1, '2.00', 'tee-straight', null], [null, null, 'tee-straight', null], [2, '2.00', null, 'End'],
  ]);
});

test('a fitting at the very end leaves no End row', () => {
  const r = mk('r1', [[0, 0], [4, 0]], { markers: [{ id: 'm1', kind: 'tee', pointId: 'r1p0', t: 1 }] });
  assert.deepEqual(table(routeBreakdown(page(r), r)), [[1, '4.00', 'tee-straight', null]]);
});

test('the start note stands apart and the end note takes the place of End', () => {
  const main = mk('r1', [[0, 0], [4, 0]]);
  const starts = mk('r2', [[1, 0], [1, 3]]);
  const ends = mk('r3', [[2, 3], [2, 0]]);
  const s = routeBreakdown(page(main, starts, ends), starts);
  assert.equal(runRows(s).start, 'starts on Route 1');
  assert.deepEqual(table(s), [[1, '3.00', null, 'End']]);
  const e = routeBreakdown(page(main, starts, ends), ends);
  assert.equal(runRows(e).start, null);
  assert.deepEqual(table(e), [[1, '3.00', null, 'ends on Route 1']]);
});

test('a route of no length has no rows', () => {
  const r = mk('r1', [[1, 1], [1, 1]]);
  assert.deepEqual(runRows(routeBreakdown(page(r), r)), { start: null, rows: [] });
});

test('the short words of the counts', () => {
  assert.deepEqual(shortFittingParts({ count90: 7, count45: 2, teesStraight: 12, teesBranch: 1 }), ['7 × 90°', '2 × 45°', '12 tees (str)', '1 tee (br)']);
  assert.deepEqual(shortFittingParts({ count90: 0, count45: 0, teesStraight: 1, teesBranch: 0 }), ['1 tee (str)']);
});

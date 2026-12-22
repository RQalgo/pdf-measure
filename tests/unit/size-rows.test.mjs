// The sizes on the rows of a breakdown, the sizes the user sets, and what edits to the route do with them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemText, routeBreakdown, runRows } from '../../js/core/breakdown.js';
import { removeMarker } from '../../js/core/fittings.js';
import { createRoute } from '../../js/core/model.js';
import { insertPoint, mergeRoutes, movePoint, removePoint, reverseRoute, splitRoute } from '../../js/core/route-edit.js';
import { setSize, sizedBreakdown, stretchesOf, pageSizes } from '../../js/core/size-rows.js';
import { exportRows } from '../../js/core/results.js';
import { activeMarkers, hiddenValveCount } from '../../js/core/valves.js';
import { evidence, label, line } from './size-helpers.mjs';

const mk = (points, extra = {}) => createRoute({
  id: 'r1', name: 'Route 1', color: '#000', scaleId: 's1', points: points.map(([x, y], i) => ({ id: `${extra.id ?? 'p'}${i}`, x, y })), ...extra,
});
const pageOf = (...routes) => ({ scales: [{ id: 's1', n: 100 }], activeScaleId: 's1', routes });

/** A straight route with points at 0, 300, 600 and 900, so three stretches and one run. */
const straight = (extra) => mk([[0, 100], [300, 100], [600, 100], [900, 100]], extra);
const oneLine = [line(0, 100, 900, 100, 1)];

/** The rows of a route as words: "300 100 label", a change of size as "size change". */
function rows(route, ev) {
  const page = pageOf(route);
  const b = sizedBreakdown(routeBreakdown(page, route), pageSizes(ev, page, 100).get(route.id));
  return b.items.map((item) => {
    if (item.type !== 'run') return itemText(item);
    return `${Math.round(item.pt)} ${item.size ? `${item.size.dn} ${item.size.how}` : '-'}`;
  });
}
const sized = (route, ev) => sizedBreakdown(routeBreakdown(pageOf(route), route), pageSizes(ev, pageOf(route), 100).get(route.id));
const runs = (route, ev) => sized(route, ev).items.filter((i) => i.type === 'run');

test('stretches are cut at points and at fittings, and tiny ones are left out', () => {
  const route = mk([[0, 0], [100, 0], [100.001, 0], [200, 0], [200, 100]], { markers: [{ id: 't', kind: 'tee', pointId: 'p0', t: 0.5 }] });
  const b = routeBreakdown(pageOf(route), route);
  assert.deepEqual(stretchesOf(route, b).map((s) => [Math.round(s.from), Math.round(s.to)]), [[0, 50], [50, 100], [100, 200], [200, 300]]);
});

test('without sizes the breakdown is exactly the same', () => {
  const route = straight();
  const b = routeBreakdown(pageOf(route), route);
  const before = JSON.stringify(b);
  assert.equal(sizedBreakdown(b, null), b);
  sizedBreakdown(b, pageSizes(evidence(oneLine), pageOf(route), 100).get(route.id));
  assert.equal(JSON.stringify(b), before, 'the breakdown given in is not changed');
});

test('a run of equal or guessed sizes stays one row', () => {
  assert.deepEqual(rows(straight(), evidence(oneLine, [label(100, 450, 93)])), ['900 100 label']);
  assert.deepEqual(rows(straight(), evidence(oneLine)), ['900 -']);
});

test('two labelled sizes at one of the user\u2019s points split the run, and the lengths still add up', () => {
  const ev = evidence(oneLine, [label(100, 150, 93), label(50, 450, 93)]);
  assert.deepEqual(rows(straight(), ev), ['300 100 label', 'size change', '600 50 label']);
  const b = sized(straight(), ev);
  const total = b.items.filter((i) => i.type === 'run').reduce((sum, i) => sum + i.m, 0);
  assert.ok(Math.abs(total - b.total) < 1e-9);
  assert.deepEqual(b.counts, routeBreakdown(pageOf(straight()), straight()).counts, 'a size change is not a fitting');
  assert.deepEqual(runRows(b).rows.map((r) => r.number), ['1a', '1b']);
});

/** Sets a size on a part of a row, or with no part on the whole row, the way the popover does. */
const set = (route, ev, dn, { row = 0, part = null } = {}) => {
  const { parts } = runs(route, ev)[row];
  return setSize(route, part === null ? parts : [parts[part]], dn);
};
const places = (route) => route.markers.map((m) => [m.pointId, m.t, m.dn]);

test('the whole run takes one marker in the middle of each part, and giving it back removes them all', () => {
  const ev = evidence(oneLine, [label(100, 450, 93)]);
  const whole = set(straight(), ev, 80);
  assert.deepEqual(places(whole), [['p0', 0.5, 80], ['p1', 0.5, 80], ['p2', 0.5, 80]]);
  assert.deepEqual(rows(whole, ev), ['900 80 user']);
  assert.deepEqual(places(set(whole, ev, 65)), [['p0', 0.5, 65], ['p1', 0.5, 65], ['p2', 0.5, 65]], 'replaced, not added');
  assert.deepEqual(set(whole, ev, null).markers, []);
});

test('a size set on one part splits the row at the user\u2019s points', () => {
  const ev = evidence(oneLine, [label(100, 150, 93)]);
  const one = set(straight(), ev, 80, { part: 2 });
  assert.deepEqual(rows(one, ev), ['600 100 label', 'size change', '300 80 user']);
  const both = set(one, ev, 65, { row: 0, part: 1 });
  assert.deepEqual(rows(both, ev), ['300 100 label', 'size change', '300 65 user', 'size change', '300 80 user']);
});

test('a run with no labels can be given a size on each side of a point', () => {
  const ev = evidence(oneLine);
  const route = mk([[0, 100], [300, 100], [900, 100]]);
  const left = set(route, ev, 100, { part: 0 });
  const both = set(left, ev, 50, { part: 1 });
  assert.deepEqual(rows(both, ev), ['300 100 user', 'size change', '600 50 user']);
});

test('a labelled size, the same size guessed and another labelled size split where the label changes', () => {
  // Parts of 300: 100 labelled, 100 carried, 50 labelled.
  const ev = evidence(oneLine, [label(100, 150, 93), label(50, 750, 93)]);
  assert.deepEqual(rows(straight(), ev), ['600 100 label', 'size change', '300 50 label']);
});

test('pieces under a point are not parts of their own', () => {
  const route = mk([[0, 100], [300, 100], [300.5, 100], [600, 100]]);
  const [run] = runs(route, evidence(oneLine));
  assert.deepEqual(run.parts.map((p) => [p.from, p.to]), [[0, 300.5], [300.5, 600]]);
  const short = mk([[0, 100], [0.5, 100], [600, 100]]);
  assert.equal(runs(short, evidence(oneLine))[0].parts.length, 1);
});

test('splitting a route inside a part with a set size keeps it on both halves', () => {
  const ev = evidence(oneLine, [label(100, 150, 93)]);
  const route = set(straight(), ev, 80, { part: 1 });
  const { first, second } = splitRoute(route, { pointId: 'p1', t: 0.5 });
  assert.deepEqual(rows(first, ev).at(-1), '150 80 user');
  assert.match(rows(second, ev)[0], /80 user$/);
  assert.deepEqual([first.markers.length, second.markers.length], [1, 1]);
  const atPoint = splitRoute(route, 'p2');
  assert.deepEqual([atPoint.first.markers.length, atPoint.second.markers.length], [1, 0], 'a cut between parts copies nothing');
});

test('removing an end point keeps a set size while its part survives', () => {
  // A tee at 100 makes the first segment two parts: 0 to 100 and 100 to 300.
  const route = straight({ markers: [{ id: 't', kind: 'tee', pointId: 'p0', t: 1 / 3 }] });
  const ev = evidence(oneLine);
  const gone = setSize(route, [{ from: 100, to: 300 }], 80);
  assert.deepEqual(removePoint(gone, 'p0').markers.filter((m) => m.kind === 'size'), [], 'the part went with the point');
  // A hair-long first segment is no part of its own: the point goes, the part and its size stay.
  const lost = mk([[0, 100], [0.5, 100], [600, 100]]);
  const onEnd = { ...lost, markers: [{ id: 's', kind: 'size', pointId: 'p0', t: 0.4, dn: 40 }] };
  assert.deepEqual(removePoint(onEnd, 'p0').markers.map((m) => [m.pointId, m.dn]), [['p1', 40]]);
});

test('of two sizes in one part the one nearest the middle counts', () => {
  const route = mk([[0, 100], [900, 100]], { markers: [{ id: 'a', kind: 'size', pointId: 'p0', t: 0.1, dn: 20 }, { id: 'b', kind: 'size', pointId: 'p0', t: 0.6, dn: 25 }] });
  assert.deepEqual(rows(route, evidence(oneLine)), ['900 25 user']);
});

test('a size marker is never counted, drawn or taken for a fitting', () => {
  const route = straight({ markers: [{ id: 'a', kind: 'size', pointId: 'p0', t: 0.5, dn: 20 }] });
  assert.deepEqual(activeMarkers(route), []);
  assert.equal(hiddenValveCount({ pages: { 0: pageOf(route) } }), 0);
  assert.deepEqual(routeBreakdown(pageOf(route), route), routeBreakdown(pageOf(straight()), straight()));
});

test('the size stays with its pipe through every edit of the route', () => {
  const route = straight({ markers: [{ id: 'a', kind: 'size', pointId: 'p1', t: 0.5, dn: 80 }] });
  const at = (r) => {
    const m = r.markers.find((x) => x.kind === 'size');
    if (!m) return null;
    const i = r.points.findIndex((p) => p.id === m.pointId);
    return Math.round(r.points[i].x + m.t * (r.points[i + 1].x - r.points[i].x));
  };
  assert.equal(at(route), 450);
  const cornered = insertPoint(route, 1, { x: 400, y: 100 }, 'n');
  assert.deepEqual(cornered.markers.map((marker) => at({ ...cornered, markers: [marker] })), [350, 500], 'a corner added: both sides keep it');
  assert.equal(at(removePoint(route, 'p2')), 450, 'a corner removed');
  assert.equal(at(movePoint(route, 'p3', { x: 1200, y: 100 })), 450);
  assert.equal(at(reverseRoute(route)), 450);
  const { first, second } = splitRoute(route, 'p1');
  assert.deepEqual([at(first), at(second)], [null, 450]);
  const tail = mk([[900, 100], [900, 400]], { id: 'q', name: 'Route 2' });
  assert.equal(at(mergeRoutes(route, { ...tail, id: 'r2' }).route), 450);
  assert.deepEqual(removeMarker(route, 'a').markers, []);
});

const userDns = (route, ev = evidence([])) => pageSizes(ev, pageOf(route), 100).get(route.id).sizes.map((s) => (s?.how === 'user' ? s.dn : null));
const whole = (route, dn) => setSize(route, [{ from: 0, to: 600 }], dn);
const short = () => mk([[0, 100], [600, 100]]);

test('a new corner leaves the size the user set on both sides of it', () => {
  const route = whole(short(), 80);
  for (const pt of [{ x: 200, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }]) {
    const cut = insertPoint(route, 0, pt, 'n');
    assert.deepEqual(userDns(cut), [80, 80], `corner at ${pt.x},${pt.y}`);
    assert.equal(cut.markers.length, 2, 'each side has its own marker');
  }
});

test('a tee that appears later does not take the size from either side of it', () => {
  const tee = { id: 't', kind: 'tee', pointId: 'p0', t: 0.4 };
  const route = whole(short(), 80);
  assert.deepEqual(userDns({ ...route, markers: [...route.markers, tee] }), [80, 80]);
  const branch = mk([[200, 100], [200, 400]], { id: 'b' });
  const found = pageSizes(evidence([]), pageOf(route, { ...branch, id: 'r2' }), 100).get('r1');
  assert.deepEqual(found.sizes.map((s) => s?.dn), [80, 80]);
});

test('that size stops at the route\u2019s own points and at a part with its own size', () => {
  const tee = { id: 't', kind: 'tee', pointId: 'p1', t: 0.5 };
  const route = setSize(straight({ markers: [tee] }), [{ from: 0, to: 300 }], 50);
  assert.deepEqual(userDns(route), [50, null, null, null]);
  const both = setSize(setSize(straight({ markers: [tee] }), [{ from: 300, to: 450 }], 80), [{ from: 450, to: 600 }], 65);
  assert.deepEqual(userDns(both), [null, 80, 65, null]);
});

test('setting the size a part already has changes nothing', () => {
  const route = whole(short(), 80);
  assert.equal(whole(route, 80), route);
  assert.notEqual(whole(route, 65), route);
  const bare = short();
  assert.equal(whole(bare, null), bare);
});

test('a run split by size keeps one number with a letter for each row', () => {
  const route = setSize(setSize(straight(), [{ from: 0, to: 300 }], 100), [{ from: 300, to: 900 }], 50);
  assert.deepEqual(runRows(sized(route, evidence([]))).rows.map((r) => r.number), ['1a', '1b']);
  assert.deepEqual(runRows(routeBreakdown(pageOf(route), route)).rows.map((r) => r.number), [1]);
  const table = exportRows({ pages: { 0: pageOf(route) } }, { sizesOf: () => pageSizes(evidence([]), pageOf(route), 100) });
  assert.equal(table[1][2], '1', 'one run in the summary');
  assert.equal(table.at(-1)[2], '1b');
});

test('a route of 1,000 points is worked out quickly', () => {
  const route = mk(Array.from({ length: 1000 }, (_, i) => [i * 3, 100 + (Math.floor((i + 1) / 2) % 2) * 3]));
  const page = pageOf(route);
  const parts = stretchesOf(route, routeBreakdown(page, route));
  const set = setSize(route, parts, 80);
  const entry = pageSizes(evidence([]), pageOf(set), 100).get(route.id);
  const b = routeBreakdown(pageOf(set), set);
  const t = performance.now();
  stretchesOf(set, b);
  sizedBreakdown(b, entry);
  setSize(set, parts, 65);
  assert.ok(performance.now() - t < 100, `${Math.round(performance.now() - t)} ms`);
});

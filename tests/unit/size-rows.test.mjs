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
  const onEnd = setSize(mk([[0, 100], [0.5, 100], [600, 100]]), [{ from: 0, to: 600 }], 40);
  assert.deepEqual(removePoint(onEnd, 'p0').markers.map((m) => [m.pointId, m.dn]), [['p1', 40]]);
});

test('a part takes the size of the extent its middle lies in', () => {
  const route = mk([[0, 100], [900, 100]], { markers: [sizeOn(0, 0.2, 20), sizeOn(0.2, 0.8, 25)] });
  assert.deepEqual(rows(route, evidence(oneLine)), ['900 25 user']);
  assert.deepEqual(rows({ ...route, markers: [sizeOn(0, 0.2, 20)] }, evidence(oneLine)), ['900 -']);
});

test('a size marker is never counted, drawn or taken for a fitting', () => {
  const route = straight({ markers: [sizeOn(0, 1, 20)] });
  assert.deepEqual(activeMarkers(route), []);
  assert.equal(hiddenValveCount({ pages: { 0: pageOf(route) } }), 0);
  assert.deepEqual(routeBreakdown(pageOf(route), route), routeBreakdown(pageOf(straight()), straight()));
});

test('the size stays with its pipe through every edit of the route', () => {
  const route = straight({ markers: [{ ...sizeOn(0, 1, 80, 'p1'), id: 'a' }] });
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

const userDns = (route, ev = evidence([]), others = []) => pageSizes(ev, pageOf(route, ...others), 100).get(route.id).sizes.map((s) => (s?.how === 'user' ? s.dn : null));
const whole = (route, dn) => setSize(route, [{ from: 0, to: 600 }], dn);
const short = () => mk([[0, 100], [600, 100]]);
/** A branch leaving the straight pipe at x. */
const branchAt = (x) => ({ ...mk([[x, 100], [x, 400]], { id: 'b' }), id: `branch${x}`, name: `Branch ${x}` });
const sizeOn = (from, to, dn, pointId = 'p0') => ({ id: `s${dn}${pointId}${from}`, kind: 'size', pointId, t: (from + to) / 2, dn, from, to });
/** The extents of a route as x positions along a level pipe: [from, to, dn]. */
const extents = (route) => route.markers.filter((m) => m.kind === 'size').map((m) => {
  const i = route.points.findIndex((p) => p.id === m.pointId);
  const x = (f) => Math.round(route.points[i].x + f * (route.points[i + 1].x - route.points[i].x));
  return [...[x(m.from), x(m.to)].sort((a, b) => a - b), m.dn]; // a reversed pipe runs right to left
}).sort((a, b) => a[0] - b[0]);

test('a new corner leaves the size the user set on both sides of it', () => {
  const route = whole(short(), 80);
  for (const pt of [{ x: 200, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }]) {
    const cut = insertPoint(route, 0, pt, 'n');
    assert.deepEqual(userDns(cut), [80, 80], `corner at ${pt.x},${pt.y}`);
    assert.equal(cut.markers.length, 2, 'each side has its own marker');
  }
});

test('setting the row after a tee leaves the row before it with its label', () => {
  const route = short();
  const others = [branchAt(300)];
  const ev = evidence([line(0, 100, 600, 100, 1)], [label(100, 150, 93)]);
  const set = setSize(route, [{ from: 300, to: 600 }], 80);
  const { sizes } = pageSizes(ev, pageOf(set, ...others), 100).get('r1');
  assert.deepEqual([sizes[0].dn, sizes[0].how, sizes[1].dn, sizes[1].how], [100, 'label', 80, 'user']);
});

test('both halves keep a size when a branch is traced onto its run, and each half can then be changed alone', () => {
  const route = whole(short(), 80);
  const others = [branchAt(300)];
  assert.deepEqual(userDns(route, evidence([]), others), [80, 80]);
  const changed = setSize(route, [{ from: 300, to: 600 }], 50);
  assert.deepEqual(userDns(changed, evidence([]), others), [80, 50]);
  assert.deepEqual(extents(changed), [[0, 300, 80], [300, 600, 50]]);
  const back = setSize(route, [{ from: 300, to: 600 }], null);
  assert.deepEqual(userDns(back, evidence([]), others), [80, null]);
  assert.deepEqual(extents(back), [[0, 300, 80]]);
});

test('setting the middle of an extent leaves it on both sides', () => {
  assert.deepEqual(extents(setSize(whole(short(), 80), [{ from: 200, to: 400 }], 50)), [[0, 200, 80], [200, 400, 50], [400, 600, 80]]);
});

test('reverse, split, merge and removing a corner keep the extents', () => {
  const route = mk([[0, 100], [600, 100]], { markers: [sizeOn(0.25, 0.75, 80)] });
  assert.deepEqual(extents(reverseRoute(mk([[0, 100], [600, 100]], { markers: [sizeOn(0, 0.25, 80)] }))), [[0, 150, 80]]);
  assert.deepEqual(extents(route), [[150, 450, 80]]);
  const { first, second } = splitRoute(route, { pointId: 'p0', t: 0.5 });
  assert.deepEqual([extents(first), extents(second)], [[[150, 300, 80]], [[300, 450, 80]]]);
  const tail = mk([[600, 100], [900, 100]], { id: 'q', markers: [sizeOn(0, 0.5, 50, 'q0')] });
  assert.deepEqual(extents(mergeRoutes(route, { ...tail, id: 'r2' }).route), [[150, 450, 80], [600, 750, 50]]);
  const cornered = insertPoint(route, 0, { x: 300, y: 100 }, 'n');
  assert.deepEqual(extents(cornered), [[150, 300, 80], [300, 450, 80]]);
  assert.deepEqual(extents(removePoint(cornered, 'n')), [[150, 300, 80], [300, 450, 80]]);
});

test('every sized spot keeps its size through any run of edits', () => {
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const spots = Array.from({ length: 180 }, (_, i) => i * 5 + 2.5);
  const sizeAt = (routes, x) => routes.flatMap((r) => extents(r)).find(([from, to]) => x >= from && x <= to)?.[2] ?? null;
  for (let round = 0; round < 50; round++) {
    let routes = [mk([0, 50, 250, 400, 600, 900].map((x) => [x, 100]))];
    for (const [from, to, dn] of [[50, 250, 80], [250, 400, 50], [600, 900, 100]]) routes = [setSize(routes[0], [{ from, to }], dn)];
    const before = spots.map((x) => sizeAt(routes, x));
    for (let step = 0; step < 12; step++) {
      const k = random(routes.length);
      const route = routes[k];
      const i = random(route.points.length - 1);
      const [a, b] = [route.points[i], route.points[i + 1]];
      const x = Math.round((a.x + b.x) / 2 / 5) * 5;
      const inside = x > Math.min(a.x, b.x) && x < Math.max(a.x, b.x);
      const op = random(5);
      if (op === 0 && inside) routes[k] = insertPoint(route, i, { x, y: 100 });
      else if (op === 1 && inside) {
        const { first, second } = splitRoute(route, { pointId: a.id, t: (x - a.x) / (b.x - a.x) });
        routes.splice(k, 1, first, second);
      } else if (op === 2) routes[k] = reverseRoute(route);
      else if (op === 3 && routes.length > 1) {
        const x1 = (r) => Math.min(r.points[0].x, r.points.at(-1).x);
        const sorted = [...routes].sort((p, q) => x1(p) - x1(q)).map((r) => (r.points[0].x > r.points.at(-1).x ? reverseRoute(r) : r));
        routes = [mergeRoutes(sorted[0], sorted[1]).route, ...sorted.slice(2)];
      } else if (inside) routes[k] = { ...route, markers: [...route.markers, { id: `tee${round}.${step}`, kind: 'tee', pointId: a.id, t: (x - a.x) / (b.x - a.x) }] };
      assert.deepEqual(spots.map((spot) => sizeAt(routes, spot)), before, `round ${round}, step ${step}, edit ${op}`);
    }
    for (const route of routes) {
      const { stretches, sizes } = pageSizes(evidence([]), pageOf(route), 100).get(route.id);
      stretches.forEach((part, i) => {
        const x = (part.a.x + part.b.x) / 2;
        assert.equal(sizes[i]?.how === 'user' ? sizes[i].dn : null, sizeAt([route], x), `round ${round}: the part at ${x}`);
      });
    }
  }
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

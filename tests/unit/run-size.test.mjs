import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeBreakdown, runRows } from '../../js/core/breakdown.js';
import { createPageData, createRoute, createRoutePt } from '../../js/core/model.js';
import { insertPoint, mergeRoutes, movePoint, removePoint, reverseRoute, splitRoute } from '../../js/core/route-edit.js';
import { exportRows } from '../../js/core/results.js';
import { runSize, setRunSize } from '../../js/core/run-size.js';

const route = (id, ...pts) => createRoute({ id, name: id, color: '#000', points: pts.map(([x, y], i) => createRoutePt({ id: `${id}${i}`, x, y })) });
const page = (...routes) => ({ ...createPageData({ width: 800, height: 600 }), routes });
const spans = (r, p = page(r)) => runRows(routeBreakdown(p, r)).rows.filter((row) => row.run).map((row) => row.runSpan);
const sizes = (r, p) => spans(r, p).map((span) => runSize(r, span));
/** An L of 300 and 200 with sizes on its two runs. */
const sized = () => {
  const r = route('a', [0, 0], [300, 0], [300, 200]);
  const [one, two] = spans(r);
  return setRunSize(setRunSize(r, one, 100), two, 80);
};

test('a run has no size until one is set; it is replaced and cleared, and other runs are left alone', () => {
  const r = route('a', [0, 0], [300, 0], [300, 200]);
  assert.deepEqual(sizes(r), [null, null]);
  const both = sized();
  assert.deepEqual(sizes(both), [100, 80]);
  const [one] = spans(both);
  const changed = setRunSize(both, one, 65);
  assert.deepEqual(sizes(changed), [65, 80]);
  assert.equal(changed.markers.length, 2, 'the old one is gone');
  assert.deepEqual(sizes(setRunSize(changed, one, null)), [null, 80]);
  assert.deepEqual(sizes(both), [100, 80], 'the input is left alone');
});

test('sizes change neither lengths nor counts', () => {
  const plain = route('a', [0, 0], [300, 0], [300, 200]);
  const strip = (b) => ({ ...b, name: '' });
  assert.deepEqual(strip(routeBreakdown(page(sized()), sized())), strip(routeBreakdown(page(plain), plain)));
});

test('sizes stay with their run when the route is edited', () => {
  const r = sized();
  assert.deepEqual(sizes(movePoint(r, 'a1', { x: 350, y: 0 })), [100, 80]);
  assert.deepEqual(sizes(reverseRoute(r)), [80, 100]);
  assert.deepEqual(sizes(insertPoint(r, 0, { x: 100, y: 0 })), [100, 80], 'a corner in line does not end a run');
  assert.deepEqual(sizes(removePoint(r, 'a0')), [80]);
  const { first, second } = splitRoute(r, 'a1');
  assert.deepEqual([sizes(first), sizes(second)], [[100], [80]]);
  assert.deepEqual(sizes(mergeRoutes(first, second).route), [100, 80]);
});

test('a branch traced later leaves the size on one half; the other half is empty', () => {
  const main = setRunSize(route('a', [0, 0], [300, 0]), { from: 0, to: 300 }, 100);
  const branch = route('b', [100, 0], [100, 90]);
  assert.deepEqual(sizes(main, page(main, branch)), [null, 100]);
});

test('the export has the size beside the length, empty where none was typed', () => {
  const r = sized();
  const cleared = setRunSize(r, spans(r)[1], null);
  const rows = exportRows({ name: 'x.pdf', pages: { 0: page(cleared) } });
  const head = rows.find((row) => row[2] === 'Run');
  assert.deepEqual(rows.slice(rows.indexOf(head) + 1).map((row) => row[head.indexOf('DN')]), ['100', '']);
});

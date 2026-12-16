import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VALVES_ENABLED, activeMarkers, hiddenValveCount, hiddenValveNote, isActiveMarker } from '../../js/core/valves.js';
import { parse, serialise } from '../../js/core/project.js';
import { createDoc, createMarker, createRoute, createScale } from '../../js/core/model.js';
import { routeSummary, pageTotals } from '../../js/core/totals.js';
import { insertPoint, mergeRoutes, removePoint, reverseRoute, splitRoute } from '../../js/core/route-edit.js';
import { fittingParts } from '../../js/core/route-text.js';

const route = () => createRoute({
  id: 'r1', name: 'Route 1', color: '#0b62b5', scaleId: 's1',
  points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 100, y: 0 }, { id: 'c', x: 100, y: 100 }],
  markers: [createMarker({ id: 'v1', kind: 'valve', pointId: 'a', t: 0.5 }), createMarker({ id: 'v2', kind: 'valve', pointId: 'b', t: 0.5 }), createMarker({ id: 't1', kind: 'tee', pointId: 'a', t: 0.2 })],
});

test('valves are off for now: not active, not counted, not in any words', () => {
  assert.equal(VALVES_ENABLED, false);
  const r = route();
  assert.deepEqual(r.markers.map(isActiveMarker), [false, false, true]);
  assert.deepEqual(activeMarkers(r).map((m) => m.id), ['t1']);
  const page = { scales: [{ id: 's1', n: 100 }], routes: [r] };
  assert.deepEqual(fittingParts(routeSummary(page, r)), ['1 × 90°', '1 tee (straight)']);
  assert.equal(pageTotals(page).teesStraight, 1);
});

test('the load report line names how many valves are kept', () => {
  assert.equal(hiddenValveNote(0), null);
  assert.equal(hiddenValveNote(1), '1 valve in this file is kept but not shown. Valves are switched off for now.');
  assert.equal(hiddenValveNote(2), '2 valves in this file are kept but not shown. Valves are switched off for now.');
  const doc = createDoc({ name: 'x.pdf', byteLength: 1, fingerprint: 'f', pageSizes: [{ width: 595, height: 842 }, { width: 595, height: 842 }] });
  doc.pages[0].routes.push(route());
  doc.pages[1].routes.push({ ...route(), id: 'r2' });
  assert.equal(hiddenValveCount(doc), 4);
});

test('valves stay in the data through save and load, untouched', () => {
  const doc = createDoc({ name: 'x.pdf', byteLength: 1, fingerprint: 'f'.repeat(64), pageSizes: [{ width: 595, height: 842 }] });
  doc.pages[0].scales.push(createScale({ id: 's1', name: 'Scale 1', n: 100, method: 'ratio' }));
  doc.pages[0].activeScaleId = 's1';
  doc.pages[0].routes.push(route());
  const parsed = parse(serialise({ documents: [doc] }));
  const markers = parsed.documents[0].pages[0].routes[0].markers;
  assert.deepEqual(markers, route().markers);
});

test('geometry edits keep hidden valves where they are on the drawing', () => {
  const where = (r, id) => {
    const m = r.markers.find((x) => x.id === id);
    const i = r.points.findIndex((p) => p.id === m.pointId);
    const a = r.points[i];
    const b = r.points[i + 1];
    return [a.x + (b.x - a.x) * m.t, a.y + (b.y - a.y) * m.t];
  };
  const r = route();
  assert.deepEqual(where(insertPoint(r, 0, { x: 50, y: 0 }, 'n'), 'v1'), [50, 0]);
  assert.deepEqual(where(removePoint(insertPoint(r, 0, { x: 30, y: 0 }, 'n'), 'n'), 'v1'), [50, 0]);
  const rev = reverseRoute(r);
  assert.deepEqual(where(rev, 'v1'), [50, 0]);
  assert.deepEqual(where(rev, 'v2'), [100, 50]);
  const cut = splitRoute(r, 'b');
  assert.deepEqual(where(cut.first, 'v1'), [50, 0]);
  assert.deepEqual(where(cut.second, 'v2'), [100, 50]);
  const joined = mergeRoutes(cut.first, cut.second, { aEnd: 'end', bEnd: 'start', join: 'touch' }).route;
  assert.deepEqual(joined.markers.map((m) => m.kind).sort(), ['tee', 'valve', 'valve']);
  assert.deepEqual(where(joined, 'v2'), [100, 50]);
});

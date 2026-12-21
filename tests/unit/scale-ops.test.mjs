import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDoc, createRoute, createRoutePt, createMeasure, createScale, createPageData } from '../../js/core/model.js';
import {
  describeCheck, hasOwnScale, isPlausibleN, looksResized, metresMatch, metresReading, nFieldText, ownScaledRoutes, matchScale, ownScaleOf, pageRanges, pageScaleOf,
  previewReference, pruneScales, refuseReason, sameScale, scaleText, setPageScale, setRouteScale, sheetText, suggestScales, usage, usageText, usePageScale,
} from '../../js/core/scale-ops.js';
import { ScaleError, mmToPt, parseLength, parseRatio } from '../../js/core/scale.js';

const mm = (v) => mmToPt(v);
const A = { x: 100, y: 100 };
const along = (paperMm, from = A) => ({ x: from.x + mm(paperMm), y: from.y });
const A1 = { width: mm(841), height: mm(594) };
const A0 = { width: mm(1189), height: mm(841) };
const A4 = { width: mm(210), height: mm(297) };
const route = (id, scaleId) => createRoute({ id, name: id, color: '#000', scaleId, points: [createRoutePt({ x: 0, y: 0 }), createRoutePt({ x: 10, y: 0 })] });
const page = (size = A1) => createPageData(size);
const ratio = (n) => ({ n, method: 'ratio' });

// ------------------------------------------------------------------ counts

test('usage counts routes and measures that use a scale, and says it in words', () => {
  const p = page();
  p.scales.push(createScale({ id: 's1', name: 'Scale 1', n: 100, method: 'ratio' }), createScale({ id: 's2', name: 'Scale 2', n: 75, method: 'ratio' }));
  p.routes.push(route('r1', 's1'), route('r2', 's1'), route('r3', 's2'));
  p.measures.push(createMeasure({ id: 'm1', scaleId: 's1', a: A, b: along(50) }));
  assert.deepEqual(usage(p, 's1'), { routes: 2, measures: 1, total: 3 });
  assert.equal(usageText(usage(p, 's1')), '2 routes and 1 measurement');
  assert.equal(usageText(usage(p, 's2')), '1 route');
  assert.equal(usageText({ routes: 0, measures: 0 }), 'nothing');
});

// ------------------------------------------------------------------ the page scale

test('the first page scale goes to everything drawn before it and says how many', () => {
  const p = page();
  p.routes.push(route('r1', null), route('r2', null));
  p.measures.push(createMeasure({ id: 'm1', scaleId: null, a: A, b: along(40) }));
  const r = setPageScale(p, ratio(100));
  assert.equal(r.first, true);
  assert.deepEqual(r.affected, { routes: 2, measures: 1, total: 3 });
  assert.equal(p.activeScaleId, r.scale.id);
  assert.equal(pageScaleOf(p), r.scale);
  assert.ok(p.routes.every((x) => x.scaleId === r.scale.id));
  assert.equal(p.measures[0].scaleId, r.scale.id);
  assert.equal(p.scales.length, 1);
});

test('setting the page scale again changes that one entry, so everything using it follows', () => {
  const p = page();
  const first = setPageScale(p, { n: 99.8, method: 'reference', ref: { a: A, b: along(80), lengthMm: 8000 } });
  p.routes.push(route('r1', first.scale.id), route('r2', first.scale.id));
  p.measures.push(createMeasure({ id: 'm1', scaleId: first.scale.id, a: A, b: along(40) }));
  const r = setPageScale(p, ratio(100));
  assert.equal(r.first, false);
  assert.equal(r.changed, true);
  assert.equal(r.before, 99.8);
  assert.deepEqual(r.affected, { routes: 2, measures: 1, total: 3 });
  assert.equal(p.scales.length, 1);
  assert.equal(p.scales[0].n, 100);
  assert.equal(p.scales[0].method, 'ratio');
  assert.equal(p.scales[0].ref, null, 'a typed ratio drops the measured reference');
  assert.equal(setPageScale(p, ratio(100)).changed, false);
});

test('a page scale outside the accepted range is refused', () => {
  assert.throws(() => setPageScale(page(), ratio(0)), ScaleError);
  assert.throws(() => setPageScale(page(), ratio(1e7)), ScaleError);
});

// ------------------------------------------------------------------ own scales

function pageWithRoutes() {
  const p = page();
  const { scale } = setPageScale(p, ratio(100));
  p.routes.push(route('r1', scale.id), route('r2', scale.id), route('r3', scale.id));
  return p;
}

test('a route can have its own scale, as an entry of its own, and no other route changes', () => {
  const p = pageWithRoutes();
  const page100 = p.activeScaleId;
  const r = setRouteScale(p, 'r1', ratio(75));
  assert.equal(r.changed, true);
  assert.equal(p.scales.length, 2);
  assert.equal(p.routes[0].scaleId, r.scale.id);
  assert.notEqual(r.scale.id, page100);
  assert.equal(hasOwnScale(p, p.routes[0]), true);
  assert.equal(hasOwnScale(p, p.routes[1]), false);
  assert.equal(ownScaleOf(p, p.routes[0]).n, 75);
  assert.equal(ownScaleOf(p, p.routes[1]), null);
  assert.deepEqual(p.routes.slice(1).map((x) => x.scaleId), [page100, page100]);
  assert.equal(p.activeScaleId, page100, 'the page scale is untouched');
  assert.deepEqual(ownScaledRoutes(p).map((x) => x.route.id), ['r1']);
});

test('changing the own scale of a route changes that entry in place', () => {
  const p = pageWithRoutes();
  setRouteScale(p, 'r1', ratio(75));
  const id = p.routes[0].scaleId;
  const r = setRouteScale(p, 'r1', ratio(50));
  assert.equal(p.scales.length, 2);
  assert.equal(p.routes[0].scaleId, id);
  assert.equal(p.scales.find((s) => s.id === id).n, 50);
  assert.equal(r.changed, true);
  assert.equal(setRouteScale(p, 'r1', ratio(50)).changed, false);
});

test('an own scale set to the page value still counts as own', () => {
  const p = pageWithRoutes();
  setRouteScale(p, 'r2', ratio(100));
  assert.equal(hasOwnScale(p, p.routes[1]), true);
  assert.equal(p.scales.length, 2);
  setPageScale(p, ratio(200));
  assert.equal(ownScaleOf(p, p.routes[1]).n, 100, 'it does not follow the page scale');
});

test('a scale shared after a split is split again when one of the routes edits it', () => {
  const p = pageWithRoutes();
  setRouteScale(p, 'r1', ratio(75));
  p.routes[1].scaleId = p.routes[0].scaleId; // what a split leaves: two routes on one entry
  setRouteScale(p, 'r2', ratio(60));
  assert.notEqual(p.routes[0].scaleId, p.routes[1].scaleId);
  assert.equal(ownScaleOf(p, p.routes[0]).n, 75, 'the other route keeps its value');
  assert.equal(ownScaleOf(p, p.routes[1]).n, 60);
  assert.equal(p.scales.length, 3);
});

test('giving up an own scale goes back to the page scale and removes the unused entry', () => {
  const p = pageWithRoutes();
  setRouteScale(p, 'r1', ratio(75));
  assert.equal(usePageScale(p, 'r1'), true);
  assert.equal(p.routes[0].scaleId, p.activeScaleId);
  assert.equal(p.scales.length, 1);
  assert.equal(usePageScale(p, 'r1'), false);
  assert.equal(usePageScale(p, 'nope'), false);
});

test('an entry shared by two routes stays until the last one lets go', () => {
  const p = pageWithRoutes();
  setRouteScale(p, 'r1', ratio(75));
  p.routes[1].scaleId = p.routes[0].scaleId;
  usePageScale(p, 'r1');
  assert.equal(p.scales.length, 2, 'r2 still uses it');
  usePageScale(p, 'r2');
  assert.equal(p.scales.length, 1);
});

test('pruneScales keeps the page scale even when nothing uses it, and what routes or measures use', () => {
  const p = page();
  const { scale } = setPageScale(p, ratio(100));
  p.scales.push(createScale({ id: 'junk', name: 'x', n: 5, method: 'ratio' }), createScale({ id: 'meas', name: 'y', n: 7, method: 'ratio' }));
  p.measures.push(createMeasure({ id: 'm', scaleId: 'meas', a: A, b: along(40) }));
  assert.equal(pruneScales(p), 1);
  assert.deepEqual(p.scales.map((s) => s.id), [scale.id, 'meas']);
});

test('own scales work before the page has one, and the first page scale leaves them alone', () => {
  const p = page();
  p.routes.push(route('r1', null), route('r2', null));
  setRouteScale(p, 'r1', ratio(75));
  assert.equal(p.activeScaleId, null);
  assert.equal(pageScaleOf(p), null);
  assert.equal(hasOwnScale(p, p.routes[0]), true);
  const first = setPageScale(p, ratio(100));
  assert.deepEqual(first.affected, { routes: 1, measures: 0, total: 1 }, 'only the route without a scale');
  assert.equal(ownScaleOf(p, p.routes[0]).n, 75);
  assert.equal(p.routes[1].scaleId, first.scale.id);
  // And going back before a page scale exists leaves the route with none.
  const q = page();
  q.routes.push(route('r1', null));
  setRouteScale(q, 'r1', ratio(75));
  usePageScale(q, 'r1');
  assert.equal(q.routes[0].scaleId, null);
  assert.equal(q.scales.length, 0);
});

test('a measurement that kept another scale from an older file keeps it', () => {
  const p = pageWithRoutes();
  p.scales.push(createScale({ id: 'old', name: 'Scale 2', n: 50, method: 'ratio' }));
  p.measures.push(createMeasure({ id: 'm', scaleId: 'old', a: A, b: along(40) }));
  setRouteScale(p, 'r1', ratio(75));
  assert.equal(p.measures[0].scaleId, 'old');
  assert.ok(p.scales.some((s) => s.id === 'old'));
});

// ------------------------------------------------------------------ numbers in fields

test('the text put in an edit field can always be read back', () => {
  for (const n of [100, 99.8, 99.812, 99.8123, 8.123, 8.125, 1.5, 0.5, 141.421, 75, 1234.567, 0.0123, 5.001, 10.004]) {
    const text = nFieldText(n);
    assert.doesNotThrow(() => parseRatio(text), `${n} gave "${text}"`);
    assert.ok(Math.abs(parseRatio(text) - n) / n < 0.06, `${n} gave "${text}"`);
  }
});

test('describeScale text is for display: it is rounded, so it is not what an edit starts from', () => {
  assert.equal(scaleText(99.8123), '1:99.8');
  assert.equal(nFieldText(99.8123), '99.8');
  assert.notEqual(parseRatio(nFieldText(99.8123)), 99.8123);
});

test('the ambiguous ratio message does not talk about units, and lengths still do', () => {
  const ratio = assert.throws(() => parseRatio('1:1.000'), (e) => e.code === 'ambiguous-dot' && !/unit/i.test(e.message) && /1000/.test(e.message) && /\b1\b/.test(e.message));
  assert.equal(ratio, undefined);
  assert.throws(() => parseRatio('1:141.421'), (e) => /141421/.test(e.message) && /141\.42/.test(e.message) && !/unit/i.test(e.message));
  assert.throws(() => parseLength('5.600'), (e) => /add a unit such as m/.test(e.message));
  assert.equal(parseRatio('1:1,000'), 1000);
});

// ------------------------------------------------------------------ scale from two points

test('very short references are refused with the reason, and short ones are flagged', () => {
  assert.match(refuseReason(A, along(5)), /too close together/);
  assert.equal(refuseReason(A, along(80)), null);
  assert.equal(previewReference(A, along(18), '1800').shortReference, true);
  assert.equal(previewReference(A, along(80), '8000').shortReference, false);
});

test('the preview gives the exact N, the text, and a standard value only as a suggestion', () => {
  const p = previewReference(A, along(84.1), '8400');
  assert.equal(p.text, '1:99.9');
  assert.equal(p.nearest, 100);
  assert.ok(Math.abs(p.n - 8400 / 84.1) < 1e-9, 'n is not rounded');
  assert.equal(p.lengthMm, 8400);
  const exact = previewReference(A, along(84), '8400');
  assert.equal(exact.text, '1:100');
  assert.equal(exact.nearest, null);
  assert.equal(previewReference(A, along(60), '8400').nearest, null);
});

test('the preview reads units, and explains anything it cannot read or accept', () => {
  assert.ok(Math.abs(previewReference(A, along(84), '8.4 m').n - 100) < 1e-9);
  assert.ok(Math.abs(previewReference(A, along(84), "27'6\"").n - 8382 / 84) < 1e-9);
  assert.match(previewReference(A, along(84), 'abc').error, /not a number/);
  assert.match(previewReference(A, along(84), '5.600').error, /decimal or thousands/);
  assert.match(previewReference(A, along(84), '').error, /Type a length/);
  assert.match(previewReference(A, along(84), '-5').error, /negative/);
  assert.match(previewReference(A, along(5), '8400').error, /too close together/);
  const huge = previewReference(A, along(20), '9000 m');
  assert.match(huge.error, /out of range/);
  assert.match(huge.error, /1:450000/);
});

// ------------------------------------------------------------------ checking

test('a check that passes is told in plain words, with the numbers', () => {
  const r = describeCheck(A, along(83.96), 8400, 100);
  assert.equal(r.status, 'ok');
  assert.equal(r.text, 'Measured 8,396 mm, printed 8,400 mm. Difference 4 mm (0.05%). Looks right.');
  assert.match(r.otherWay, /^Also check a vertical dimension\./);
});

test('a check that fails says how far off and offers the scale this dimension would give', () => {
  const r = describeCheck(A, along(83.96), 5953, 100);
  assert.equal(r.status, 'off');
  assert.equal(r.text, 'Measured 8,396 mm, printed 5,953 mm. Off by 41%. This sheet may have been resized when printed. Set the scale from this dimension instead?');
  assert.ok(Math.abs(r.newN - 5953 / 83.96) < 1e-9);
  assert.equal(r.otherWay, null, 'no other-direction note on a failed check of a drawing that is not a scan');
  assert.match(describeCheck(A, along(83.96), 5953, 100, { scan: true }).otherWay, /scan/);
});

test('a dimension that is too short proves nothing', () => {
  const r = describeCheck(A, along(5), 500, 100);
  assert.equal(r.status, 'too-short');
  assert.equal(r.text, 'Too short to tell. Pick a longer dimension.');
  assert.equal(r.otherWay, null);
  assert.equal(r.newN, null);
});

test('the other direction named is the one not checked', () => {
  const vertical = { x: A.x, y: A.y + mm(84) };
  assert.match(describeCheck(A, vertical, 8400, 100).otherWay, /a horizontal dimension/);
  assert.match(describeCheck(A, { x: A.x + mm(60), y: A.y + mm(60) }, 8485, 100).otherWay, /a horizontal and a vertical dimension/);
  assert.match(describeCheck(A, along(84), 8400, 100, { scan: true }).otherWay, /scan/);
});

test('a short but usable dimension passes with a hint to use a longer one', () => {
  const r = describeCheck(A, along(18), 1800, 100);
  assert.equal(r.status, 'ok');
  assert.match(r.text, /a longer one would be a better test/);
});

// ------------------------------------------------------------------ lending a scale

test('page numbers are grouped into ranges', () => {
  assert.equal(pageRanges([0, 1, 2, 3, 6]), '1-4, 7');
  assert.equal(pageRanges([5]), '6');
  assert.equal(pageRanges([2, 0, 1]), '1-3');
  assert.equal(pageRanges([0, 2, 4]), '1, 3, 5');
  assert.equal(pageRanges([0, 1, 5, 6, 9]), '1-2, 6-7, 10');
  assert.equal(pageRanges([3, 3, 4]), '4-5', 'a repeated page counts once');
  assert.equal(pageRanges([]), '');
});

function project() {
  const doc = (id, name, sizes) => createDoc({ id, name, byteLength: 1, fingerprint: id.padEnd(64, '0'), pageSizes: sizes });
  return { documents: [doc('d1', 'Plan A1.pdf', [A1, A1, A1, A1, A1, A1, A1, A4, A4]), doc('d2', 'Sections.pdf', [A1, A4]), doc('d3', 'Big.pdf', [A0]), doc('d4', 'New.pdf', [A1])] };
}
const put = (pr, docId, index, n) => setPageScale(pr.documents.find((d) => d.id === docId).pages[index], ratio(n));
const target = (docId, pageIndex = 0) => ({ docId, pageIndex });

test('pages of this file are grouped by scale, most used first, with their ranges', () => {
  const pr = project();
  for (const i of [0, 1, 2, 3, 6]) put(pr, 'd1', i, 100);
  put(pr, 'd1', 4, 50);
  put(pr, 'd1', 5, 50);
  const { here, others } = suggestScales(pr, target('d1', 7));
  assert.deepEqual(here.map((g) => [g.text, g.pagesText]), [['1:100', 'pages 1-4, 7'], ['1:50', 'pages 5-6']]);
  assert.deepEqual(here[0].pages, [0, 1, 2, 3, 6]);
  assert.equal(here[0].source.docId, 'd1');
  assert.deepEqual(others, []);
});

test('a single page says "page", and the page being looked at is never a source', () => {
  const pr = project();
  put(pr, 'd1', 0, 100);
  put(pr, 'd1', 7, 20);
  assert.deepEqual(suggestScales(pr, target('d1', 7)).here.map((g) => g.pagesText), ['page 1']);
  assert.deepEqual(suggestScales(pr, target('d4')).here, [], 'another file has no suggestion from this one in "here"');
});

test('only the page scale counts, never the own scale of a route, and a page without one lends nothing', () => {
  const pr = project();
  const p = pr.documents[0].pages[0];
  p.routes.push(route('r1', null));
  setRouteScale(p, 'r1', ratio(75));
  assert.deepEqual(suggestScales(pr, target('d1', 1)).here, []);
  put(pr, 'd1', 0, 100);
  assert.deepEqual(suggestScales(pr, target('d1', 1)).here.map((g) => g.text), ['1:100']);
});

test('ties go to the earlier page', () => {
  const pr = project();
  put(pr, 'd1', 3, 20);
  put(pr, 'd1', 1, 50);
  assert.deepEqual(suggestScales(pr, target('d1', 7)).here.map((g) => g.text), ['1:50', '1:20']);
});

test('a group is flagged when this sheet is not the size of any page in it', () => {
  const pr = project();
  put(pr, 'd1', 0, 100); // A1
  put(pr, 'd1', 7, 100); // A4, like the target
  put(pr, 'd1', 1, 50); // A1
  const onA4 = suggestScales(pr, target('d1', 8)).here;
  assert.equal(onA4.find((g) => g.n === 100).sizeDiffers, false, 'one A4 page in the group is the same size');
  assert.equal(onA4.find((g) => g.n === 50).sizeDiffers, true, 'only A1 pages');
  const onA1 = suggestScales(pr, target('d1', 2)).here;
  assert.equal(onA1.find((g) => g.n === 100).sizeDiffers, false);
  assert.equal(onA1.find((g) => g.n === 50).sizeDiffers, false);
});

test('scales of other files are grouped by file and kept apart from this file', () => {
  const pr = project();
  put(pr, 'd1', 0, 100);
  put(pr, 'd2', 0, 50);
  put(pr, 'd2', 1, 50);
  put(pr, 'd3', 0, 75);
  const s = suggestScales(pr, target('d4'));
  assert.deepEqual(s.here, []);
  assert.deepEqual(s.others.map((f) => [f.docName, f.groups.map((g) => [g.text, g.pagesText])]), [
    ['Plan A1.pdf', [['1:100', 'page 1']]], ['Sections.pdf', [['1:50', 'pages 1-2']]], ['Big.pdf', [['1:75', 'page 1']]],
  ]);
  assert.equal(s.others[2].groups[0].sizeDiffers, true, 'an A0 sheet is not the size of an A1 sheet');
  assert.equal(s.others[0].groups[0].sizeDiffers, false);
  assert.equal(suggestScales(pr, target('d4')).others[0].docId, 'd1');
});

test('a target that is not in the project gives nothing', () => {
  assert.deepEqual(suggestScales(project(), target('nope')), { here: [], others: [] });
});

test('sheet text names the ISO size and the millimetres', () => {
  assert.equal(sheetText(A1), 'A1, 841 × 594 mm');
  assert.equal(sheetText(createPageData({ width: mm(500), height: mm(300) })), '500 × 300 mm');
});

// ------------------------------------------------------------------ review fixes

test('a failed check says "resized" only when a resized print would give that error', () => {
  assert.equal(looksResized(8400, 5940), true, 'one ISO step');
  assert.equal(looksResized(4200, 8400), true, 'half');
  assert.equal(looksResized(16800, 8400), true, 'double');
  assert.equal(looksResized(8400, 8100), true, 'a small difference');
  assert.equal(looksResized(8400, 6000 * 1.0), true);
  assert.equal(looksResized(8400, 3000), false, 'a section at another scale');
  const section = describeCheck(A, along(80), 6000, 200);
  assert.equal(section.status, 'off');
  assert.equal(section.kind, 'other-scale');
  assert.match(section.text, /may be in a part of the sheet drawn at another scale/);
  assert.doesNotMatch(section.text, /resized/);
  assert.equal(describeCheck(A, along(84), 5940, 100).kind, 'resized');
});

test('a check names the route whose own scale the dimension fits, and otherwise points to the route scale', () => {
  const r = describeCheck(A, along(80), 6000, 200, { others: [{ name: 'Route 2', n: 75 }, { name: 'Route 3', n: 50 }] });
  assert.equal(r.fits.name, 'Route 2');
  assert.match(r.text, /It fits the own scale of Route 2 \(1:75\)\./);
  const none = describeCheck(A, along(80), 6000, 200, { others: [{ name: 'Route 3', n: 50 }] });
  assert.equal(none.fits, null);
  assert.match(none.text, /A route there can have its own scale\./);
  assert.doesNotMatch(none.text, /another scale\.$/);
});

test('checking against the dimension the scale came from proves nothing', () => {
  const ref = { a: A, b: along(84) };
  const same = describeCheck(A, along(84.5), 8400, 100, { ref });
  assert.equal(same.status, 'same-dimension');
  assert.match(same.text, /measured from, so checking against it proves nothing/);
  assert.equal(describeCheck(along(84), A, 8400, 100, { ref }).status, 'same-dimension', 'either way round');
  assert.equal(describeCheck({ x: A.x, y: A.y + 50 }, { x: A.x + mm(84), y: A.y + 50 }, 8400, 100, { ref }).status, 'ok', 'a parallel dimension is a different one');
});

test('what is believable for a building drawing', () => {
  assert.equal(isPlausibleN(100), true);
  assert.equal(isPlausibleN(5000), true);
  assert.equal(isPlausibleN(0.1), false);
  assert.equal(isPlausibleN(20000), false);
  assert.equal(previewReference(A, along(252), '25.2').plausible, false);
  assert.equal(previewReference(A, along(252), '25.2').text, '10:1');
});

test('a bare number that gives an unlikely scale is offered as metres', () => {
  const alt = metresReading(A, along(252), '25.2');
  assert.equal(alt.typed, '25.2');
  assert.equal(alt.preview.text, '1:100');
  assert.equal(metresReading(A, along(252), '25.2 mm'), null, 'a typed unit is respected');
  assert.equal(metresReading(A, along(84), '8400'), null, 'a believable reading needs no offer');
});

test('a check says when the number is right as metres', () => {
  assert.match(metresMatch(A, along(252), '25.2', 100, 'the scale'), /^25\.2 was read as millimetres\. Read as 25\.2 m it matches the scale \(1:100\)\./);
  assert.equal(metresMatch(A, along(252), '25200', 100, 'the scale'), null, 'already matches as millimetres');
  assert.equal(metresMatch(A, along(252), '25.2 m', 100, 'the scale'), null);
  assert.equal(metresMatch(A, along(252), '99', 100, 'the scale'), null);
});

test('measured scales that read the same are one suggestion, and its button uses the value most pages have', () => {
  const pr = project();
  put(pr, 'd1', 0, 99.98);
  put(pr, 'd1', 1, 100.01);
  put(pr, 'd1', 2, 100.01);
  put(pr, 'd1', 3, 99.996);
  put(pr, 'd1', 4, 50);
  const { here } = suggestScales(pr, target('d1', 7));
  assert.deepEqual(here.map((g) => [g.text, g.pagesText, g.n]), [['1:100', 'pages 1-4', 100.01], ['1:50', 'page 5', 50]]);
  put(pr, 'd2', 0, 99.99);
  put(pr, 'd2', 1, 100.02);
  assert.equal(suggestScales(pr, target('d4')).others.find((f) => f.docId === 'd2').groups.length, 1, 'the same in the dropdown of other files');
});

test('routes read at the same scale when their entries have the same ratio', () => {
  const p = page();
  p.scales.push(createScale({ id: 's1', name: 'a', n: 100, method: 'ratio' }), createScale({ id: 's2', name: 'b', n: 75, method: 'ratio' }), createScale({ id: 's3', name: 'c', n: 75, method: 'ratio' }));
  assert.equal(sameScale(p, route('a', 's2'), route('b', 's3')), true);
  assert.equal(sameScale(p, route('a', 's2'), route('b', 's1')), false);
  assert.equal(sameScale(p, route('a', null), route('b', null)), true);
  assert.equal(sameScale(p, route('a', null), route('b', 's1')), false);
});

test('matching a route to another gives it the page scale or an entry of its own with the same ratio', () => {
  const p = page();
  setPageScale(p, ratio(200));
  p.routes.push(route('r1', p.activeScaleId), route('r2', p.activeScaleId));
  setRouteScale(p, 'r1', { n: 75, method: 'ratio' });
  assert.equal(matchScale(p, 'r2', 'r1'), true);
  assert.equal(ownScaleOf(p, p.routes[1]).n, 75);
  assert.notEqual(p.routes[1].scaleId, p.routes[0].scaleId, 'each route has its own entry');
  assert.equal(matchScale(p, 'r2', 'r1'), false, 'already the same');
  assert.equal(matchScale(p, 'r1', 'r2'), false);
  p.routes.push(route('r3', p.activeScaleId));
  assert.equal(matchScale(p, 'r2', 'r3'), true);
  assert.equal(p.routes[1].scaleId, p.activeScaleId);
  assert.equal(p.scales.length, 2, 'the unused entry is gone');
});

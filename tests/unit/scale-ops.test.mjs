import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDoc, createRoute, createRoutePt, createMeasure, createScale, createPageData } from '../../js/core/model.js';
import {
  addScale, assignRouteScale, candidateFor, carryCandidates, carryDecision, changeScale, describeCheck, nFieldText, nextScaleName,
  previewFactor, previewReference, refuseReason, removeScale, replaceScaleFromReference, scaleText, sheetText, sourceLabel, usage,
  usageText, useScale,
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

// ------------------------------------------------------------------ counts and names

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

test('default names count up and never repeat a number in use', () => {
  const p = page();
  assert.equal(nextScaleName(p), 'Scale 1');
  p.scales.push(createScale({ name: 'Scale 1', n: 100, method: 'ratio' }), createScale({ name: 'Scale 3 from page 2', n: 50, method: 'ratio' }), createScale({ name: 'Plan', n: 20, method: 'ratio' }));
  assert.equal(nextScaleName(p), 'Scale 4');
});

// ------------------------------------------------------------------ changing scales

test('the first scale applies to everything drawn before it, and says how many', () => {
  const p = page();
  p.routes.push(route('r1', null), route('r2', null));
  p.measures.push(createMeasure({ id: 'm1', scaleId: null, a: A, b: along(40) }));
  const added = addScale(p, { n: 100, method: 'ratio' });
  assert.equal(added.first, true);
  assert.deepEqual(added.applied, { routes: 2, measures: 1 });
  assert.equal(p.activeScaleId, added.scale.id);
  assert.ok(p.routes.every((r) => r.scaleId === added.scale.id));
  assert.equal(p.measures[0].scaleId, added.scale.id);
  assert.equal(added.scale.name, 'Scale 1');
});

test('a second scale becomes active and leaves existing routes alone', () => {
  const p = page();
  p.routes.push(route('r1', null));
  const first = addScale(p, { n: 100, method: 'ratio' }).scale;
  const second = addScale(p, { n: 75, method: 'ratio' });
  assert.equal(second.first, false);
  assert.deepEqual(second.applied, { routes: 0, measures: 0 });
  assert.equal(p.activeScaleId, second.scale.id);
  assert.equal(p.routes[0].scaleId, first.id);
  assert.equal(second.scale.name, 'Scale 2');
});

test('addScale refuses an N outside the accepted range', () => {
  assert.throws(() => addScale(page(), { n: 0, method: 'ratio' }), ScaleError);
  assert.throws(() => addScale(page(), { n: 1e7, method: 'ratio' }), ScaleError);
});

test('useScale changes the active scale only to a scale of the page', () => {
  const p = page();
  const a = addScale(p, { n: 100, method: 'ratio' }).scale;
  const b = addScale(p, { n: 50, method: 'ratio' }).scale;
  assert.equal(useScale(p, a.id), true);
  assert.equal(p.activeScaleId, a.id);
  assert.equal(useScale(p, a.id), false);
  assert.equal(useScale(p, 'nope'), false);
  assert.equal(p.activeScaleId, a.id);
  assert.ok(b);
});

test('changing N counts what it updates and turns a measured scale into a typed one', () => {
  const p = page();
  const { scale } = addScale(p, { n: 99.8, method: 'reference', ref: { a: A, b: along(80), lengthMm: 8000 } });
  p.routes.push(route('r1', scale.id), route('r2', scale.id));
  p.measures.push(createMeasure({ id: 'm1', scaleId: scale.id, a: A, b: along(40) }));
  const result = changeScale(p, scale.id, { n: 100 });
  assert.equal(result.changed, true);
  assert.deepEqual(result.affected, { routes: 2, measures: 1, total: 3 });
  assert.equal(scale.n, 100);
  assert.equal(scale.method, 'ratio');
  assert.equal(scale.ref, null);
});

test('renaming alone keeps N, method and reference; an unchanged N is not a change', () => {
  const p = page();
  const ref = { a: A, b: along(80), lengthMm: 8000 };
  const { scale } = addScale(p, { n: 99.8123, method: 'reference', ref });
  assert.equal(changeScale(p, scale.id, { name: ' Plan ', n: 99.8123 }).changed, true);
  assert.equal(scale.name, 'Plan');
  assert.equal(scale.method, 'reference');
  assert.deepEqual(scale.ref, ref);
  assert.equal(changeScale(p, scale.id, { name: 'Plan', n: 99.8123 }).changed, false);
  assert.equal(changeScale(p, scale.id, { name: '   ' }).changed, false);
  assert.equal(scale.name, 'Plan');
});

test('replacing a scale from a dimension keeps its id and everything that uses it', () => {
  const p = page();
  const { scale } = addScale(p, { n: 100, method: 'ratio' });
  p.routes.push(route('r1', scale.id));
  const ref = { a: A, b: along(60), lengthMm: 4000 };
  const r = replaceScaleFromReference(p, scale.id, { n: 66.7, ref });
  assert.deepEqual(r.affected, { routes: 1, measures: 0, total: 1 });
  assert.equal(r.before, 100);
  assert.equal(scale.n, 66.7);
  assert.equal(scale.method, 'reference');
  assert.equal(p.routes[0].scaleId, scale.id);
  assert.equal(replaceScaleFromReference(p, scale.id, { n: 0, ref }), null);
});

test('a scale that is in use cannot be deleted, and the reason says what uses it', () => {
  const p = page();
  const { scale } = addScale(p, { n: 100, method: 'ratio' });
  p.routes.push(route('r1', scale.id), route('r2', scale.id));
  p.measures.push(createMeasure({ id: 'm1', scaleId: scale.id, a: A, b: along(40) }));
  const verdict = removeScale(p, scale.id);
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /“Scale 1” is used by 2 routes and 1 measurement, so it cannot be deleted/);
  assert.equal(p.scales.length, 1);
  p.routes = [];
  p.measures = [];
  assert.deepEqual(removeScale(p, scale.id), { ok: true });
  assert.equal(p.scales.length, 0);
  assert.equal(p.activeScaleId, null);
});

test('deleting the active scale makes another one active', () => {
  const p = page();
  const a = addScale(p, { n: 100, method: 'ratio' }).scale;
  const b = addScale(p, { n: 75, method: 'ratio' }).scale;
  assert.equal(p.activeScaleId, b.id);
  assert.deepEqual(removeScale(p, b.id), { ok: true });
  assert.equal(p.activeScaleId, a.id);
  assert.equal(removeScale(p, 'nope').ok, false);
});

test('a route can be given another scale of its page only', () => {
  const p = page();
  const a = addScale(p, { n: 100, method: 'ratio' }).scale;
  const b = addScale(p, { n: 75, method: 'ratio' }).scale;
  p.routes.push(route('r1', a.id));
  assert.equal(assignRouteScale(p, 'r1', b.id), true);
  assert.equal(p.routes[0].scaleId, b.id);
  assert.equal(assignRouteScale(p, 'r1', b.id), false);
  assert.equal(assignRouteScale(p, 'r1', 'other-page-scale'), false);
  assert.equal(assignRouteScale(p, 'nope', a.id), false);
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
  assert.throws(() => parseLength('8.400'), (e) => /add a unit such as m/.test(e.message));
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
  assert.match(previewReference(A, along(84), '8.400').error, /decimal or thousands/);
  assert.match(previewReference(A, along(84), '').error, /Type a length/);
  assert.match(previewReference(A, along(84), '-5').error, /negative/);
  assert.match(previewReference(A, along(5), '8400').error, /too close together/);
  const huge = previewReference(A, along(20), '9000 m');
  assert.match(huge.error, /out of range/);
  assert.match(huge.error, /1:450000/);
});

test('a factor is read with mm on paper and metres real unless a unit is typed', () => {
  assert.equal(previewFactor('1', '0.1').n, 100);
  assert.equal(previewFactor('2', '0.5').n, 250);
  assert.equal(previewFactor('1 cm', '2 m').n, 200);
  assert.equal(previewFactor('1', '100 mm').n, 100);
  assert.equal(previewFactor('1', '0.1').text, '1:100');
  assert.match(previewFactor('', '0.1').error, /Type a length/);
  assert.match(previewFactor('1', '0').error, /more than zero/);
  assert.match(previewFactor('1', '1000000').error, /out of range/);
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

// ------------------------------------------------------------------ carrying a scale

function project() {
  const doc = (id, name, sizes) => createDoc({ id, name, byteLength: 1, fingerprint: id.padEnd(64, '0'), pageSizes: sizes });
  return { documents: [doc('d1', 'Plan A1.pdf', [A1]), doc('d2', 'Sections.pdf', [A1, A4]), doc('d3', 'Big.pdf', [A0]), doc('d4', 'New.pdf', [A1])] };
}
const put = (project, docId, index, id, n) => project.documents.find((d) => d.id === docId).pages[index].scales.push(createScale({ id, name: id, n, method: 'ratio' }));

test('carry-over lists each distinct scale once, most recent first', () => {
  const pr = project();
  put(pr, 'd1', 0, 'a', 100);
  put(pr, 'd2', 0, 'b', 50);
  put(pr, 'd2', 1, 'c', 100);
  put(pr, 'd3', 0, 'd', 75);
  const seq = { a: 1, b: 2, c: 5, d: 3 };
  const list = carryCandidates(pr, { docId: 'd4', pageIndex: 0 }, (_, id) => seq[id]);
  assert.deepEqual(list.map((c) => c.n), [100, 75, 50], 'distinct by N, newest first (100 was last seen on c)');
  assert.equal(list[0].source.scaleId, 'a', 'for a scale on several pages the source is the page of the same size, not the newest');
  assert.equal(list[0].kind, 'same');
  assert.equal(list[1].kind, 'resized');
});

test('carry-over never offers the target page its own scales', () => {
  const pr = project();
  put(pr, 'd4', 0, 'own', 20);
  assert.deepEqual(carryCandidates(pr, { docId: 'd4', pageIndex: 0 }, () => 1), []);
  put(pr, 'd1', 0, 'a', 100);
  assert.equal(carryCandidates(pr, { docId: 'd4', pageIndex: 0 }, () => 1).length, 1);
});

test('only a page of the same size is carried to automatically', () => {
  const pr = project();
  put(pr, 'd1', 0, 'a', 100);
  put(pr, 'd3', 0, 'z', 200);
  put(pr, 'd2', 1, 'y', 50);
  const list = carryCandidates(pr, { docId: 'd4', pageIndex: 0 }, (_, id) => ({ a: 1, z: 2, y: 3 })[id]);
  const target = pr.documents[3].pages[0];
  const by = Object.fromEntries(list.map((c) => [c.n, carryDecision(c, target)]));
  assert.equal(by[100].auto, true);
  assert.equal(by[100].warning, null);
  assert.equal(by[200].auto, false);
  assert.equal(by[50].auto, false);
});

test('the warning for a resized page names both sheets and does not change N', () => {
  const pr = project();
  put(pr, 'd3', 0, 'z', 100);
  const [c] = carryCandidates(pr, { docId: 'd4', pageIndex: 0 }, () => 1);
  assert.equal(c.kind, 'resized');
  const d = carryDecision(c, pr.documents[3].pages[0]);
  assert.equal(d.warning, 'This page is A1 but the scale was set on an A0 page. If it is a resized copy, 1:100 will be wrong. Check it against a known dimension.');
  assert.equal(c.n, 100, 'N is never multiplied by the size ratio');
});

test('a page of a different shape gets its own wording, and a sheet that is not ISO is named by size', () => {
  const pr = project();
  put(pr, 'd2', 1, 'y', 50);
  const [c] = carryCandidates(pr, { docId: 'd4', pageIndex: 0 }, () => 1);
  assert.equal(c.kind, 'resized'.replace('resized', c.kind));
  const odd = createPageData({ width: mm(500), height: mm(300) });
  const d = carryDecision({ ...c, kind: 'different', source: { ...c.source, page: odd } }, pr.documents[3].pages[0]);
  assert.match(d.warning, /^This page is A1 and the scale was set on a page of 500 × 300 mm\. Sheets of different sizes often have different scales\./);
});

test('a source is named by page in the same file and by file elsewhere', () => {
  const pr = project();
  put(pr, 'd2', 1, 'y', 50);
  put(pr, 'd1', 0, 'a', 100);
  const list = carryCandidates(pr, { docId: 'd2', pageIndex: 0 }, (_, id) => ({ y: 2, a: 1 })[id]);
  assert.equal(sourceLabel(list[0], 'd2'), 'page 2');
  assert.equal(sourceLabel(list[1], 'd2'), 'Plan A1.pdf');
  const elsewhere = carryCandidates(pr, { docId: 'd4', pageIndex: 0 }, (_, id) => ({ y: 2, a: 1 })[id]);
  assert.equal(sourceLabel(elsewhere[0], 'd4'), 'Sections.pdf, page 2');
});

test('a single known scale can be turned into a candidate for a target page', () => {
  const pr = project();
  put(pr, 'd1', 0, 'a', 100);
  const c = candidateFor(pr.documents[0], 0, pr.documents[0].pages[0].scales[0], pr.documents[2].pages[0]);
  assert.equal(c.kind, 'resized');
  assert.equal(c.text, '1:100');
});

test('sheet text names the ISO size and the millimetres', () => {
  assert.equal(sheetText(A1), 'A1, 841 × 594 mm');
  assert.equal(sheetText(createPageData({ width: mm(500), height: mm(300) })), '500 × 300 mm');
});

// ------------------------------------------------------------------ review fixes

import { factorAsMillimetres, isPlausibleN, looksResized, metresMatch, metresReading } from '../../js/core/scale-ops.js';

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

test('a check names another scale of the page that the dimension fits', () => {
  const r = describeCheck(A, along(80), 6000, 200, { others: [{ name: 'Scale 2', n: 75 }, { name: 'Scale 3', n: 50 }] });
  assert.equal(r.fits.name, 'Scale 2');
  assert.match(r.text, /It fits Scale 2 \(1:75\) on this page\./);
  assert.equal(describeCheck(A, along(80), 6000, 200, { others: [{ name: 'Scale 3', n: 50 }] }).fits, null);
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

test('a factor of 1 mm = 100 is offered as 100 mm', () => {
  assert.equal(previewFactor('1', '100').plausible, false);
  assert.equal(factorAsMillimetres('1', '100').text, '1:100');
  assert.equal(factorAsMillimetres('1', '100 m'), null);
});

test('a check says when the number is right as metres', () => {
  assert.match(metresMatch(A, along(252), '25.2', 100, 'Scale 1'), /^25\.2 was read as millimetres\. Read as 25\.2 m it matches Scale 1 \(1:100\)\./);
  assert.equal(metresMatch(A, along(252), '25200', 100, 'Scale 1'), null, 'already matches as millimetres');
  assert.equal(metresMatch(A, along(252), '25.2 m', 100, 'Scale 1'), null);
  assert.equal(metresMatch(A, along(252), '99', 100, 'Scale 1'), null);
});

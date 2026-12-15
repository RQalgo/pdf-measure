import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFirstScale, createDoc, createMarker, createMeasure, createPageData, createProject, createRoute,
  createRoutePt, createScale, validatePage, validateProject,
} from '../../js/core/model.js';

const HEX = 'a'.repeat(64);

function goodPage() {
  const page = createPageData({ width: 842, height: 595 });
  const scale = createScale({ id: 's1', name: '1:100', n: 100, method: 'ratio' });
  page.scales.push(scale);
  page.activeScaleId = 's1';
  const pts = [createRoutePt({ id: 'p1', x: 0, y: 0 }), createRoutePt({ id: 'p2', x: 10, y: 0 }), createRoutePt({ id: 'p3', x: 10, y: 10 })];
  page.routes.push(createRoute({
    id: 'r1', name: 'Route 1', color: '#0b62b5', scaleId: 's1', points: pts,
    bends: { p2: '90' }, markers: [createMarker({ id: 'm1', kind: 'tee', pointId: 'p2', t: 0.5 })],
  }));
  page.measures.push(createMeasure({ id: 'q1', scaleId: null, a: { x: 0, y: 0 }, b: { x: 5, y: 5 } }));
  return page;
}

test('factories give unique ids and a page for every page of a document', () => {
  const doc = createDoc({
    name: 'a.pdf', byteLength: 10, fingerprint: HEX,
    pageSizes: [{ width: 100, height: 200 }, { width: 300, height: 400 }],
  });
  assert.equal(doc.pageCount, 2);
  assert.deepEqual(Object.keys(doc.pages), ['0', '1']);
  assert.equal(doc.pages[1].width, 300);
  assert.notEqual(createId(), createId());
  function createId() { return createRoutePt({ x: 0, y: 0 }).id; }
});

test('everything the factories make survives a JSON round trip', () => {
  const doc = createDoc({ name: 'a.pdf', byteLength: 1, fingerprint: HEX, pageSizes: [{ width: 1, height: 1 }] });
  doc.pages[0] = goodPage();
  assert.deepEqual(JSON.parse(JSON.stringify(doc)), doc);
});

test('a good page and project validate', () => {
  assert.deepEqual(validatePage(goodPage()), { ok: true, errors: [] });
  const doc = createDoc({ name: 'a.pdf', byteLength: 1, fingerprint: HEX, pageSizes: [{ width: 1, height: 1 }] });
  doc.pages[0] = goodPage();
  assert.deepEqual(validateProject({ documents: [doc] }), { ok: true, errors: [] });
  assert.equal(validateProject(createProject()).ok, true);
});

const broken = [
  ['zero width', (p) => { p.width = 0; }, /width/],
  ['non-numeric height', (p) => { p.height = '9'; }, /height/],
  ['scale n of zero', (p) => { p.scales[0].n = 0; }, /scale 1 n/],
  ['unknown scale method', (p) => { p.scales[0].method = 'guess'; }, /method/],
  ['reference scale without a reference', (p) => { p.scales[0].method = 'reference'; }, /no reference/],
  ['duplicate scale id', (p) => { p.scales.push({ ...p.scales[0] }); }, /repeats id s1/],
  ['active scale that does not exist', (p) => { p.activeScaleId = 'nope'; }, /activeScaleId/],
  ['route scale that does not exist', (p) => { p.routes[0].scaleId = 'nope'; }, /route 1 scaleId/],
  ['route with one point', (p) => { p.routes[0].points.length = 1; p.routes[0].bends = {}; p.routes[0].markers = []; }, /at least two points/],
  ['NaN coordinate', (p) => { p.routes[0].points[0].x = NaN; }, /point 1/],
  ['duplicate point id', (p) => { p.routes[0].points[1].id = 'p1'; }, /repeats point id/],
  ['bend for a missing point', (p) => { p.routes[0].bends.zzz = '90'; }, /bend for a point/],
  ['bad bend value', (p) => { p.routes[0].bends.p2 = '30'; }, /bend must be/],
  ['marker kind', (p) => { p.routes[0].markers[0].kind = 'pump'; }, /kind/],
  ['marker t out of range', (p) => { p.routes[0].markers[0].t = 1.5; }, /between 0 and 1/],
  ['marker on the last point', (p) => { p.routes[0].markers[0].pointId = 'p3'; }, /segment/],
  ['marker on a missing point', (p) => { p.routes[0].markers[0].pointId = 'zzz'; }, /segment/],
  ['measure with one point', (p) => { delete p.measures[0].b; }, /two points/],
  ['measure scale that does not exist', (p) => { p.measures[0].scaleId = 'nope'; }, /measurement 1 scaleId/],
];
for (const [name, mutate, pattern] of broken) {
  test(`validatePage rejects: ${name}`, () => {
    const page = goodPage();
    mutate(page);
    const result = validatePage(page, 'Plan.pdf page 1');
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => pattern.test(e)), result.errors.join('\n'));
    assert.ok(result.errors.every((e) => e.startsWith('Plan.pdf page 1:')));
  });
}

test('validatePage never throws on junk', () => {
  for (const junk of [null, undefined, 5, 'x', [], {}, { width: 1, height: 1, scales: 'no' }]) {
    assert.equal(validatePage(junk).ok, false);
  }
});

test('validateProject checks documents and the page keys', () => {
  const doc = () => createDoc({ name: 'a.pdf', byteLength: 1, fingerprint: HEX, pageSizes: [{ width: 1, height: 1 }] });
  assert.equal(validateProject(null).ok, false);
  const bad = doc();
  bad.fingerprint = 'xyz';
  assert.match(validateProject({ documents: [bad] }).errors[0], /fingerprint/);
  const far = doc();
  far.pages[5] = goodPage();
  assert.match(validateProject({ documents: [far] }).errors[0], /outside the document/);
  const a = doc();
  const b = doc();
  b.id = a.id;
  assert.match(validateProject({ documents: [a, b] }).errors[0], /repeats id/);
  const inner = doc();
  inner.pages[0].scales = 'no';
  assert.match(validateProject({ documents: [inner] }).errors[0], /a\.pdf page 1: scales/);
});

test('applyFirstScale gives scale-less routes and measures the first scale and makes it active', () => {
  const page = goodPage();
  page.scales = [];
  page.activeScaleId = null;
  page.routes[0].scaleId = null;
  page.routes.push(createRoute({ id: 'r2', name: 'R2', color: '#000', scaleId: null, points: [] }));
  page.scales.push(createScale({ id: 'sA', name: '1:50', n: 50, method: 'ratio' }));
  assert.equal(applyFirstScale(page, 'sA'), 3); // two routes and the one measure
  assert.deepEqual([page.routes[0].scaleId, page.routes[1].scaleId, page.measures[0].scaleId], ['sA', 'sA', 'sA']);
  assert.equal(page.activeScaleId, 'sA');
});

test('applyFirstScale leaves a page alone once it already has another scale', () => {
  const page = goodPage(); // already has s1, measure has scaleId null
  page.scales.push(createScale({ id: 's2', name: '1:50', n: 50, method: 'ratio' }));
  assert.equal(applyFirstScale(page, 's2'), 0);
  assert.equal(page.measures[0].scaleId, null);
  assert.equal(page.activeScaleId, 's1');
});

test('applyFirstScale never overwrites a scale a route already has', () => {
  const page = createPageData({ width: 10, height: 10 });
  page.routes.push(createRoute({ id: 'r', name: 'R', color: '#000', scaleId: 'other', points: [] }));
  page.scales.push(createScale({ id: 'sA', name: 'A', n: 10, method: 'ratio' }));
  assert.equal(applyFirstScale(page, 'sA'), 0);
  assert.equal(page.routes[0].scaleId, 'other');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDoc, createMarker, createMeasure, createRoute, createRoutePt, createScale, applyFirstScale,
} from '../../js/core/model.js';
import {
  LIMITS, SaveFileError, defaultFileName, hasContent, match, parse, sameMeasurements, serialise,
} from '../../js/core/project.js';

const AT = '2026-12-16T10:30:00Z';

/** A small seeded random generator, so a failing case can be rerun. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hex = (r) => Array.from({ length: 64 }, () => '0123456789abcdef'[Math.floor(r() * 16)]).join('');

function randomDoc(r, n) {
  const pageCount = 1 + Math.floor(r() * 4);
  const doc = createDoc({
    name: `XX-${n} Sample ${r() < 0.3 ? 'Ünïcode "quoted" ' : ''}Sheet.pdf`, byteLength: Math.floor(r() * 1e7), fingerprint: hex(r),
    pageSizes: Array.from({ length: pageCount }, () => ({ width: 100 + r() * 2000, height: 100 + r() * 2000 })),
  });
  for (let i = 0; i < pageCount; i++) {
    if (r() < 0.3) continue;
    const page = doc.pages[i];
    const scales = Array.from({ length: Math.floor(r() * 3) }, (_, k) => createScale({
      name: `Scale ${k + 1}`, n: 1 + r() * 500, method: k === 0 ? 'reference' : 'ratio',
      ref: k === 0 ? { a: { x: r() * 99, y: r() * 99 }, b: { x: 100 + r() * 99, y: r() * 99 }, lengthMm: 1000 * r() + 1 } : null,
    }));
    page.scales.push(...scales);
    page.activeScaleId = scales.length ? scales[0].id : null;
    for (let k = 0; k < Math.floor(r() * 4); k++) {
      const points = Array.from({ length: 2 + Math.floor(r() * 6) }, () => createRoutePt({ x: r() * 1e3 - 100, y: r() * 1e3 }));
      page.routes.push(createRoute({
        name: `Route ${k + 1}`, color: '#336699', scaleId: scales.length ? scales[Math.floor(r() * scales.length)].id : null, points,
        bends: r() < 0.5 ? { [points[1].id]: ['90', '45', 'none'][Math.floor(r() * 3)] } : {},
        markers: r() < 0.6 ? [createMarker({ kind: r() < 0.5 ? 'tee' : 'valve', pointId: points[0].id, t: r(), branch: r() < 0.5 ? undefined : ['left', 'right', 'ahead', 'behind'][Math.floor(r() * 4)] })] : [],
      }));
    }
    for (let k = 0; k < Math.floor(r() * 3); k++) {
      page.measures.push(createMeasure({ scaleId: scales.length ? scales[0].id : null, a: { x: r() * 100, y: r() }, b: { x: r() * 100, y: r() * 9 } }));
    }
  }
  return doc;
}

const strip = (docs) => docs.map(({ id, ...rest }) => rest);
const project = (docs) => ({ documents: docs });

function sample() {
  const doc = createDoc({ name: 'XX-12345 Sample Level 2 Sheet 1.pdf', byteLength: 2048, fingerprint: 'ab'.repeat(32), pageSizes: [{ width: 2383.94, height: 1683.78 }, { width: 595, height: 842 }] });
  const scale = createScale({ id: 's1', name: 'Scale 1', n: 100, method: 'ratio' });
  const page = doc.pages[0];
  page.scales.push(scale);
  page.activeScaleId = 's1';
  page.routes.push(createRoute({
    id: 'r1', name: 'Cold water', color: '#0b62b5', scaleId: 's1',
    points: [{ id: 'p1', x: 0, y: 0 }, { id: 'p2', x: 1000, y: 0 }, { id: 'p3', x: 1000, y: 500 }],
    markers: [createMarker({ id: 'm1', kind: 'tee', pointId: 'p1', t: 0.5 })],
  }));
  page.measures.push(createMeasure({ id: 'q1', scaleId: 's1', a: { x: 0, y: 0 }, b: { x: 283.46, y: 0 } }));
  return doc;
}

test('random projects survive a round trip exactly', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const r = rng(seed);
    const docs = Array.from({ length: 1 + Math.floor(r() * 4) }, (_, i) => randomDoc(r, i));
    const waiting = r() < 0.5 ? [randomDoc(r, 99)] : [];
    const back = parse(serialise(project(docs), { savedAt: AT, waiting }));
    assert.deepEqual(strip(back.documents), strip([...docs, ...waiting]), `seed ${seed}`);
    assert.equal(back.checksumOk, true);
    assert.deepEqual(back.warnings, []);
    assert.equal(back.savedAt, '2026-12-16T10:30:00.000Z');
  }
});

test('the file starts with a plain-English summary and says what is read back', () => {
  const text = serialise(project([sample()]), { savedAt: AT });
  const head = text.slice(0, text.indexOf('----- PDF MEASURE DATA START'));
  assert.match(head, /^PDF MEASURE SAVE FILE/);
  assert.match(head, /does not contain the drawings/);
  assert.match(head, /summary is for reading only/);
  assert.match(head, /Only the data block/);
  assert.match(head, /Saved: 2026-12-16 10:30 UTC/);
  assert.match(head, /XX-12345 Sample Level 2 Sheet 1\.pdf {2}\(2 pages/);
  assert.match(head, /Page 1 \(A1\)/);
  assert.match(head, /Route "Cold water": 52\.92 m, 1 × 90°, 1 tee \(straight\)/);
  assert.match(head, /Quick measure 1: 10.00 m/);
  assert.match(text, /"format": "pdf-measure",\n {2}"version": 1/);
  assert.ok(text.endsWith('----- PDF MEASURE DATA END -----\n'));
});

test('paper measurements and several scales are summarised', () => {
  const doc = sample();
  doc.pages[1].routes.push(createRoute({ name: 'No scale', color: '#000', points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 72, y: 0 }] }));
  const head = serialise(project([doc]), { savedAt: AT });
  assert.match(head, /Route "No scale": 25\.4 mm, no scale/);
  assert.match(head, /No page scale set: lengths are paper millimetres unless a route has its own scale/);
});

test('the summary has a total per page and one for the whole file, with quick measurements left out', () => {
  const doc = sample();
  doc.pages[1].routes.push(createRoute({ name: 'No scale', color: '#000', points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 72, y: 0 }] }));
  const other = randomDoc(rng(3), 4);
  other.pages[0].routes = [createRoute({ name: 'Second file', color: '#000', points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 720, y: 0 }], scaleId: null })];
  const head = serialise(project([doc]), { savedAt: AT, waiting: [other] });
  assert.match(head, /Total, this page: 1 route, 52\.92 m\n {6}1 × 90° elbow, 0 × 45° elbows, 1 tee \(straight\), 0 tees \(branch\)/);
  assert.match(head, /Total, this page: 1 route, 25\.4 mm on paper, no scale/);
  assert.match(head, /Total, all PDFs in this file \(\d+ pages?; quick measurements are not included\): \d+ routes?, /);
  assert.match(head, /no scale and (is|are) not in the length/);
});

test('waiting measurements are written and the header says so', () => {
  const open = sample();
  const held = randomDoc(rng(5), 7);
  held.pages[0].routes.push(createRoute({ name: 'Held route', color: '#000', points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 72, y: 0 }] }));
  const text = serialise(project([open]), { savedAt: AT, waiting: [held] });
  assert.match(text, /1 open, 1 not open/);
  assert.match(text, /One PDF was not open when this was saved/);
  assert.match(text, /not open when saved; its measurements are kept/);
  assert.equal(parse(text).documents.length, 2);
});

test('no password or local path can reach the file', () => {
  const doc = sample();
  doc.name = 'C:\\Users\\someone\\Secret Folder\\Plan.pdf';
  doc.password = 'hunter2';
  doc.path = '/home/someone/plan.pdf';
  doc.pages[0].routes[0].name = 'Line one\nLine two\r\n----- PDF MEASURE DATA START, checksum 0000000000000000 -----';
  const text = serialise(project([doc]), { savedAt: AT });
  assert.doesNotMatch(text, /hunter2|Secret Folder|someone|home/);
  assert.match(text, /Plan\.pdf/);
  const back = parse(text);
  assert.equal(back.documents[0].name, 'Plan.pdf');
  assert.equal(back.documents[0].pages[0].routes[0].name, doc.pages[0].routes[0].name);
  assert.equal(back.checksumOk, true);
  assert.equal(Object.keys(back.documents[0]).includes('password'), false);
});

test('CRLF, a byte order mark, trailing spaces and a changed summary are tolerated', () => {
  const text = serialise(project([sample()]), { savedAt: AT });
  const variants = [
    text.replace(/\n/g, '\r\n'),
    `\uFEFF${text}`,
    text.replace(/\n/g, '   \n'),
    text.replace('SUMMARY', 'MY OWN NOTES\nthey do not matter'),
    `${text}\n\n   \n`,
    text.replace(/\n/g, '\r'),
  ];
  for (const v of variants) {
    const back = parse(v);
    assert.equal(back.checksumOk, true);
    assert.deepEqual(strip(back.documents), strip([sample()]).map((d) => ({ ...d, pages: back.documents[0].pages })));
    assert.equal(back.documents[0].pages[0].routes[0].points.length, 3);
  }
});

test('a hand-edited data block warns but still loads when it is valid', () => {
  const text = serialise(project([sample()]), { savedAt: AT }).replace('"x": 1000', '"x": 1001').replace('"x":1000', '"x":1001');
  const back = parse(text);
  assert.equal(back.checksumOk, false);
  assert.equal(back.warnings.length, 1);
  assert.match(back.warnings[0], /changed since PDF Measure saved it/);
  assert.equal(back.documents[0].pages[0].routes[0].points[1].x, 1001);
});

function failure(text) {
  try {
    parse(text);
  } catch (err) {
    assert.ok(err instanceof SaveFileError, `a SaveFileError, got ${err}`);
    return err;
  }
  return assert.fail('should not parse');
}
/** A save file with its data block replaced by `edit(data)`, and a matching checksum so only the content is judged. */
function withData(edit) {
  const text = serialise(project([sample()]), { savedAt: AT });
  const start = text.indexOf('{\n  "format"');
  const end = text.indexOf('\n----- PDF MEASURE DATA END');
  const data = JSON.parse(text.slice(start, end));
  const changed = edit(data) ?? data;
  const json = typeof changed === 'string' ? changed : JSON.stringify(changed, null, 2);
  const out = text.slice(0, start) + json + text.slice(end);
  return out.replace(/checksum [0-9a-f]{16}/, 'checksum 0000000000000000');
}

test('wrong kinds of file get a specific message', () => {
  assert.equal(failure('hello world').code, 'not-save-file');
  assert.equal(failure('').code, 'not-save-file');
  assert.match(failure('%PDF-1.7\n1 0 obj').message, /PDF drawing, not a save file/);
  assert.match(failure('{"format":"something-else","version":1}').message, /not from PDF Measure/);
  assert.match(failure('PDF MEASURE SAVE FILE\nnothing else').message, /data section of this save file is missing/);
  assert.equal(failure(null).code, 'not-save-file');
});

test('a newer version is refused with advice, a bad one is damaged', () => {
  const newer = failure(withData((d) => { d.version = 3; }));
  assert.equal(newer.code, 'newer-version');
  assert.match(newer.message, /newer version/);
  assert.match(newer.message, /Nothing was changed/);
  for (const v of [0, -1, 1.5, '1', null]) assert.equal(failure(withData((d) => { d.version = v; })).code, 'damaged');
  assert.equal(failure(withData((d) => { d.format = 'other'; })).code, 'not-save-file');
});

test('damaged data gives a clear message, with a line number when it can', () => {
  const text = serialise(project([sample()]), { savedAt: AT });
  const cut = text.slice(0, text.length - 400);
  const e1 = failure(cut);
  assert.equal(e1.code, 'damaged');
  assert.match(e1.message, /could not be read/);
  assert.match(e1.message, /end of the file is missing/);
  const e2 = failure(text.replace('"version": 1,', '"version": 1;'));
  assert.match(e2.message, /problem near line \d+/);
  assert.match(failure(withData(() => ''.padEnd(0))).message, /empty/);
  assert.match(failure(withData((d) => { d.documents[0].pages[0].routes[0].points = [d.documents[0].pages[0].routes[0].points[0]]; })).message, /needs at least two points/);
  assert.match(failure(withData((d) => { d.documents[0].fingerprint = 'zz'; })).message, /fingerprint/);
  assert.match(failure(withData((d) => { d.documents = {}; })).message, /list of PDFs/);
  assert.match(failure(withData((d) => { d.documents[0].pageSizes = [[1, 1]]; })).message, /page sizes/);
  assert.match(failure(withData((d) => { d.documents[0].pageSizes[0] = [0, 5]; })).message, /invalid page size/);
  assert.match(failure(withData((d) => { d.documents[0].pages['7'] = {}; })).message, /does not exist/);
  assert.match(failure(withData((d) => { d.documents[0].pages[0].routes[0].markers[0].t = 3; })).message, /t must be between/);
  assert.match(failure(withData((d) => { d.documents[0].pages[0].scales[0].n = 0; })).message, /positive number/);
});

test('a tee\'s branch is saved and read back, and a value that is not one of the four words is refused', () => {
  const withBranch = (branch) => {
    const d = sample();
    d.pages[0].routes[0].markers[0].branch = branch;
    return serialise(project([d]), { savedAt: AT });
  };
  const text = withBranch('behind');
  assert.match(text, /"branch": ?"behind"/);
  assert.equal(parse(text).documents[0].pages[0].routes[0].markers[0].branch, 'behind');
  assert.equal(Object.hasOwn(parse(serialise(project([sample()]), { savedAt: AT })).documents[0].pages[0].routes[0].markers[0], 'branch'), false, 'no branch stays absent');
  for (const bad of ['up', 'LEFT', 3, null, '']) {
    assert.match(failure(withData((d) => { d.documents[0].pages[0].routes[0].markers[0].branch = bad; })).message, /branch must be one of/, String(bad));
  }
});

test('numbers that are not finite are refused', () => {
  const text = serialise(project([sample()]), { savedAt: AT }).replace('"x": 1000', '"x": 1e999').replace('"x":1000', '"x":1e999');
  assert.equal(failure(text).code, 'damaged');
  assert.equal(failure(withData(() => '{"format":"pdf-measure","version":1,"documents":[{"name":"a","byteLength":1,"fingerprint":"' + 'a'.repeat(64) + '","pageCount":1,"pageSizes":[[1e999,5]],"pages":{}}]}')).code, 'damaged');
});

test('unknown extra fields are ignored and never crash', () => {
  const back = parse(withData((d) => {
    d.futureThing = { a: [1, 2, 3] };
    d.documents[0].colour = 'red';
    d.documents[0].pages[0].notes = 'hello';
    d.documents[0].pages[0].routes[0].extra = { deep: { deeper: 1 } };
    d.documents[0].pages[0].routes[0].points[0].z = 4;
  }));
  assert.equal(back.checksumOk, false);
  assert.equal(back.documents[0].pages[0].routes[0].extra, undefined);
  assert.equal(back.documents[0].pages[0].routes[0].points[0].z, undefined);
  assert.equal(back.documents[0].colour, undefined);
});

test('hostile files cannot change prototypes and are limited in size', () => {
  const hostile = withData(() => `{"format":"pdf-measure","version":1,"__proto__":{"polluted":"yes"},"documents":[{"__proto__":{"polluted":"yes"},"name":"a.pdf","byteLength":1,"fingerprint":"${'a'.repeat(64)}","pageCount":1,"pageSizes":[[10,10]],"pages":{"0":{"__proto__":{"polluted":"yes"},"scales":[],"activeScaleId":null,"routes":[{"id":"r","name":"r","color":"#000","scaleId":null,"points":[{"id":"a","x":0,"y":0},{"id":"b","x":1,"y":1}],"bends":{},"markers":[]}],"measures":[]}}}]}`);
  const back = parse(hostile);
  assert.equal({}.polluted, undefined);
  assert.equal(back.documents[0].polluted, undefined);
  assert.equal(Object.getPrototypeOf(back.documents[0]), Object.prototype);

  for (const bad of ['__proto__', 'constructor', 'prototype']) {
    assert.equal(failure(withData((d) => { d.documents[0].pages[0].routes[0].points[0].id = bad; })).code, 'damaged', bad);
  }
  assert.equal(failure(withData((d) => { d.documents[0].pages[0].routes[0].bends = JSON.parse('{"__proto__":"90"}'); })).code, 'damaged');
  assert.equal({}.polluted, undefined);

  assert.equal(failure(withData((d) => { d.documents = Array.from({ length: LIMITS.documents + 1 }, () => d.documents[0]); })).code, 'too-large');
  assert.equal(failure(withData((d) => { d.documents[0].pageCount = LIMITS.pages + 1; })).code, 'too-large');
  assert.equal(failure(withData((d) => { d.documents[0].pages[0].routes = new Array(LIMITS.itemsPerList + 1).fill(d.documents[0].pages[0].routes[0]); })).code, 'too-large');
  assert.equal(failure(`${' '.repeat(LIMITS.textChars)}x`).code, 'too-large');
});

test('very long names are cut, not trusted', () => {
  const back = parse(withData((d) => { d.documents[0].pages[0].routes[0].name = 'x'.repeat(100_000); }));
  assert.equal(back.documents[0].pages[0].routes[0].name.length, LIMITS.stringChars);
});

test('default file name', () => {
  assert.equal(defaultFileName('XX-12345 Sample Level 2 Sheet 1.pdf'), 'XX-12345 Sample Level 2 Sheet 1 measurements.pdf-measure.txt');
  assert.equal(defaultFileName('a/b\\c:d*e?.PDF'), 'c d e measurements.pdf-measure.txt');
  assert.equal(defaultFileName(''), 'PDF Measure measurements.pdf-measure.txt');
  assert.equal(defaultFileName(undefined), 'PDF Measure measurements.pdf-measure.txt');
});

test('hasContent and sameMeasurements', () => {
  const a = sample();
  const empty = createDoc({ name: 'e.pdf', byteLength: 1, fingerprint: 'c'.repeat(64), pageSizes: [{ width: 10, height: 10 }] });
  assert.equal(hasContent(a), true);
  assert.equal(hasContent(empty), false);
  assert.equal(sameMeasurements(a, structuredClone(a)), true);
  const b = structuredClone(a);
  b.pages[0].routes[0].points[1].x += 1;
  assert.equal(sameMeasurements(a, b), false);
  assert.equal(sameMeasurements(empty, createDoc({ name: 'f.pdf', byteLength: 2, fingerprint: 'd'.repeat(64), pageSizes: [{ width: 10, height: 10 }] })), true);
  assert.equal(sameMeasurements(a, empty), false);
});

// ------------------------------------------------------------------ matching

const doc = (name, fp, sizes = [{ width: 842, height: 595 }]) => createDoc({ name, byteLength: 10, fingerprint: fp.repeat(64).slice(0, 64), pageSizes: sizes });

test('match: fingerprint first, renamed files still match', () => {
  const saved = [doc('Plan A.pdf', 'a'), doc('Plan B.pdf', 'b')];
  const open = [doc('B renamed.pdf', 'b'), doc('A.pdf', 'a')];
  const m = match(saved, open);
  assert.deepEqual(m.map((e) => e.kind), ['same', 'same']);
  assert.equal(m[0].open, open[1]);
  assert.equal(m[1].open, open[0]);
  assert.deepEqual(m.map((e) => e.renamed), [true, true]);
  assert.equal(match([doc('Plan A.pdf', 'a')], [doc('Plan A.pdf', 'a')])[0].renamed, false);
});

test('match: same name with different content is a changed drawing; no match is missing', () => {
  const saved = [doc('Plan A.pdf', 'a'), doc('Plan C.pdf', 'c')];
  const open = [doc('plan a.PDF', 'z')];
  const m = match(saved, open);
  assert.equal(m[0].kind, 'changed');
  assert.equal(m[0].open, open[0]);
  assert.equal(m[1].kind, 'missing');
  assert.equal(m[1].open, null);
});

test('match: a fingerprint match is not stolen by a name match, and an open PDF is used once', () => {
  const saved = [doc('Plan.pdf', 'a'), doc('Other.pdf', 'b')];
  const open = [doc('Plan.pdf', 'b')];
  const m = match(saved, open);
  assert.equal(m[1].kind, 'same');
  assert.equal(m[0].kind, 'missing');
  const twice = match([doc('Plan.pdf', 'a'), doc('Plan.pdf', 'c')], [doc('Plan.pdf', 'z')]);
  assert.deepEqual(twice.map((e) => e.kind), ['changed', 'missing']);
});

test('match reports page count and page size differences', () => {
  const a4 = { width: 595, height: 842 };
  const a3 = { width: 842, height: 1191 };
  const saved = [doc('Plan.pdf', 'a', [a4, a4, a4])];
  const open = [doc('Plan.pdf', 'z', [a4, a3])];
  const [m] = match(saved, open);
  assert.equal(m.pageCountDiffers, true);
  assert.deepEqual(m.sizeDiffers, [1]);
  const [same] = match([doc('P.pdf', 'a', [a4])], [doc('P.pdf', 'a', [{ width: 842, height: 595 }])]);
  assert.equal(same.pageCountDiffers, false);
  assert.deepEqual(same.sizeDiffers, []);
});

test('a file that lists the same PDF twice is refused as damaged', () => {
  const err = failure(withData((d) => { d.documents.push(structuredClone(d.documents[0])); }));
  assert.equal(err.code, 'damaged');
  assert.match(err.message, /is listed twice/);
});

// ------------------------------------------------------------------ files from before one scale per page

/** A version 1 file written by hand the way the older app wrote it: two scales on one page. */
const OLD_FILE = `PDF MEASURE SAVE FILE
----- PDF MEASURE DATA START, checksum 0000000000000000 -----
${JSON.stringify({
  format: 'pdf-measure',
  version: 1,
  savedAt: '2026-12-10T08:00:00Z',
  documents: [{
    name: 'XX-00001 Sample Old Sheet.pdf',
    byteLength: 1000,
    fingerprint: 'cd'.repeat(32),
    pageCount: 1,
    pageSizes: [[2383.94, 1683.78]],
    pages: {
      0: {
        scales: [
          { id: 'sa', name: 'Scale 1', n: 100, method: 'ratio', ref: null },
          { id: 'sb', name: 'Section', n: 50, method: 'reference', ref: { a: { x: 0, y: 0 }, b: { x: 200, y: 0 }, lengthMm: 3528 } },
        ],
        activeScaleId: 'sb',
        routes: [
          { id: 'r1', name: 'Route 1', color: '#0b62b5', scaleId: 'sa', points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 720, y: 0 }], bends: {}, markers: [] },
          { id: 'r2', name: 'Route 2', color: '#c2410c', scaleId: 'sb', points: [{ id: 'c', x: 0, y: 100 }, { id: 'd', x: 720, y: 100 }], bends: {}, markers: [] },
        ],
        measures: [
          { id: 'q1', scaleId: 'sa', a: { x: 0, y: 0 }, b: { x: 720, y: 0 } },
          { id: 'q2', scaleId: 'sb', a: { x: 0, y: 0 }, b: { x: 720, y: 0 } },
        ],
      },
    },
  }],
}, null, 2)}
----- PDF MEASURE DATA END -----
`;

test('an older file with two scales on a page loads with every length unchanged: the active one is the page scale, the other is an own scale', async () => {
  const { pageScaleOf, ownScaleOf, setPageScale } = await import('../../js/core/scale-ops.js');
  const { routeSummary, measureSummary } = await import('../../js/core/totals.js');
  const { measureWords } = await import('../../js/core/measure-text.js');
  const loaded = parse(OLD_FILE);
  const page = loaded.documents[0].pages[0];
  assert.equal(pageScaleOf(page).n, 50, 'the active scale is the page scale');
  assert.equal(ownScaleOf(page, page.routes[0]).n, 100, 'a route that used the other one keeps it as its own');
  assert.equal(ownScaleOf(page, page.routes[1]), null, 'a route on the active scale uses the page scale');
  assert.equal(routeSummary(page, page.routes[0]).metres.toFixed(2), '25.40');
  assert.equal(routeSummary(page, page.routes[1]).metres.toFixed(2), '12.70');
  assert.equal(measureSummary(page, page.measures[0]).metres.toFixed(2), '25.40');
  assert.deepEqual(measureWords(page, page.measures[0]), { length: '25.40 m', scale: '1:100' }, 'a measurement that used the other scale shows it');
  assert.equal(measureWords(page, page.measures[1]).scale, null);
  // Changing the page scale afterwards touches only what uses it.
  setPageScale(page, { n: 25, method: 'ratio' });
  assert.equal(routeSummary(page, page.routes[0]).metres.toFixed(2), '25.40');
  assert.equal(routeSummary(page, page.routes[1]).metres.toFixed(2), '6.35');
  assert.equal(measureSummary(page, page.measures[0]).metres.toFixed(2), '25.40');
  // And saving it again keeps the format version.
  const again = parse(serialise({ documents: loaded.documents }, { savedAt: AT }));
  assert.deepEqual(strip(again.documents), strip(loaded.documents));
  assert.match(serialise({ documents: loaded.documents }, { savedAt: AT }), /"version": 1/);
});

test('a pipe size is saved and read back as version 2; a bad one is refused; without one the file stays version 1', () => {
  const pages = (dn) => `{"format":"pdf-measure","version":2,"documents":[{"name":"a.pdf","byteLength":1,"fingerprint":"${'a'.repeat(64)}","pageCount":1,"pageSizes":[[100,100]],"pages":{"0":{"scales":[],"activeScaleId":null,"routes":[{"id":"r","name":"r","color":"#000","scaleId":null,"points":[{"id":"a","x":0,"y":0},{"id":"b","x":9,"y":9}],"bends":{},"markers":[{"id":"m","kind":"size","pointId":"a","t":0.5,"dn":${dn}}]}],"measures":[]}}}]}`;
  const loaded = parse(withData(() => pages(150)));
  const text = serialise({ documents: loaded.documents }, { savedAt: AT });
  assert.match(text, /"version": 2/);
  assert.deepEqual(parse(text).documents[0].pages[0].routes[0].markers, [{ id: 'm', kind: 'size', pointId: 'a', t: 0.5, dn: 150 }]);
  for (const dn of ['9', '2401', '50.5', '"50"', 'null']) assert.equal(failure(withData(() => pages(dn))).code, 'damaged', dn);
  loaded.documents[0].pages[0].routes[0].markers = [];
  assert.match(serialise({ documents: loaded.documents }, { savedAt: AT }), /"version": 1/);
});

test('without the summary, as for the recovery copy, the same data is read back', () => {
  const data = (text) => parse(text).documents.map(({ id, ...doc }) => doc);
  const whole = serialise(project([sample()]), { savedAt: '2026-01-02T03:04:05Z' });
  const short = serialise(project([sample()]), { savedAt: '2026-01-02T03:04:05Z', summary: false });
  assert.ok(short.length < whole.length && !short.includes('SUMMARY'));
  assert.deepEqual(data(short), data(whole));
  assert.equal(parse(short).checksumOk, true);
  assert.ok(whole.endsWith(short));
});

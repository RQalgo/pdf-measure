import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dist, MM_PER_PT } from '../fixtures/geometry.mjs';
import { generate } from '../fixtures/make.mjs';
import { FIXTURES, pageSize, pageToUser } from '../fixtures/manifest.mjs';

const pages = Object.entries(FIXTURES).flatMap(([name, f]) => f.pages.map((page, i) => ({ name: `${name} page ${i + 1}`, page })));
const lengthM = (points, n) => points.slice(1).reduce((sum, p, i) => sum + dist(points[i], p), 0) * MM_PER_PT * n / 1000;

test('the manifest covers every kind of drawing that was asked for', () => {
  assert.deepEqual(Object.keys(FIXTURES).sort(), [
    'a0-dense', 'a1-landscape-1-100', 'a3-portrait-single-line', 'a4-rotated-90', 'curves-and-transforms',
    'dashed-pipes', 'double-no-centreline', 'mixed-sizes', 'negative-origin', 'password-protected', 'pipe-sizes', 'scan', 'userunit',
  ]);
  assert.equal(FIXTURES['mixed-sizes'].pages.length, 3);
  assert.deepEqual(FIXTURES['a0-dense'].pages[0].regions.map((r) => r.n), [200, 75]);
  assert.equal(FIXTURES['a0-dense'].pages[0].hatch.lineCount, 300000);
});

test('page sizes follow rotation, crop box and UserUnit', () => {
  const size = (name, i = 0) => FIXTURES[name].pages[i];
  assert.deepEqual([size('a4-rotated-90').width, size('a4-rotated-90').height], [841.89, 595.28]);
  assert.deepEqual([size('negative-origin').width, size('negative-origin').height], [842, 595]);
  assert.deepEqual([size('userunit').width, size('userunit').height], [1190.56, 1683.78]);
  assert.deepEqual([size('mixed-sizes', 2).width, size('mixed-sizes', 2).height], [1190.55, 841.89]);
  assert.deepEqual(pageSize(size('mixed-sizes', 0).box), { width: 595.28, height: 841.89 });
});

test('page-to-user matrices map the top left of the displayed page to the right corner of the box', () => {
  const corner = (b) => {
    const m = pageToUser(b);
    return [m[4], m[5]].map((v) => Math.round(v * 100) / 100);
  };
  const box = (name, i = 0) => FIXTURES[name].pages[i].box;
  assert.deepEqual(corner(box('a1-landscape-1-100')), [0, 1683.78]); // top left of an upright page
  assert.deepEqual(corner(box('a4-rotated-90')), [0, 0]); // /Rotate 90: the displayed top left is the box's bottom left
  assert.deepEqual(corner(box('negative-origin')), [-250, 445]); // crop box origin, not media box
  const m = pageToUser(box('userunit'));
  assert.equal(m[0], 0.5); // one page point is half a user unit
});

for (const { name, page } of pages) {
  test(`${name}: routes, dimensions and points agree with the printed scale`, () => {
    for (const r of page.routes) {
      const tolerance = r.curved ? 0.002 : 0.0005;
      assert.ok(Math.abs(lengthM(r.points, r.n) / r.lengthM - 1) < tolerance, `${r.name}: ${lengthM(r.points, r.n)} vs ${r.lengthM}`);
      assert.ok(r.points.length >= 2 && r.lengthM > 0);
    }
    for (const d of page.dimensions) {
      assert.ok(Math.abs(((dist(d.a, d.b) * MM_PER_PT * d.n) / d.realMm) - 1) < 0.001, `${d.id}`);
    }
    for (const p of [...page.knownPoints, ...page.routes.flatMap((r) => r.points), ...page.dimensions.flatMap((d) => [d.a, d.b, d.dimA, d.dimB])]) {
      assert.ok(p.x >= 0 && p.y >= 0 && p.x <= page.width && p.y <= page.height, `(${p.x}, ${p.y}) is on the page`);
    }
    for (const r of page.regions) assert.ok(r.n > 0 && r.xs.length > 1 && r.ys.length > 1);
  });
}

test('generation is deterministic, quick, and writes real PDFs', async () => {
  const names = ['a1-landscape-1-100', 'curves-and-transforms', 'negative-origin', 'scan'];
  const dir = mkdtempSync(join(tmpdir(), 'pdfm-test-'));
  try {
    const hash = (file) => createHash('sha256').update(readFileSync(join(dir, file))).digest('hex');
    const t0 = Date.now();
    const files = await generate(names, { outDir: dir });
    assert.ok(Date.now() - t0 < 10_000);
    const first = files.map(hash);
    for (const f of files) assert.equal(readFileSync(join(dir, f)).subarray(0, 5).toString(), '%PDF-');
    await generate(names, { outDir: dir });
    assert.deepEqual(files.map(hash), first);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

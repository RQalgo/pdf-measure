import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createViewport } from '../../js/view/viewport.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not close to ${b}`);
const make = (stage = [1000, 700], page = [842, 595]) => {
  const v = createViewport();
  v.setStageSize(...stage);
  v.setPage(...page);
  return v;
};

test('fit shows the whole page centred inside the stage', () => {
  const v = make();
  const tl = v.toScreen({ x: 0, y: 0 });
  const br = v.toScreen({ x: 842, y: 595 });
  assert.ok(tl.x >= 0 && tl.y >= 0 && br.x <= 1000 && br.y <= 700);
  close(tl.x, 1000 - br.x); // centred both ways
  close(tl.y, 700 - br.y);
  assert.equal(v.isFitted, true);
});

test('toPage and toScreen are inverses at any zoom and pan', () => {
  const v = make();
  v.zoomAt({ x: 300, y: 200 }, 3.7);
  v.panBy(-120, 45);
  for (const p of [{ x: 0, y: 0 }, { x: 842, y: 595 }, { x: 123.456, y: 78.9 }, { x: -50, y: 900 }]) {
    const back = v.toPage(v.toScreen(p));
    close(back.x, p.x, 1e-9);
    close(back.y, p.y, 1e-9);
  }
});

test('zoomAt keeps the page point under the cursor still', () => {
  const v = make();
  const cursor = { x: 420, y: 310 };
  const before = v.toPage(cursor);
  assert.equal(v.zoomAt(cursor, 2), true);
  const after = v.toPage(cursor);
  close(after.x, before.x, 1e-9);
  close(after.y, before.y, 1e-9);
  assert.equal(v.isFitted, false);
});

test('zoom is clamped, and reports no change at the limit', () => {
  const v = make();
  for (let i = 0; i < 40; i++) v.zoomAt({ x: 500, y: 350 }, 2);
  close(v.scale, v.maxScale, 1e-9);
  assert.equal(v.zoomAt({ x: 500, y: 350 }, 2), false);
  for (let i = 0; i < 80; i++) v.zoomAt({ x: 500, y: 350 }, 0.5);
  close(v.scale, v.minScale, 1e-9);
  assert.equal(v.zoomAt({ x: 500, y: 350 }, 0.5), false);
});

test('zoom limits depend on the page size', () => {
  const a4 = make([1000, 700], [595, 842]);
  const a0 = make([1000, 700], [2384, 3370]);
  assert.ok(a0.minScale < a4.minScale);
  assert.ok(a0.maxScale < a4.maxScale);
  // never zoom out past a quarter of fit, and always reach a useful close-up
  close(a4.minScale, a4.fitScale * 0.25);
  assert.ok(a0.maxScale >= 16);
  assert.ok(a4.maxScale <= 128);
  // a tiny page still has a sensible range
  const tiny = make([1000, 700], [20, 20]);
  assert.ok(tiny.maxScale <= 128 && tiny.minScale < tiny.maxScale);
});

test('panning cannot lose the page: part of it always stays on screen', () => {
  const v = make();
  v.panBy(1e6, 1e6);
  let tl = v.toScreen({ x: 0, y: 0 });
  assert.ok(tl.x < 1000 && tl.y < 700);
  v.panBy(-1e7, -1e7);
  const br = v.toScreen({ x: 842, y: 595 });
  assert.ok(br.x > 0 && br.y > 0);
});

test('panBy moves by the given pixels and reports no change when clamped', () => {
  const v = make();
  v.zoomAt({ x: 500, y: 350 }, 4);
  const a = v.toScreen({ x: 100, y: 100 });
  assert.equal(v.panBy(30, -20), true);
  const b = v.toScreen({ x: 100, y: 100 });
  close(b.x - a.x, 30);
  close(b.y - a.y, -20);
  v.panBy(1e7, 1e7);
  assert.equal(v.panBy(10, 10), false);
});

test('a resize keeps a fitted page fitted, and keeps the centre of a zoomed view', () => {
  const v = make();
  v.setStageSize(1400, 900);
  assert.equal(v.isFitted, true);
  const c = v.toScreen({ x: 421, y: 297.5 });
  close(c.x, 700, 1e-6);
  close(c.y, 450, 1e-6);

  v.zoomAt({ x: 700, y: 450 }, 5);
  const centre = v.toPage({ x: 700, y: 450 });
  v.setStageSize(1000, 700);
  const after = v.toPage({ x: 500, y: 350 });
  close(after.x, centre.x, 1e-6);
  close(after.y, centre.y, 1e-6);
  assert.equal(v.isFitted, false);
});

test('fitRect zooms to a region and centres it', () => {
  const v = make();
  v.fitRect({ x: 100, y: 100, width: 200, height: 100 });
  const c = v.toScreen({ x: 200, y: 150 });
  close(c.x, 500, 1e-6);
  close(c.y, 350, 1e-6);
  const tl = v.toScreen({ x: 100, y: 100 });
  const br = v.toScreen({ x: 300, y: 200 });
  assert.ok(tl.x >= 0 && br.x <= 1000 && tl.y >= 0 && br.y <= 700);
  v.fit();
  assert.equal(v.isFitted, true);
});

test('fitRect ignores empty rectangles', () => {
  const v = make();
  const s = v.scale;
  v.fitRect({ x: 0, y: 0, width: 0, height: 10 });
  assert.equal(v.scale, s);
});

test('visibleRect is the stage in page space', () => {
  const v = make();
  v.zoomAt({ x: 250, y: 100 }, 3);
  const r = v.visibleRect();
  const tl = v.toPage({ x: 0, y: 0 });
  const br = v.toPage({ x: 1000, y: 700 });
  close(r.x, tl.x); close(r.y, tl.y);
  close(r.x + r.width, br.x); close(r.y + r.height, br.y);
});

test('change event fires with the new state, and unsubscribe works', () => {
  const v = make();
  const seen = [];
  const off = v.on('change', (e) => seen.push(e));
  v.zoomAt({ x: 0, y: 0 }, 2);
  v.panBy(5, 5);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].reason, 'zoom');
  assert.equal(seen[1].reason, 'pan');
  close(seen[1].tx, v.tx);
  off();
  v.panBy(5, 5);
  assert.equal(seen.length, 2);
});

test('works before the stage has a size, and with a zero-size stage', () => {
  const v = createViewport();
  v.setPage(500, 500);
  assert.equal(v.scale, 1);
  v.setStageSize(0, 0);
  assert.ok(Number.isFinite(v.scale));
  v.setStageSize(800, 600);
  assert.ok(v.scale > 0 && v.scale < 2);
  const p = v.toPage(v.toScreen({ x: 10, y: 10 }));
  close(p.x, 10);
});

test('page with a different size refits', () => {
  const v = make();
  v.zoomAt({ x: 100, y: 100 }, 3);
  v.setPage(2384, 3370);
  assert.equal(v.isFitted, true);
  const br = v.toScreen({ x: 2384, y: 3370 });
  assert.ok(br.x <= 1000 && br.y <= 700);
});

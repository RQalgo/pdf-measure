import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CANVAS_AREA, MAX_CANVAS_SIDE, baseSize, canvasDensity, chooseDetailRegion, cullBounds, detailServes,
} from '../../js/view/regions.js';

const view = (over = {}) => ({ stageW: 1000, stageH: 700, tx: 0, ty: 0, scale: 1, pixelRatio: 1, pageW: 3000, pageH: 2000, ...over });
const area = (r) => r.width * r.height;

test('base picture: moderate size, page proportions, within its limits', () => {
  for (const [w, h] of [[3370, 2384], [595, 842], [842, 595], [100000, 100], [20, 20]]) {
    const b = baseSize(w, h);
    assert.ok(b.width <= 2049 && b.height <= 2049 && b.width * b.height <= 4e6 + 4100, `${w}x${h} gives ${b.width}x${b.height}`);
    if (Math.min(w, h) > 500) assert.ok(Math.abs(b.width / b.height - w / h) / (w / h) < 0.01);
    assert.ok(b.scale > 0);
  }
  assert.equal(baseSize(3000, 1000).width, 2048);
});

test('canvas density is 1 when it fits and drops to stay under the area and side caps', () => {
  assert.equal(canvasDensity(2000, 1000), 1);
  const d = canvasDensity(6000, 4000);
  assert.ok(d < 1 && 6000 * 4000 * d * d <= MAX_CANVAS_AREA * 1.0001);
  const e = canvasDensity(20000, 100);
  assert.ok(e < 1 && 20000 * e <= MAX_CANVAS_SIDE * 1.0001);
});

test('detail region: the view plus a margin, on whole device pixels, cut to the page', () => {
  const r = chooseDetailRegion(view({ tx: -500, ty: -400 }));
  for (const k of ['x0', 'y0', 'x1', 'y1']) assert.equal(r[k], Math.round(r[k]));
  assert.ok(r.x0 <= 0 && r.y0 <= 0 && r.x1 >= 1000 && r.y1 >= 700, 'covers the view');
  assert.ok(r.x0 >= -500 && r.x1 <= 1500, 'margin is half the view at most');
  assert.equal(r.width, r.x1 - r.x0);
  assert.equal(r.density, 1);
  // the rectangle in page points matches the device box
  assert.ok(Math.abs(r.rect.x - (r.x0 + 500)) < 1e-9 && Math.abs(r.rect.width - r.width) < 1e-9);
  // never past the page
  const edge = chooseDetailRegion(view({ tx: -100, ty: -100 }));
  assert.ok(edge.rect.x >= 0 && edge.rect.y >= 0);
  const far = chooseDetailRegion(view({ tx: -2900, ty: -1900 }));
  assert.ok(far.rect.x + far.rect.width <= 3000 + 1e-9 && far.rect.y + far.rect.height <= 2000 + 1e-9);
});

test('detail region respects pixel ratio: device pixels, but page points stay the same', () => {
  const a = chooseDetailRegion(view({ tx: -500, ty: -400 }));
  const b = chooseDetailRegion(view({ tx: -500, ty: -400, pixelRatio: 2 }));
  assert.ok(b.width > a.width * 1.9 && b.width < a.width * 2.1);
  assert.ok(Math.abs(b.rect.width - a.rect.width) < 1.5);
});

test('detail region never exceeds the canvas caps, whatever the screen', () => {
  const screens = [
    view({ stageW: 1920, stageH: 1080, pixelRatio: 2, tx: -3000, ty: -2000, scale: 4, pageW: 5000, pageH: 4000 }),
    view({ stageW: 3840, stageH: 2160, pixelRatio: 2, tx: -3000, ty: -2000, scale: 4, pageW: 5000, pageH: 4000 }), // view alone is 33 MP
    view({ stageW: 8000, stageH: 300, pixelRatio: 2, tx: -3000, ty: -200, scale: 6, pageW: 5000, pageH: 4000 }),
  ];
  for (const v of screens) {
    const r = chooseDetailRegion(v);
    assert.ok(area(r) <= MAX_CANVAS_AREA, `area ${area(r)}`);
    assert.ok(r.width <= MAX_CANVAS_SIDE && r.height <= MAX_CANVAS_SIDE);
  }
  const big = chooseDetailRegion(screens[1]);
  assert.ok(big.density < 1, 'a screen bigger than the cap is drawn at lower density');
  assert.equal(chooseDetailRegion(screens[0]).density, 1);
  assert.ok(chooseDetailRegion(screens[0]).margin < 0.5, 'margin shrinks before the density does');
});

test('detail region: nothing to draw when no page is in view', () => {
  assert.equal(chooseDetailRegion(view({ tx: 5000 })), null);
});

const serves = (d, v) => detailServes(d, { scale: v.scale, pixelRatio: v.pixelRatio, visible: { x: -v.tx / v.scale, y: -v.ty / v.scale, width: v.stageW / v.scale, height: v.stageH / v.scale }, pageW: v.pageW, pageH: v.pageH });
const detailFor = (v) => { const r = chooseDetailRegion(v); return { rect: r.rect, scale: v.scale, pixelRatio: v.pixelRatio }; };

test('a sharp picture serves panning inside its margin, and nothing else', () => {
  const v0 = view({ tx: -1000, ty: -800, scale: 2 });
  const d = detailFor(v0);
  assert.equal(serves(d, v0), true);
  assert.equal(serves(d, { ...v0, tx: v0.tx + 300, ty: v0.ty - 200 }), true, 'inside the margin');
  assert.equal(serves(d, { ...v0, tx: v0.tx + 400 }), true, 'just inside');
  assert.equal(serves(d, { ...v0, tx: v0.tx + 600 }), false, 'moved past the margin');
  assert.equal(serves(d, { ...v0, scale: 2.01, tx: v0.tx, ty: v0.ty }), false, 'zoom changed');
  assert.equal(serves(d, { ...v0, pixelRatio: 2 }), false, 'pixel ratio changed');
  assert.equal(serves(null, v0), false);
});

test('the page edge does not count as uncovered', () => {
  const v = view({ tx: 40, ty: 30, scale: 0.25, pageW: 3000, pageH: 2000 }); // whole page visible
  assert.equal(serves(detailFor(v), v), true);
  assert.equal(serves(detailFor(view({ scale: 0.2, tx: 100, ty: 100 })), view({ scale: 0.2, tx: 90, ty: 120 })), true);
});

test('cull bounds are the canvas rectangle as page fractions, grown by the padding', () => {
  const b = cullBounds({ x: 100, y: 50, width: 200, height: 100 }, 1000, 500, 10);
  assert.deepEqual(b, { minX: 0.09, minY: 0.08, maxX: 0.31, maxY: 0.32 });
});

test('detail region sits on whole screen pixels when the stage starts between two', () => {
  for (const originX of [0, 0.25, 0.5, 0.8]) {
    const r = chooseDetailRegion(view({ tx: -500.3, ty: -400.7, pixelRatio: 1.25, originX, originY: originX / 2 }));
    for (const [k, o] of [['x0', originX], ['x1', originX], ['y0', originX / 2], ['y1', originX / 2]]) {
      assert.ok(Math.abs(r[k] + o - Math.round(r[k] + o)) < 1e-9, `${k} ${r[k]} with origin ${o}`);
    }
    assert.equal(r.width, r.x1 - r.x0);
  }
});

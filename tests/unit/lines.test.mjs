import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { OP, interpret, thinBoxCentreline } from '../../js/pdf/lines.js';
import { cleanSegments, dedupe, mergeDashes } from '../../js/pdf/lines-clean.js';

const rows = (f32) => Array.from({ length: f32.length / 4 }, (_, i) => Array.from(f32.subarray(4 * i, 4 * i + 4)).map((v) => +v.toFixed(3)));
const sorted = (list) => list.map((r) => (r[0] > r[2] || (r[0] === r[2] && r[1] > r[3]) ? [r[2], r[3], r[0], r[1]] : r)).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);

// PDF.js path data codes, as in lines.js
const M = (x, y) => [0, x, y], L = (x, y) => [1, x, y], C = (...v) => [2, ...v], Z = [4];
const path = (op, ...parts) => [OP.constructPath, [op, [Float32Array.from(parts.flat())], null]];
const run = (ops, view = {}) => interpret(
  { fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => o[1]) },
  { transform: [1, 0, 0, 1, 0, 0], width: 1000, height: 1000, ...view },
);

describe('interpret', () => {
  test('stroked polyline gives its edges; a closed one gives the closing edge too', async () => {
    const open = await run([path(OP.stroke, M(10, 10), L(100, 10), L(100, 50))]);
    assert.deepEqual(rows(open), [[10, 10, 100, 10], [100, 10, 100, 50]]);
    const closed = await run([path(OP.stroke, M(10, 10), L(100, 10), L(100, 50), Z)]);
    assert.equal(closed.length / 4, 3);
    const closeStroke = await run([path(OP.closeStroke, M(10, 10), L(100, 10), L(100, 50))]);
    assert.equal(closeStroke.length / 4, 3);
  });

  test('the viewport matrix and cm, save and restore are applied in order', async () => {
    const ops = [
      [OP.save, null],
      [OP.transform, [2, 0, 0, 2, 5, 5]],
      path(OP.stroke, M(0, 0), L(10, 0)),
      [OP.restore, null],
      path(OP.stroke, M(0, 0), L(10, 0)),
    ];
    // viewport flips y: page y = 600 - user y
    const out = await run(ops, { transform: [1, 0, 0, -1, 0, 600] });
    assert.deepEqual(rows(out), [[5, 595, 25, 595], [0, 600, 10, 600]]);
  });

  test('nested cm multiplies the way PDF does (the later matrix is applied first)', async () => {
    const ops = [
      [OP.transform, [1, 0, 0, 1, 100, 0]],
      [OP.transform, [2, 0, 0, 2, 0, 0]],
      path(OP.stroke, M(1, 1), L(11, 1)),
    ];
    assert.deepEqual(rows(await run(ops)), [[102, 2, 122, 2]]);
  });

  test('form XObject matrix applies inside and is undone after', async () => {
    const ops = [
      [OP.paintFormXObjectBegin, [[0, 1, -1, 0, 0, 0], [0, 0, 10, 10]]],
      path(OP.stroke, M(0, 0), L(10, 0)),
      [OP.paintFormXObjectEnd, null],
      path(OP.stroke, M(0, 0), L(10, 0)),
    ];
    assert.deepEqual(rows(await run(ops)), [[0, 0, 0, 10], [0, 0, 10, 0]]);
  });

  test('with looks: colour, weight, dash pattern and the shape each segment belongs to; the segments are the same', async () => {
    const ops = [
      [OP.setStrokeRGBColor, ['#0050D0']],
      [OP.setLineWidth, [2]],
      [OP.save, null],
      [OP.transform, [0.5, 0, 0, 0.5, 0, 0]],
      [OP.setDash, [[6, 3], 0]],
      path(OP.stroke, M(0, 0), L(100, 0), L(100, 40), M(0, 80), L(100, 80)),
      [OP.restore, null],
      path(OP.stroke, M(0, 100), L(100, 100)),
      [OP.setGState, [[['LW', 0.7], ['D', [[4, 2], 0]]]]],
      path(OP.stroke, M(0, 110), L(100, 110)),
      [OP.setFillRGBColor, ['#c00000']],
      path(OP.fill, M(0, 200), L(100, 200), L(100, 201), L(0, 201), Z),
      path(OP.fill, M(0, 300), L(50, 300), L(50, 350), Z),
      [OP.setStrokeColorN, ['pattern']],
      path(OP.stroke, M(0, 400), L(100, 400)),
    ];
    const drawn = await run(ops, { styled: true });
    assert.deepEqual(rows(drawn.seg), rows(await run(ops)));
    const looks = Array.from(drawn.style, (n) => drawn.styles[n]);
    const blue = { kind: 'stroke', color: '#0050d0', width: 1, dashed: true };
    assert.deepEqual(looks.slice(0, 3), [blue, blue, blue], 'the weight is on the page: 2 at half size');
    assert.deepEqual(looks[3], { kind: 'stroke', color: '#0050d0', width: 2, dashed: false });
    assert.deepEqual(looks[4], { kind: 'stroke', color: '#0050d0', width: 0.7, dashed: true });
    assert.deepEqual(looks[5], { kind: 'fill', color: '#c00000', width: 1, dashed: false }, 'a thin filled box is a line of that weight');
    assert.deepEqual(looks[6], { kind: 'fill', color: '#c00000', width: 0, dashed: false });
    assert.equal(looks.at(-1).color, '', 'a pattern has no colour of its own');
    const { shape } = drawn;
    assert.equal(shape[0], shape[1]);
    assert.notEqual(shape[1], shape[2]);
  });

  test('clipping and endPath-only paths add nothing', async () => {
    assert.equal((await run([path(OP.endPath, M(0, 0), L(100, 0), L(100, 100), L(0, 100), Z)])).length, 0);
  });

  test('zero-length segments and segments off the page are dropped', async () => {
    const out = await run([path(OP.stroke, M(10, 10), L(10, 10), L(10.001, 10), L(50, 10)), path(OP.stroke, M(-500, 5), L(-100, 5)), path(OP.stroke, M(-500, 5), L(500, 5))]);
    assert.deepEqual(rows(out), [[10.001, 10, 50, 10], [-500, 5, 500, 5]]);
  });

  test('strokes and fills that PDF.js marked transparent are skipped until a colour is set again', async () => {
    const out = await run([
      [OP.setStrokeTransparent, null],
      path(OP.stroke, M(0, 0), L(50, 0)),
      [OP.setStrokeRGBColor, [0, 0, 0]],
      path(OP.stroke, M(0, 10), L(50, 10)),
    ]);
    assert.deepEqual(rows(out), [[0, 10, 50, 10]]);
  });

  test('graphics state includes transparency: restore brings stroking back', async () => {
    const out = await run([
      [OP.save, null], [OP.setStrokeTransparent, null], [OP.restore, null],
      path(OP.stroke, M(0, 0), L(50, 0)),
    ]);
    assert.equal(out.length / 4, 1);
  });

  test('hidden optional content is skipped, nested sequences end correctly', async () => {
    const hiddenId = { type: 'OCG', id: 'off' };
    const ops = [
      [OP.beginMarkedContentProps, ['OC', hiddenId]],
      [OP.beginMarkedContent, ['Span']],
      path(OP.stroke, M(0, 0), L(50, 0)),
      [OP.endMarkedContent, null],
      path(OP.stroke, M(0, 5), L(50, 5)),
      [OP.endMarkedContent, null],
      [OP.beginMarkedContentProps, ['OC', { type: 'OCG', id: 'on' }]],
      path(OP.stroke, M(0, 10), L(50, 10)),
      [OP.endMarkedContent, null],
      path(OP.stroke, M(0, 20), L(50, 20)),
    ];
    const out = await run(ops, { isVisible: (p) => p.id !== 'off' });
    assert.deepEqual(rows(out), [[0, 10, 50, 10], [0, 20, 50, 20]]);
  });

  test('curves are flattened to chords that end exactly on the curve ends', async () => {
    const out = rows(await run([path(OP.stroke, M(0, 0), C(0, 55, 45, 100, 100, 100))]));
    assert.ok(out.length >= 4 && out.length <= 24);
    assert.deepEqual(out[0].slice(0, 2), [0, 0]);
    assert.deepEqual(out.at(-1).slice(2), [100, 100]);
    // each chord end lies on the curve within 0.15 pt + rounding: distance to the true curve
    for (const r of out) {
      const t = (() => { let best = 0, bd = Infinity; for (let i = 0; i <= 1000; i++) { const u = i / 1000, v = 1 - u; const x = 3 * v * u * u * 45 + u ** 3 * 100, y = 3 * v * v * u * 55 + 3 * v * u * u * 100 + u ** 3 * 100; const d = Math.hypot(x - r[2], y - r[3]); if (d < bd) { bd = d; best = u; } } return bd; })();
      assert.ok(t < 0.1, `chord end ${r.slice(2)} is ${t} from the curve`);
    }
  });

  test('a line drawn as a thin filled box becomes its centreline; a thick box keeps its edges', async () => {
    const thin = await run([path(OP.fill, M(100, 50), L(400, 50), L(400, 51), L(100, 51), Z)]);
    assert.deepEqual(sorted(rows(thin)), [[100, 50.5, 400, 50.5]]);
    const vertical = await run([path(OP.fill, M(50, 100), L(51, 100), L(51, 400), L(50, 400), Z)]);
    assert.deepEqual(sorted(rows(vertical)), [[50.5, 100, 50.5, 400]]);
    const thick = await run([path(OP.fill, M(100, 50), L(400, 50), L(400, 80), L(100, 80), Z)]);
    assert.equal(thick.length / 4, 4);
    const strokedThin = await run([path(OP.stroke, M(100, 50), L(400, 50), L(400, 51), L(100, 51), Z)]);
    assert.equal(strokedThin.length / 4, 4);
  });

  test('a thin box under a rotation and scale is still found, and short fat boxes are not thin', async () => {
    const turned = await run([[OP.transform, [0, 1, -1, 0, 600, 0]], path(OP.fill, M(100, 50), L(400, 50), L(400, 51), L(100, 51), Z)]);
    assert.deepEqual(sorted(rows(turned)), [[549.5, 100, 549.5, 400]]);
    const out = [];
    assert.equal(thinBoxCentreline(Float64Array.from([0, 0, 2, 0, 2, 1, 0, 1]), 4, true, (...a) => out.push(a)), false);
    assert.equal(thinBoxCentreline(Float64Array.from([0, 0, 40, 0, 40, 1, 0, 1]), 4, false, (...a) => out.push(a)), false);
    assert.equal(out.length, 0);
  });

  test('a cancelled extraction stops with an AbortError', async () => {
    const ops = [];
    for (let i = 0; i < 20000; i++) ops.push(path(OP.stroke, M(0, i % 900), L(50, i % 900)));
    const ctl = new AbortController();
    const promise = run(ops, { signal: ctl.signal, sliceMs: 0 });
    ctl.abort();
    await assert.rejects(promise, { name: 'AbortError' });
  });
});

describe('dedupe and dash merging', () => {
  const f = (list) => Float32Array.from(list.flat());
  const dashes = (y, from, count, dash, gap) => Array.from({ length: count }, (_, i) => [from + i * (dash + gap), y, from + i * (dash + gap) + dash, y]);

  test('the same segment drawn twice, in either direction, is kept once', () => {
    const out = dedupe(f([[0, 0, 10, 0], [10, 0, 0, 0], [0, 0, 10, 0.001], [0, 5, 10, 5]]));
    assert.equal(out.length / 4, 2);
  });

  test('regular dashes become one line', () => {
    const out = cleanSegments(f(dashes(100, 50, 12, 10, 5)));
    assert.deepEqual(rows(out), [[50, 100, 50 + 11 * 15 + 10, 100]]);
  });

  test('dashes that were drawn right to left merge too, and keep a shorter last dash', () => {
    const list = [...dashes(100, 50, 6, 10, 5), [140, 100, 144, 100]].map(([a, b, c, d]) => [c, d, a, b]);
    const out = rows(cleanSegments(f(list)));
    assert.equal(out.length, 1);
    assert.deepEqual(sorted(out)[0], [50, 100, 144, 100]);
  });

  test('vertical and diagonal dashes merge, and noise in the angle does not matter', () => {
    const vertical = Array.from({ length: 8 }, (_, i) => [200 + (i % 2) * 1e-5, 50 + i * 15, 200, 50 + i * 15 + 10]);
    const diag = Array.from({ length: 8 }, (_, i) => [i * 10, i * 10 + 300, i * 10 + 7.07, i * 10 + 307.07]);
    const out = rows(cleanSegments(f([...vertical, ...diag])));
    assert.equal(out.length, 2);
  });

  test('irregular gaps or lengths are not merged', () => {
    const jumpy = [[0, 10, 10, 10], [15, 10, 25, 10], [60, 10, 70, 10], [75, 10, 85, 10]];
    assert.equal(cleanSegments(f(jumpy)).length / 4, 4);
    const mixed = [[0, 10, 10, 10], [15, 10, 40, 10], [45, 10, 55, 10], [60, 10, 90, 10]];
    assert.equal(cleanSegments(f(mixed)).length / 4, 4);
  });

  test('two dashes are not enough, and touching pieces (hatching, split lines) stay separate', () => {
    assert.equal(cleanSegments(f(dashes(10, 0, 2, 10, 5))).length / 4, 2);
    const touching = Array.from({ length: 10 }, (_, i) => [i * 3, i * 3, i * 3 + 3, i * 3 + 3]);
    assert.equal(cleanSegments(f(touching)).length / 4, 10);
  });

  test('separate parallel dashed lines do not merge into each other, and long lines are untouched', () => {
    const out = rows(cleanSegments(f([...dashes(100, 0, 6, 10, 5), ...dashes(103, 0, 6, 10, 5), [0, 200, 900, 200]])));
    assert.equal(out.length, 3);
  });

  test('repeated ticks far apart are not a dashed line (they are mostly empty paper)', () => {
    assert.equal(cleanSegments(f(dashes(100, 50, 3, 5, 35))).length / 4, 3);
    assert.equal(cleanSegments(f(dashes(100, 50, 8, 5, 35))).length / 4, 8);
    assert.equal(cleanSegments(f(dashes(100, 50, 8, 5, 7))).length / 4, 8, 'gaps longer than a dash');
  });

  test('a dashed line needs at least four pieces and at least half of it drawn', () => {
    assert.equal(cleanSegments(f(dashes(100, 50, 3, 10, 5))).length / 4, 3);
    assert.equal(cleanSegments(f(dashes(100, 50, 4, 10, 5))).length / 4, 1);
    assert.equal(cleanSegments(f(dashes(100, 50, 4, 10, 10))).length / 4, 1, 'a gap as long as the dash is the limit');
    assert.equal(cleanSegments(f(dashes(100, 50, 6, 10, 11))).length / 4, 6);
  });

  test('pieces that are part of a symbol (joined to other lines at their ends) are not dashes', () => {
    // A ladder: five rungs 10 long, 5 apart on a line, each rung closed by short caps.
    const rungs = dashes(100, 50, 6, 10, 5);
    const caps = rungs.flatMap(([a, b, c, d]) => [[a, b, a, b + 4], [c, d, c, d + 4]]);
    assert.equal(cleanSegments(f([...rungs, ...caps])).length / 4, rungs.length + caps.length);
    // The same rungs without caps do merge.
    assert.equal(cleanSegments(f(rungs)).length / 4, 1);
  });

  test('merging does not reorder or lose other segments', () => {
    const other = [[1, 1, 2, 2], [300, 300, 340, 300]];
    const out = sorted(rows(mergeDashes(f([...other, ...dashes(100, 50, 5, 10, 5)]))));
    assert.deepEqual(out, sorted([...other, [50, 100, 50 + 4 * 15 + 10, 100]]));
  });
});

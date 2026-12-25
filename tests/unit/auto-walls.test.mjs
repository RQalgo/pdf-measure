// Auto-trace: is a pipe drawn as one line, or as two that are its walls? On invented networks (fixtures/networks.mjs) in many looks.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceLines } from '../../js/auto/trace-lines.js';
import { wallPairs } from '../../js/auto/walls.js';
import { clicksOn, compareTrace, isRight } from '../../tools/compare/score.mjs';
import { neighbours, networkSheet } from '../fixtures/networks.mjs';
import { createSheet } from '../fixtures/pipework.mjs';

const BLACK = '#000000';
const points = (list) => list.map(([x, y]) => ({ x, y }));
const trace = (sheet, at, more) => traceLines(sheet.drawing(), at, { method: 'touch', bold: false, radius: 4, ...more });

/** The share of clicks that give the clicked network and nothing else. `spots(at, width)`: where to click for a point on a centreline. */
function share(look, width, spots, seeds = [1, 2, 3, 4, 5]) {
  let right = 0, all = 0;
  for (const seed of seeds) {
    const { sheet, systems } = networkSheet(seed, width, look);
    const drawing = sheet.drawing();
    const every = systems.flat().map((p) => points(p.points));
    for (const pipes of systems.slice(0, 2)) {
      const own = pipes.map((p) => points(p.points));
      for (const at of clicksOn(own, 2)) {
        // The width of the pipe that the point is on.
        const on = pipes.findIndex((p) => p.points.some((b, i) => i && distance(at, p.points[i - 1], b) < 0.01));
        for (const click of spots(at, pipes[on].width)) {
          all += 1;
          if (isRight(compareTrace(traceLines(drawing, click, { method: 'touch', bold: false, radius: 4 }).routes, own, every))) right += 1;
        }
      }
    }
  }
  return right / all;
}

const distance = (p, a, b) => {
  const inside = (v, m, n) => v >= Math.min(m, n) - 0.01 && v <= Math.max(m, n) + 0.01;
  return inside(p.x, a[0], b[0]) && inside(p.y, a[1], b[1]) ? 0 : 1;
};

// In the middle, a quarter off, and on a wall.
const anywhere = (at, width) => [0, 0.25, 0.49].map((k) => ({ x: at.x + k * width, y: at.y + k * width }));

for (const [name, look] of Object.entries({
  'open ends': {},
  'closed ends': { caps: true },
  joints: { joints: true },
  'a thin centreline': { middle: 'thin' },
  'a dash-dot centreline': { middle: 'dashed' },
})) {
  test(`two walls with ${name} are one pipe, wherever it is clicked, for thin and wide, light and heavy ones`, () => {
    for (const pen of [0.25, 0.7]) for (const width of [3, 8, 14, 24]) assert.equal(share({ color: BLACK, pen, ...look }, width, anywhere, [1, 2, 4]), 1, `pen ${pen}, ${width} pt wide`);
  });
}

test('two walls with a centreline that looks the same, and dashed walls', () => {
  assert.equal(share({ color: BLACK, pen: 0.35, middle: 'same' }, 8, (at) => [at]), 1);
  assert.ok(share({ color: BLACK, pen: 0.35, dashes: [6, 2.5] }, 14, anywhere) >= 0.9);
});

test('pipes that are drawn as one line stay so', () => {
  for (const pen of [0.25, 0.7]) assert.equal(share({ color: BLACK, pen }, 0, (at) => [at]), 1);
});

test('one-line pipes side by side are not the walls of one pipe', () => {
  let right = 0, all = 0;
  for (const pen of [0.25, 0.7]) for (const apart of [5, 8, 12, 20]) for (const count of [2, 3]) for (const seed of [1, 2, 3, 4]) {
    const { sheet, systems } = neighbours(seed, { count, apart, look: { color: BLACK, pen } });
    const every = systems.flat().map(points);
    systems.forEach((pipes, k) => {
      all += 1;
      const { routes } = trace(sheet, { x: 300 + 40 * k, y: 250 + k * apart }, { radius: 2.5 });
      if (isRight(compareTrace(routes, pipes.map(points), every, 2))) right += 1;
    });
  }
  assert.ok(right / all >= 0.95, `${right} of ${all}`);
});

test('a pair of lines that says nothing about itself is a pipe where the click falls between them, and by the scale where they are too far apart for one', () => {
  const sheet = createSheet().add([[60, 100], [400, 100]], { color: BLACK, pen: 0.7 }).add([[60, 112], [400, 112]], { color: BLACK, pen: 0.7 });
  const between = trace(sheet, { x: 200, y: 106 }, { radius: 3 }).routes;
  assert.equal(between.length, 1);
  assert.ok(between[0].every((p) => Math.abs(p.y - 106) < 0.01));
  assert.equal(trace(sheet, { x: 200, y: 106 }, { radius: 3, mmPerPt: 176 }).routes.length, 0, 'over 2 m wide');
});

test('nothing found in a wide gap between two lines that do not belong together', () => {
  const sheet = createSheet().add([[60, 100], [400, 100]], { color: BLACK, pen: 0.35 }).add([[150, 130], [560, 130]], { color: BLACK, pen: 0.35 });
  assert.equal(trace(sheet, { x: 200, y: 115 }).routes.length, 0);
});

test('a hatched pipe in a casing: the hatching and the casing are no pipes of their own', () => {
  const look = { color: BLACK, pen: 0.35 };
  const sheet = createSheet().walls([60, 200], [500, 200], 6, look).walls([120, 200], [460, 200], 14, look);
  for (let x = 126; x < 440; x += 5) sheet.add([[x, 193], [x + 14, 207]], look);
  const { routes } = trace(sheet, { x: 300, y: 200 });
  assert.equal(routes.length, 1);
  assert.ok(Math.abs(routes[0][0].x - routes[0].at(-1).x) > 438 && routes[0].every((p) => Math.abs(p.y - 200) < 0.1));
});

test('says why: closed ends and a centreline are proof, a branch that crosses one line to the other speaks against it', () => {
  const line = (x0, y0, x1, y1, pen = 0.35) => {
    const length = Math.hypot(x1 - x0, y1 - y0);
    return { x0, y0, x1, y1, length, ux: (x1 - x0) / length, uy: (y1 - y0) / length, pen, dashed: false, gap: 0, dash: 0 };
  };
  const two = [line(0, 0, 200, 0), line(0, 8, 200, 8)];
  const [plain] = wallPairs(two);
  const [capped] = wallPairs([...two, line(0, 0, 0, 8), line(200, 0, 200, 8)]);
  const [middle] = wallPairs([...two, line(0, 4, 200, 4, 0.18)]);
  assert.ok(capped.proof > plain.proof && middle.proof > plain.proof);
  assert.deepEqual(capped.across, [2, 3]);
  assert.deepEqual(middle.axes, [2]);
  assert.deepEqual(wallPairs([...two, line(90, 60, 90, 0)]), []);
});

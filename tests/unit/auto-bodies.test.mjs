import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { bodiesOf } from '../../js/auto/bodies.js';
import { pipesOfBodies } from '../../js/auto/pipes.js';
import { traceLines } from '../../js/auto/trace-lines.js';
import { createSheet } from '../fixtures/pipework.mjs';

// Pipes as 3D programs draw them: a pale body with darker lines round it.
const GREEN = { body: '#80e080', outline: '#008020' };
const LIME = { body: '#80e080', outline: '#60a000' }; // the same body, another service
const RED = { body: '#ff9080', outline: '#c02000' };
const W = 3;

const length = (r) => r.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - r[i].x, q.y - r[i].y), 0);
const trace = (sheet, at, method, bold = false) => traceLines(sheet.drawing(), { x: at[0], y: at[1] }, { method, bold, radius: 1.5 });

function expectRoutes(sheet, at, lengths, { bold = false, slack = 1.5, doubts, methods = ['touch', 'reach'] } = {}) {
  for (const method of methods) {
    const found = trace(sheet, at, method, bold);
    const got = found.routes.map(length);
    assert.equal(got.length, lengths.length, `${method}: ${got.map((l) => l.toFixed(1))}`);
    got.forEach((l, i) => assert.ok(Math.abs(l - lengths[i]) <= slack, `${method}, route ${i + 1}: ${l.toFixed(1)}, not ${lengths[i]}`));
    if (doubts !== undefined) assert.equal(found.doubts.length, doubts, `${method}: unclear spots`);
  }
}

/** Along y, a bend of radius r, then up at x + r. */
const turning = (sheet, y, x, look, r = 5) => sheet.body([60, y], [x, y], W, look).bend(x, y - r, r, W, look, 0).body([x + r, y - r], [x + r, 60], W, look);

describe('pipes with a pale body and darker lines round it', () => {
  test('the two halves are one pipe with the colour of its outline', () => {
    const drawing = createSheet().body([50, 50], [250, 50], W, GREEN).drawing();
    const { strips, outlinesOf } = bodiesOf(drawing);
    const pipes = pipesOfBodies(strips);
    assert.equal(strips.length, 2);
    assert.equal(pipes.length, 1);
    assert.ok(Math.abs(pipes[0].width - W) < 0.01 && Math.abs(pipes[0].y0 - 50) < 0.01);
    assert.deepEqual(outlinesOf(pipes[0]), [GREEN.outline]);
  });

  for (const middle of [true, false]) {
    test(`side by side, closer than they are wide, each keeps to itself${middle ? '' : ', also without centrelines'}`, () => {
      const look = { ...GREEN, middle };
      const sheet = createSheet();
      for (const i of [0, 1, 2]) turning(sheet, 300 + 4.2 * i, 400 + 4.2 * i, look);
      for (const i of [0, 1, 2]) expectRoutes(sheet, [200, 300 + 4.2 * i], [345 + 4.2 * i + 240 + 4.2 * i], { doubts: 0 });
    });
  }

  test('two services with one body colour are told apart by their outline', () => {
    const sheet = createSheet();
    turning(sheet, 300, 400, GREEN);
    turning(sheet, 304.2, 404.2, LIME);
    expectRoutes(sheet, [200, 300], [585]);
    expectRoutes(sheet, [200, 304.2], [593.4]);
  });

  test('a pipe goes on under others, whatever their colour', () => {
    const sheet = createSheet();
    const cuts = [[150, RED], [154.2, GREEN], [158.4, LIME], [300, GREEN]];
    let from = 60;
    for (const [x, over] of cuts) {
      sheet.body([from, 200], [x - W / 2, 200], W, GREEN).body([x, 100], [x, 300], W, over);
      from = x + W / 2;
    }
    sheet.body([from, 200], [500, 200], W, GREEN);
    expectRoutes(sheet, [80, 200], [440], { doubts: 0 });
    expectRoutes(sheet, [300, 120], [200], { doubts: 0 });
  });

  test('a bend that lies under another pipe', () => {
    const sheet = createSheet().body([60, 200], [400, 200], W, GREEN).body([405, 195], [405, 60], W, GREEN).body([399, 198], [440, 198], 9, RED);
    expectRoutes(sheet, [200, 200], [485], { slack: 2 });
  });
});

describe('fittings on filled pipes', () => {
  /** A main of two pieces with a tee between them, and a branch. */
  const tee = () => createSheet().body([60, 200], [296, 200], W, GREEN).body([304, 200], [500, 200], W, GREEN)
    .fill([[296, 198], [304, 198], [304, 202], [302, 202], [302, 205], [298, 205], [298, 202], [296, 202]], GREEN.body).body([300, 205], [300, 320], W, GREEN);

  test('a tee gives the main and its branch', () => expectRoutes(tee(), [100, 200], [440, 120], { doubts: 0 }));

  test('branches off the fittings past the last piece of a header, and none of it is measured twice', () => {
    const sheet = createSheet().body([200, 100], [200, 160], W, GREEN);
    for (const y of [164, 172, 180]) {
      sheet.fill([[198.5, y - 4], [201.5, y - 4], [201.5, y - 1.5], [203, y - 1.5], [203, y + 1.5], [201.5, y + 1.5], [201.5, y + 4], [198.5, y + 4]], GREEN.body)
        .body([203, y], [300 + y, y], W, GREEN);
    }
    // The header is 60 long and goes on for 20 to the last branch, which it turns into.
    expectRoutes(sheet, [200, 120], [80 + 280, 272, 264], { slack: 1 });
  });

  test('a click on the fitting finds the pipe', () => expectRoutes(tee(), [300, 199], [440, 120]));

  test('a branch that stops at the side of a pipe is marked, and joined only when it may guess', () => {
    const sheet = createSheet().body([60, 200], [500, 200], W, GREEN).body([300, 201.6], [300, 320], W, GREEN);
    expectRoutes(sheet, [100, 200], [440], { doubts: 1 });
    expectRoutes(sheet, [100, 200], [440, 120], { bold: true });
  });

  test('but not marked where a valve on the pipe shows the branch', () => {
    const sheet = createSheet().body([60, 200], [500, 200], W, GREEN).body([300, 204], [300, 320], W, GREEN).disc(300, 200, 4, GREEN);
    expectRoutes(sheet, [100, 200], [440, 120], { doubts: 0 });
  });

  test('a filled valve and one drawn with lines are passed', () => {
    const sheet = createSheet().body([60, 200], [196, 200], W, GREEN).disc(200, 200, 4, GREEN).body([204, 200], [295, 200], W, GREEN)
      .valve(300, 200, 10, { color: GREEN.outline, pen: 0.5 }).body([305, 200], [500, 200], W, GREEN);
    expectRoutes(sheet, [100, 200], [440], { doubts: 0 });
  });

  test('flanges side by side in a bundle do not tie its pipes together', () => {
    const sheet = createSheet();
    for (const i of [0, 1, 2]) {
      const y = 200 + 4.2 * i;
      sheet.body([60, y], [250, y], W, GREEN).body([252, y], [500, y], W, GREEN)
        .fill([[250, y - 2.6], [251, y - 2.6], [251, y + 2.6], [250, y + 2.6]], GREEN.body).fill([[251, y - 2.6], [252, y - 2.6], [252, y + 2.6], [251, y + 2.6]], GREEN.body);
    }
    expectRoutes(sheet, [100, 204.2], [440], { doubts: 0 });
  });

  test('a chamber stops the route, a column that it only passes does not', () => {
    const sheet = createSheet().body([60, 200], [292, 200], W, GREEN).body([308, 200], [500, 200], W, GREEN).body([300, 208], [300, 320], W, GREEN);
    sheet.box(300, 200, 16).box(300, 200, 12).box(300, 200, 8);
    expectRoutes(sheet, [100, 200], [232]);
    expectRoutes(createSheet().body([60, 200], [500, 200], W, GREEN).box(300, 200, 16), [100, 200], [440]);
  });
});

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { placesOf } from '../../js/auto/places.js';
import { buildNetwork, clickedPart, routesOf } from '../../js/auto/network.js';
import { traceLines } from '../../js/auto/trace-lines.js';
import { tracePicture } from '../../js/auto/trace-picture.js';
import { isCovered, routesFromLines } from '../../js/core/auto-routes.js';
import { pageTotals } from '../../js/core/totals.js';
import { createPageData, createScale } from '../../js/core/model.js';
import { BLACK, createSheet } from '../fixtures/pipework.mjs';

const length = (r) => r.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - r[i].x, q.y - r[i].y), 0);
const METHODS = ['lines', 'picture'];

async function trace(sheet, method, at, bold = false) {
  if (method !== 'picture') return traceLines(sheet.drawing(), at, { bold, radius: 3 });
  const page = { width: sheet.width, height: sheet.height, places: placesOf(sheet.drawing()) };
  return tracePicture(page, at, { bold, radius: 3, tile: async (...area) => sheet.picture(...area) });
}

/** The routes a click gives are as long as said, longest first, whatever the method. */
async function expectRoutes(sheet, at, lengths, { methods = METHODS, bold = false, slack = 2.5, doubts } = {}) {
  for (const method of methods) {
    const found = await trace(sheet, method, at, bold);
    const got = found.routes.map(length);
    assert.equal(got.length, lengths.length, `${method}: ${got.map((l) => l.toFixed(1))}`);
    got.forEach((l, i) => assert.ok(Math.abs(l - lengths[i]) <= slack, `${method}, route ${i + 1}: ${l.toFixed(1)}, not ${lengths[i]}`));
    if (doubts !== undefined) assert.equal(found.doubts.length, doubts, `${method}: unclear spots`);
  }
}

/** Grid lines, a wall and a column, all black and thinner than the pipes. */
const building = (sheet) => sheet.add([[0, 150], [600, 150]], { color: BLACK, pen: 0.25 }).add([[200, 0], [200, 400]], { color: BLACK, pen: 0.25 })
  .box(316, 150, 20).add([[60, 60], [560, 60], [560, 340], [60, 340], [60, 60]], { color: BLACK, pen: 0.4 });
/** A main with an elbow and two branches, and a pipe of the same kind that only crosses it. */
const network = (opts, crossing = opts) => building(createSheet()).add([[80, 200], [500, 200], [500, 300]], opts).add([[250, 200], [250, 100]], opts)
  .add([[400, 200], [400, 280]], opts).add([[330, 90], [330, 300]], crossing);
const CLICK = { x: 150, y: 200.5 };

describe('a main with branches, crossed by another pipe', () => {
  const kinds = {
    'solid lines': {},
    'dashes drawn one by one': { dashes: [6, 3] },
    'dash-dot': { dashes: [12, 3, 2, 3] },
    'a dash pattern in the file': { dashed: true },
    'black like the building': { color: BLACK, pen: 0.7 },
    'black dashes as thin as the walls': { color: BLACK, pen: 0.4, dashes: [6, 3] },
  };
  for (const [name, opts] of Object.entries(kinds)) test(name, () => expectRoutes(network(opts), CLICK, [520, 100, 80], { slack: 9, doubts: 0 }));

  test('the crossing pipe is broken where it passes', () => expectRoutes(
    building(createSheet()).add([[80, 200], [500, 200], [500, 300]]).add([[330, 90], [330, 197]]).add([[330, 203], [330, 300]]), CLICK, [520]));

  test('the main is broken where the other passes over it', () => expectRoutes(
    createSheet().add([[80, 200], [326, 200]]).add([[334, 200], [500, 200]]).add([[330, 90], [330, 300]]), CLICK, [420]));

  test('on a sheet turned by 17 degrees', async () => {
    const c = Math.cos(0.3), s = Math.sin(0.3);
    const turn = ([x, y]) => [300 + (x - 300) * c - (y - 200) * s, 200 + (x - 300) * s + (y - 200) * c];
    const sheet = createSheet();
    for (const line of [[[80, 200], [500, 200], [500, 300]], [[250, 200], [250, 100]], [[400, 200], [400, 280]], [[330, 90], [330, 300]]]) sheet.add(line.map(turn));
    const [x, y] = turn([150, 200]);
    await expectRoutes(sheet, { x, y }, [520, 100, 80]);
  });
});

describe('pipes drawn as two walls', () => {
  const thin = { pen: 0.3 };
  test('give their centreline, with branches that end on it', async () => {
    const sheet = createSheet().walls([80, 200], [500, 200], 3, thin).walls([250, 198.5], [250, 100], 2, thin).walls([330, 90], [330, 300], 3, thin);
    await expectRoutes(sheet, { x: 150, y: 200 }, [420, 100]);
    const { routes: [main, branch] } = await trace(sheet, 'lines', { x: 150, y: 200 });
    assert.ok(main.every((p) => Math.abs(p.y - 200) < 0.01));
    assert.ok([branch[0], branch.at(-1)].some((p) => Math.abs(p.y - 200) < 0.01 && Math.abs(p.x - 250) < 0.01));
  });
  test('with the wall open where the branch leaves', () => expectRoutes(
    createSheet().add([[80, 198.5], [249, 198.5], [249, 100]], thin).add([[251, 100], [251, 198.5], [500, 198.5]], thin).add([[80, 201.5], [500, 201.5]], thin),
    { x: 150, y: 200 }, [420, 100]));
  test('heavy walls count as one pipe when a line closes their end', () => expectRoutes(
    createSheet().walls([80, 200], [500, 200], 3, { pen: 0.8 }), { x: 150, y: 200 }, [420], { methods: ['lines'] }));
  test('heavy lines side by side are pipes of their own', () => expectRoutes(
    createSheet().add([[80, 200], [500, 200]]).add([[80, 203], [500, 203]]).add([[80, 206], [500, 206]]), { x: 150, y: 199.8 }, [420]));
});

describe('valves', () => {
  test('in the colour of the pipe are passed', () => expectRoutes(
    createSheet().add([[80, 200], [290, 200]]).add([[300, 200], [500, 200]]).valve(295, 200).add([[400, 200], [400, 240]]).add([[400, 250], [400, 300]]).valve(400, 245, 10, {}, true),
    { x: 150, y: 200.3 }, [420, 100]));
  const broken = () => createSheet().add([[80, 200], [290, 200]]).add([[300, 200], [500, 200]]);
  test('in another colour as well', () => expectRoutes(broken().valve(295, 200, 10, { color: BLACK, pen: 0.3 }), CLICK, [420], { doubts: 0 }));
  test('a gap with nothing in it is marked, and passed only when it may guess', async () => {
    await expectRoutes(broken(), CLICK, [210], { methods: ['lines'], doubts: 1 });
    await expectRoutes(broken(), CLICK, [420], { methods: ['lines'], bold: true, doubts: 0 });
  });
  test('a circle may be a pump: the pipe ends there', async () => {
    const ring = Array.from({ length: 25 }, (_, i) => [295 + 5 * Math.cos((i * Math.PI) / 12), 200 + 5 * Math.sin((i * Math.PI) / 12)]);
    await expectRoutes(broken().add(ring, { color: BLACK, pen: 0.3 }), CLICK, [210], { methods: ['lines'], doubts: 0 });
  });
});

test('a branch that stops short of a gap in the main: one spot, not two', () => expectRoutes(
  createSheet().add([[80, 200], [296, 200]]).add([[304, 200], [500, 200]]).add([[300, 192], [300, 100]]), CLICK, [216], { methods: ['lines'], doubts: 1 }));

describe('where a route ends', () => {
  const thin = { pen: 0.3 };
  test('a chamber stops it, though other pipes leave from there', () => expectRoutes(
    createSheet().walls([80, 200], [300, 200], 3, thin).walls([300, 200], [500, 200], 3, thin).walls([300, 200], [300, 100], 3, thin).box(300, 200, 14).box(300, 200, 11),
    { x: 150, y: 200 }, [220]));
  test('so does one that single lines run up to', () => expectRoutes(
    createSheet().add([[80, 200], [293, 200]]).add([[307, 200], [500, 200]]).add([[300, 193], [300, 100]]).box(300, 200, 14), CLICK, [213]));
  test('a column that a pipe only passes does not', () => expectRoutes(
    createSheet().add([[80, 200], [500, 200]]).box(300, 200, 17).box(300, 200, 15), CLICK, [420]));
  test('nor does a tee that happens to lie in a column', () => expectRoutes(
    createSheet().add([[80, 200], [500, 200]]).add([[300, 200], [300, 100]]).box(306, 205, 17).box(306, 205, 15), CLICK, [420, 100]));
  test('a wall that it meets does not carry it on', () => expectRoutes(
    createSheet().add([[80, 200], [500, 200]], { color: BLACK, pen: 0.7 }).add([[500.3, 100], [500.3, 300]], { color: BLACK, pen: 0.35 }), CLICK, [420]));
  test('dashed pipes at a solid one are another service: marked, and followed only when it may guess', async () => {
    const sheet = () => createSheet().add([[80, 200], [300, 200], [300, 300]]).add([[200, 200], [200, 100]], { dashes: [6, 3] });
    await expectRoutes(sheet(), { x: 250, y: 200.2 }, [320], { methods: ['lines'], doubts: 1 });
    await expectRoutes(sheet(), { x: 250, y: 200.2 }, [320, 100], { methods: ['lines'], bold: true, slack: 4 });
  });
  test('another colour is another service', () => expectRoutes(
    createSheet().add([[80, 200], [500, 200]]).add([[250, 200], [250, 100]], { color: '#c000c0' }), CLICK, [420]));
});

test('guessing only ever adds to what the careful setting finds', async () => {
  for (const sheet of [network({}), network({ dashes: [6, 3] }, {}), createSheet().add([[80, 200], [285, 200]]).add([[310, 200], [500, 200]])]) {
    for (const method of METHODS) {
      const sum = async (bold) => (await trace(sheet, method, CLICK, bold)).routes.reduce((s, r) => s + length(r), 0);
      assert.ok(await sum(true) >= await sum(false) - 0.01, method);
    }
  }
});

test('a click beside a pipe, on empty paper or on a grid line over a pipe', async () => {
  const sheet = network({});
  for (const method of METHODS) {
    assert.deepEqual((await trace(sheet, method, { x: 100, y: 370 })).routes, [], `${method}: empty paper`);
    // The black grid line at x = 200 lies over the blue main.
    assert.equal((await trace(sheet, method, { x: 200, y: 200.4 })).routes.length, 3, `${method}: on the grid line`);
  }
});

test('45 degree pipes and a ring', async () => {
  await expectRoutes(createSheet().add([[80, 200], [250, 200], [300, 250], [500, 250]]).add([[180, 200], [230, 150]]), { x: 100, y: 200.2 }, [440.7, 70.7]);
  for (const method of METHODS) {
    const { routes } = await trace(createSheet().add([[80, 200], [200, 200]]).add([[200, 100], [400, 100], [400, 300], [200, 300], [200, 100]]), method, { x: 100, y: 200.2 });
    assert.ok(Math.abs(routes.reduce((s, r) => s + length(r), 0) - 920) < 3, `${method}: every side of the ring once`);
  }
});

test('the longest run through the click comes first, then the longest of what is left', () => {
  const pipe = (x0, y0, x1, y1) => {
    const l = Math.hypot(x1 - x0, y1 - y0);
    return { x0, y0, x1, y1, ux: (x1 - x0) / l, uy: (y1 - y0) / l, length: l, width: 1, form: 'single', gap: 0, dash: 0 };
  };
  const pipes = [pipe(0, 0, 100, 0), pipe(50, 0, 50, 200), pipe(20, 0, 20, 30)];
  const links = [{ type: 'tee', a: 1, ea: 0, b: 0, at: { x: 50, y: 0 } }, { type: 'tee', a: 2, ea: 0, b: 0, at: { x: 20, y: 0 } }];
  const net = buildNetwork(pipes, links);
  const lengthsFrom = (at) => routesOf(net, clickedPart(net, at, 2)).routes.map((r) => Math.round(length(r)));
  assert.deepEqual(lengthsFrom({ x: 10, y: 0 }), [250, 50, 30], 'the left half of the main and the long branch');
  assert.deepEqual(lengthsFrom({ x: 80, y: 0 }), [250, 60, 20], 'the right half, then what is left the long way round');
  assert.deepEqual(lengthsFrom({ x: 20, y: 15 }), [260, 50, 20], 'through the short branch when that was clicked');
  assert.equal(clickedPart(net, { x: 300, y: 300 }, 2), null);
});

test('found lines become routes whose branches the app counts as tees, and pipes that have a route are left out', async () => {
  const sheet = network({});
  const { routes: lines } = await trace(sheet, 'lines', CLICK);
  const page = createPageData({ width: 600, height: 400 });
  const scale = createScale({ name: 'Scale 1', n: 100, method: 'ratio' });
  page.scales.push(scale);
  page.activeScaleId = scale.id;
  const first = routesFromLines(lines, page, page);
  assert.deepEqual(first.routes.map((r) => r.name), ['Route 1', 'Route 2', 'Route 3']);
  assert.equal(new Set(first.routes.map((r) => r.color)).size, 3);
  assert.ok(first.routes.every((r) => r.scaleId === scale.id));
  page.routes.push(...first.routes);
  const totals = pageTotals(page);
  assert.equal(totals.count90, 1);
  assert.equal(totals.teesStraight, 2);

  assert.deepEqual(routesFromLines(lines, page, page), { routes: [], covered: 3 });
  page.routes.pop();
  const again = routesFromLines(lines, page, page);
  assert.equal(again.covered, 2);
  assert.equal(again.routes.length, 1);
});

test('covered means all along, not only at the ends', () => {
  const at = (...points) => ({ points: points.map(([x, y]) => ({ x, y })) });
  const line = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  assert.ok(isCovered(line, [at([0, 1], [60, 1]), at([55, -1], [120, -1])]));
  assert.ok(!isCovered(line, [at([0, 0], [50, 40], [100, 0])]));
  assert.ok(!isCovered(line, []));
});


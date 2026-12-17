import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { constrain } from '../../js/core/constrain.js';
import { nextColor, nextName, PALETTE } from '../../js/core/palette.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

describe('constrain without Shift', () => {
  test('uses the cursor, or the snap hit when there is one', () => {
    const c = constrain({ from: { x: 0, y: 0 }, cursor: { x: 3, y: 4 } });
    assert.deepEqual([c.x, c.y, c.locked, c.snapped], [3, 4, false, null]);
    const hit = { x: 5, y: 5, kind: 'end' };
    const s = constrain({ from: { x: 0, y: 0 }, cursor: { x: 3, y: 4 }, hit });
    assert.deepEqual([s.x, s.y, s.snapped], [5, 5, hit]);
  });
  test('the first corner has nothing to lock to', () => {
    const c = constrain({ from: null, cursor: { x: 3, y: 4 }, shift: true });
    assert.deepEqual([c.x, c.y, c.locked], [3, 4, false]);
  });
});

describe('constrain with Shift', () => {
  test('locks to the page axes and 45 degrees', () => {
    const from = { x: 100, y: 100 };
    let c = constrain({ from, cursor: { x: 180, y: 108 }, shift: true });
    near(c.x, 180); near(c.y, 100);
    c = constrain({ from, cursor: { x: 90, y: 20 }, shift: true });
    near(c.x, 100); near(c.y, 20);
    c = constrain({ from, cursor: { x: 150, y: 160 }, shift: true });
    near(c.x - 100, c.y - 100);
    assert.equal(c.angle, 45);
    assert.equal(c.locked, true);
  });

  test('also locks relative to the previous segment when that matches better', () => {
    const prev = { x: 0, y: 0 };
    const from = { x: 100, y: 0 };
    // previous segment points 20 degrees below the x axis: from there it is at 20 degrees
    const a = { x: 0, y: 0 };
    const b = { x: 100 * Math.cos(Math.PI / 9), y: 100 * Math.sin(Math.PI / 9) };
    const cursor = { x: b.x + 100 * Math.cos(Math.PI / 9 + 0.05), y: b.y + 100 * Math.sin(Math.PI / 9 + 0.05) };
    const c = constrain({ from: b, prev: a, cursor, shift: true });
    near(c.angle, 20);
    // with no previous segment the same cursor can only lock to the page's 45 degree steps
    const d = constrain({ from: b, cursor, shift: true });
    assert.equal(d.angle, 45);
    // a cursor near an axis keeps the axis even with a skewed previous segment
    const e = constrain({ from, prev, cursor: { x: 200, y: 3 }, shift: true });
    assert.equal(e.angle, 0);
    const skew = constrain({ from, prev: { x: 0, y: 10 }, cursor: { x: 200, y: -9 }, shift: true });
    near(skew.angle, -5.710593, 1e-4);
  });

  test('a point hit sets the distance along the locked direction', () => {
    const c = constrain({ from: { x: 0, y: 0 }, cursor: { x: 100, y: 6 }, hit: { x: 140, y: 12, kind: 'end' }, shift: true });
    near(c.x, 140); near(c.y, 0);
    assert.equal(c.snapped.kind, 'end');
  });

  test('a line hit gives the place the line crosses the locked direction', () => {
    // vertical-ish wall at x = 150 leaning: points (150 + 0.5 s, s)
    const line = (p) => {
      const s = (p.y + 0.5 * (p.x - 150)) / 1.25; // foot of p on the line through (150, 0) with direction (0.5, 1)
      return { x: 150 + 0.5 * s, y: s, kind: 'line' };
    };
    const c = constrain({ from: { x: 0, y: 40 }, cursor: { x: 148, y: 44 }, hit: line({ x: 148, y: 44 }), shift: true, query: line, radiusPt: 4 });
    // direction is horizontal at y = 40; the wall crosses y = 40 at x = 150 + 0.5 * 40
    near(c.y, 40); near(c.x, 170);
  });

  test('a line parallel to the locked direction falls back to the projection', () => {
    const line = (p) => ({ x: p.x, y: 10, kind: 'line' });
    const c = constrain({ from: { x: 0, y: 0 }, cursor: { x: 50, y: 8 }, hit: line({ x: 50, y: 8 }), shift: true, query: line, radiusPt: 4 });
    near(c.y, 0); near(c.x, 50);
  });
});

describe('route colours and names', () => {
  const page = (routes) => ({ routes });
  test('colours are used in turn and a deleted one is reused first', () => {
    assert.equal(PALETTE.length, 6);
    assert.equal(new Set(PALETTE).size, 6);
    const routes = [];
    for (let i = 0; i < 6; i++) routes.push({ color: nextColor(page(routes)) });
    assert.deepEqual(routes.map((r) => r.color), PALETTE);
    assert.equal(nextColor(page(routes)), PALETTE[0]);
    routes.splice(2, 1);
    assert.equal(nextColor(page(routes)), PALETTE[2]);
  });
  test('names count up and skip custom names', () => {
    assert.equal(nextName(page([])), 'Route 1');
    assert.equal(nextName(page([{ name: 'Route 1' }, { name: 'Riser' }])), 'Route 2');
    assert.equal(nextName(page([{ name: 'Route 7' }])), 'Route 8');
  });
});

test('Shift near a corner of another route: a locked direction passing within 4 px of it ends exactly on it and joins', () => {
  const main = { id: 'a', name: 'Route 1' };
  const corner = { x: 500, y: 200, route: main };
  const corners = () => [corner];
  // From (500, 400) straight up, the cursor 2 px right of the corner, a hit 5 pt along the main (what the engine would give).
  const hit = { x: 505, y: 200, kind: 'line', route: main, line: { x1: 500, y1: 200, x2: 800, y2: 200 } };
  const r = constrain({ from: { x: 500, y: 400 }, cursor: { x: 502, y: 205 }, hit, shift: true, corners, radiusPt: 10, query: () => null });
  assert.deepEqual([r.x, r.y, r.locked, r.joins], [500, 200, true, main]);
  // The same corner 6 pt off the locked direction (of a 10 pt radius): left alone, the direction stays locked.
  const far = constrain({ from: { x: 500, y: 400 }, cursor: { x: 506, y: 205 }, hit: null, shift: true, corners: () => [{ ...corner, x: 506 }], radiusPt: 10 });
  assert.equal(far.x, 500);
  assert.equal(far.joins, null);
  // Without Shift the hit decides, and says what it joins.
  assert.equal(constrain({ from: { x: 500, y: 400 }, cursor: { x: 502, y: 205 }, hit, corners, radiusPt: 10 }).joins, main);
  // A corner behind the start is not aimed at.
  assert.equal(constrain({ from: { x: 500, y: 100 }, cursor: { x: 502, y: 50 }, hit: null, shift: true, corners: () => [{ x: 500, y: 200, route: main }], radiusPt: 10 }).joins, null);
});

test('names and colours are chosen over every page of a file', async () => {
  const { fileRoutes } = await import('../../js/core/palette.js');
  const doc = { pages: { 0: { routes: [{ name: 'Route 1', color: PALETTE[0] }, { name: 'Route 2', color: PALETTE[1] }] }, 1: { routes: [{ name: 'Route 3', color: PALETTE[2] }] }, 2: { routes: [] } } };
  assert.equal(fileRoutes(doc).routes.length, 3);
  assert.equal(nextName(fileRoutes(doc)), 'Route 4');
  assert.equal(nextColor(fileRoutes(doc)), PALETTE[3]);
  assert.equal(nextName(fileRoutes({ pages: { 0: { routes: [] } } })), 'Route 1');
});

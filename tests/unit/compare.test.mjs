import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clicksOn, compareTrace, isRight, systemsOf } from '../../tools/compare/score.mjs';

const R = (...pts) => pts.map(([x, y]) => ({ x, y }));
const main = R([0, 0], [100, 0], [100, 80]), branch = R([50, 0], [50, 60]), far = R([0, 200], [100, 200]);
const all = [main, branch, far];

test('routes that touch are one system', () => {
  assert.deepEqual(systemsOf(all).map((g) => g.length), [2, 1]);
});

test('clicks lie on the routes, off the corners', () => {
  const at = clicksOn([main, branch], 6);
  assert.equal(at.length, 6);
  for (const p of at) assert.ok((p.y === 0 && p.x > 5 && p.x < 95) || ((p.x === 100 || p.x === 50) && p.y > 5));
});

test('the same pipes split another way are right', () => {
  const c = compareTrace([R([0, 0.5], [50, 0.5], [50, 60]), R([50, 0.5], [100, 0.5], [100, 80])], [main, branch], all);
  assert.ok(isRight(c), JSON.stringify(c));
  assert.ok(c.off <= 0.5);
});

test('a missing branch, a foreign pipe and one that nobody traced are told apart', () => {
  const c = compareTrace([main], [main, branch], all);
  assert.ok(Math.abs(c.found - 180 / 240) < 0.03);
  assert.equal(c.missed.length, 1);
  const d = compareTrace([main, branch, R([0, 200], [100, 200]), R([300, 0], [300, 60])], [main, branch], all);
  assert.ok(Math.abs(d.other - 100 / 240) < 0.02 && Math.abs(d.extra - 60 / 240) < 0.02);
  assert.ok(!isRight(d));
});

test('both walls traced for one pipe: found twice, and off the centre', () => {
  const c = compareTrace([R([0, 195], [100, 195]), R([0, 205], [100, 205])], [far], all);
  assert.ok(c.twice > 0.9 && c.twice <= 1, String(c.twice));
  assert.equal(c.off, 5);
  assert.equal(c.found, 0);
  const over = compareTrace([main, branch, R([10, 0], [40, 0])], [main, branch], all);
  assert.ok(Math.abs(over.twice - 30 / 240) < 0.02 && !isRight(over));
  assert.equal(compareTrace([main, branch], [main, branch], all).twice, 0);
});

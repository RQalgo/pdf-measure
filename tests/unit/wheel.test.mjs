import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_EVENT_PX, NOTCH_FACTOR, wheelFactor, wheelPixels } from '../../js/view/wheel.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not close to ${b}`);

test('a mouse notch zooms by one step, up in, down out', () => {
  near(wheelFactor({ deltaY: -100 }), NOTCH_FACTOR);
  near(wheelFactor({ deltaY: 100 }), 1 / NOTCH_FACTOR);
  assert.equal(wheelFactor({ deltaY: 0 }), 1);
});

test('the same amount of wheel zooms the same however it is sliced', () => {
  let total = 1;
  for (let i = 0; i < 100; i++) total *= wheelFactor({ deltaY: -1 });
  near(total, wheelFactor({ deltaY: -100 }), 1e-9);
});

test('lines and pages are turned into pixels', () => {
  assert.equal(wheelPixels(3, 1), 99);
  assert.equal(wheelPixels(1, 2), 800);
  assert.equal(wheelPixels(7, 0), 7);
  // Firefox sends 3 lines per notch: close to a Chrome notch
  const f = wheelFactor({ deltaY: -3, deltaMode: 1 });
  assert.ok(f > 1.2 && f < 1.3);
});

test('one event never zooms by more than the clamp, however big the delta', () => {
  const max = wheelFactor({ deltaY: -MAX_EVENT_PX });
  assert.equal(wheelFactor({ deltaY: -1e6 }), max);
  assert.equal(wheelFactor({ deltaY: -5, deltaMode: 2 }), max);
  assert.ok(max < 2);
  near(wheelFactor({ deltaY: 1e6 }), 1 / max);
});

test('pinch (ctrl+wheel) zooms more per pixel than a wheel', () => {
  assert.ok(wheelFactor({ deltaY: -4, ctrlKey: true }) > wheelFactor({ deltaY: -4 }));
});

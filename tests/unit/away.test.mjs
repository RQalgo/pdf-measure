import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AWAY_MS, releaseWhenAway } from '../../js/pdf/away.js';

/** A document whose visibility the test sets, and `release` calls that answer from a list (then true). */
function setup(t, { answers = [], delay } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const doc = new EventTarget();
  doc.visibilityState = 'visible';
  const calls = [];
  const away = releaseWhenAway({ doc, delay, release: () => (calls.push(1), answers.shift() ?? true) });
  const see = (state) => {
    doc.visibilityState = state;
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  return { away, calls, see, tick: (ms) => t.mock.timers.tick(ms) };
}

test('releases once after two minutes out of sight, and not before', (t) => {
  const { calls, see, tick } = setup(t);
  assert.equal(AWAY_MS, 120000);
  tick(AWAY_MS * 2);
  assert.equal(calls.length, 0, 'a tab in view is left alone');
  see('hidden');
  tick(AWAY_MS - 1);
  assert.equal(calls.length, 0);
  tick(1);
  assert.equal(calls.length, 1);
  tick(AWAY_MS * 3);
  assert.equal(calls.length, 1);
});

test('coming back in time cancels it, and the next time away starts afresh', (t) => {
  const { calls, see, tick } = setup(t);
  see('hidden');
  tick(AWAY_MS - 1000);
  see('visible');
  tick(AWAY_MS);
  assert.equal(calls.length, 0);
  see('hidden');
  tick(AWAY_MS - 1);
  assert.equal(calls.length, 0);
  tick(1);
  assert.equal(calls.length, 1);
});

test('while something is still going on it asks again after another wait, until the tab is back', (t) => {
  const { calls, see, tick } = setup(t, { answers: [false, false], delay: 1000 });
  see('hidden');
  tick(1000);
  tick(1000);
  assert.equal(calls.length, 2);
  see('visible');
  tick(5000);
  assert.equal(calls.length, 2);
  see('hidden');
  tick(1000);
  assert.equal(calls.length, 3);
});

test('the delay can be changed for the next time the tab is hidden', (t) => {
  const { away, calls, see, tick } = setup(t);
  away.delay = 50;
  see('hidden');
  tick(50);
  assert.equal(calls.length, 1);
});


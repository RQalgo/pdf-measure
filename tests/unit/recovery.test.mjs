// The rules of the recovery copy. All names here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KEEP_COUNT, KEEP_MS, copiesToDelete, createSchedule, databaseName, lockName, shortNames,
} from '../../js/ui/recovery-rules.js';

test('stable, dev and another app at the same address have databases of their own', () => {
  const names = ['https://x.test/app/', 'https://x.test/app/isometric.html', 'https://x.test/app/dev/', 'https://x.test/other/index.html'].map(databaseName);
  assert.equal(names[0], names[1], 'the two pages of one version share it');
  assert.equal(new Set(names).size, 3);
  assert.notEqual(lockName(names[0], 'a'), lockName(names[2], 'a'));
});

/** A clock that runs the timers as it is moved on. */
function clock() {
  let now = 0;
  let timers = [];
  return {
    now: () => now,
    set: (run, ms) => {
      const timer = { at: now + ms, run };
      timers.push(timer);
      return timer;
    },
    clear: (timer) => { timers = timers.filter((t) => t !== timer); },
    to(then) {
      for (;;) {
        const due = timers.filter((t) => t.at <= then).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers = timers.filter((t) => t !== due);
        now = due.at;
        due.run();
      }
      now = then;
    },
  };
}

test('a copy is written 2 s after the last change, at the latest every 10 s, and at once when asked', () => {
  const time = clock();
  const written = [];
  const schedule = createSchedule(() => written.push(time.now()), time);
  schedule.touch();
  time.to(1500);
  schedule.touch();
  time.to(3499);
  assert.deepEqual(written, []);
  time.to(3500);
  assert.deepEqual(written, [3500]);
  // Changes every second from 4 s on.
  for (let t = 4000; t <= 25000; t += 1000) {
    time.to(t);
    schedule.touch();
  }
  time.to(40000);
  assert.deepEqual(written, [3500, 14000, 24000, 27000]);
  schedule.flush();
  assert.equal(written.length, 4, 'nothing was waiting');
  schedule.touch();
  schedule.flush();
  assert.equal(written.at(-1), 40000);
  schedule.touch();
  schedule.cancel();
  time.to(60000);
  assert.equal(written.length, 5);
});

test('copies over 30 days go, then the oldest beyond 10, never one of an open page', () => {
  const now = 10 * KEEP_MS;
  const copy = (id, age) => ({ id, at: now - age });
  const none = new Set();
  assert.deepEqual(copiesToDelete([copy('a', KEEP_MS + 1), copy('b', KEEP_MS), copy('c', 0)], none, now), ['a']);
  assert.deepEqual(copiesToDelete([copy('a', KEEP_MS + 1)], new Set(['a']), now), []);
  const many = Array.from({ length: KEEP_COUNT + 3 }, (_, i) => copy(`n${i}`, i * 1000));
  assert.deepEqual(copiesToDelete(many, none, now), ['n12', 'n11', 'n10']);
  assert.deepEqual(copiesToDelete(many, new Set(['n12', 'n11']), now), ['n10', 'n9', 'n8']);
  assert.deepEqual(copiesToDelete(many, new Set(many.map((c) => c.id)), now), []);
  assert.deepEqual(copiesToDelete([copy('old', KEEP_MS * 2), ...many.slice(0, KEEP_COUNT)], none, now), ['old']);
});

test('PDF names are shortened for one line', () => {
  assert.equal(shortNames(['Plan.pdf']), 'Plan.pdf');
  assert.equal(shortNames(['A sample drawing with a very long name.pdf', 'B.pdf', 'C.pdf', 'D.pdf']), 'A sample drawing with a very lo\u2026, B.pdf and 2 more');
});

test('a write that is due while held waits for the release, and leaving writes at once', () => {
  const time = clock();
  const written = [];
  let down = true;
  const schedule = createSchedule(() => written.push(time.now()), { ...time, held: () => down });
  schedule.touch();
  time.to(30000);
  assert.deepEqual(written, []);
  down = false;
  schedule.release();
  schedule.release();
  assert.deepEqual(written, [30000]);
  down = true;
  schedule.touch();
  time.to(40000);
  schedule.flush();
  assert.deepEqual(written, [30000, 40000]);
});

test('a write is tried again after 10 s, sooner when the work changes', () => {
  const time = clock();
  const written = [];
  const schedule = createSchedule(() => written.push(time.now()), time);
  schedule.retry();
  time.to(9999);
  assert.deepEqual(written, []);
  time.to(10000);
  assert.deepEqual(written, [10000]);
  schedule.retry();
  schedule.touch();
  schedule.retry();
  time.to(30000);
  assert.deepEqual(written, [10000, 12000]);
});

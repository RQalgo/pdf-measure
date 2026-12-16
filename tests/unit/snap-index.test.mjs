import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createSnap } from '../../js/snap/index.js';

const page = { getViewport: () => ({ width: 1000, height: 1000 }) };
const line = (y) => Float32Array.from([100, y, 400, y]);

/** An extract function we control: each call waits until `release(n)` and counts. */
function fakeExtract() {
  const calls = [];
  const extract = (p, { signal }) => new Promise((resolve, reject) => {
    const call = { p, signal, resolve: (seg) => resolve(seg), reject };
    signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')));
    calls.push(call);
  });
  return { extract, calls };
}

describe('createSnap', () => {
  test('starts as none, loads, then is ready and snaps; segments() hands out the array', async () => {
    const { extract, calls } = fakeExtract();
    const snap = createSnap({ extract });
    const seen = [];
    snap.on('status', (s) => seen.push(s));
    assert.equal(snap.status, 'none');
    snap.setPage('d', 0, page);
    assert.equal(snap.status, 'loading');
    assert.equal(snap.query({ x: 200, y: 100 }, 5), null, 'nothing while loading');
    calls[0].resolve(line(100));
    await snap.whenReady();
    assert.equal(snap.status, 'ready');
    assert.deepEqual(seen, ['loading', 'ready']);
    assert.deepEqual(snap.query({ x: 200, y: 102 }, 5), { x: 200, y: 100, kind: 'line', line: { x1: 100, y1: 100, x2: 400, y2: 100 } });
    assert.equal(snap.segments().length, 4);
  });

  test('a page with no lines is none, and says so once', async () => {
    const { extract, calls } = fakeExtract();
    const snap = createSnap({ extract });
    const seen = [];
    snap.on('status', (s) => seen.push(s));
    snap.setPage('d', 0, page);
    calls[0].resolve(new Float32Array(0));
    await snap.whenReady();
    assert.equal(snap.status, 'none');
    assert.deepEqual(seen, ['loading', 'none']);
    assert.equal(snap.query({ x: 1, y: 1 }, 5), null);
  });

  test('enabled switches queries off; the option does too; the toggle emits an event', async () => {
    const { extract, calls } = fakeExtract();
    const snap = createSnap({ extract });
    snap.setPage('d', 0, page);
    calls[0].resolve(line(100));
    await snap.whenReady();
    const events = [];
    snap.on('enabled', (v) => events.push(v));
    assert.equal(snap.enabled, true);
    assert.ok(snap.query({ x: 200, y: 101 }, 5, { enabled: true }));
    assert.equal(snap.query({ x: 200, y: 101 }, 5, { enabled: false }), null);
    snap.enabled = false;
    snap.enabled = false;
    assert.equal(snap.query({ x: 200, y: 101 }, 5), null);
    snap.enabled = true;
    assert.deepEqual(events, [false, true]);
    assert.ok(snap.query({ x: 200, y: 101 }, 5));
  });

  test('changing page cancels the read that is still running', async () => {
    const { extract, calls } = fakeExtract();
    const snap = createSnap({ extract });
    snap.setPage('d', 0, page);
    snap.setPage('d', 1, page);
    assert.equal(calls[0].signal.aborted, true);
    assert.equal(calls[1].signal.aborted, false);
    calls[1].resolve(line(200));
    await snap.whenReady();
    assert.equal(snap.status, 'ready');
    assert.equal(snap.query({ x: 200, y: 201 }, 5).y, 200);
  });

  test('setPage with no page cancels and clears', async () => {
    const { extract, calls } = fakeExtract();
    const snap = createSnap({ extract });
    snap.setPage('d', 0, page);
    snap.setPage(null, 0, null);
    assert.equal(calls[0].signal.aborted, true);
    assert.equal(snap.status, 'none');
    assert.equal(snap.segments().length, 0);
  });

  test('pages come back from the cache, and only the last few are kept', async () => {
    const { extract, calls } = fakeExtract();
    const snap = createSnap({ extract });
    for (let i = 0; i < 5; i++) {
      snap.setPage('d', i, page);
      calls[calls.length - 1].resolve(line(100 + i));
      await snap.whenReady();
    }
    assert.equal(calls.length, 5);
    snap.setPage('d', 4, page); // newest: cached
    assert.equal(snap.status, 'ready');
    assert.equal(calls.length, 5);
    snap.setPage('d', 1, page); // within the last four: cached
    assert.equal(snap.status, 'ready');
    assert.equal(calls.length, 5);
    snap.setPage('d', 0, page); // the oldest was dropped
    assert.equal(snap.status, 'loading');
    assert.equal(calls.length, 6);
  });

  test('release forgets a document, including the one on show', async () => {
    const { extract, calls } = fakeExtract();
    const snap = createSnap({ extract });
    snap.setPage('a', 0, page);
    calls[0].resolve(line(100));
    await snap.whenReady();
    snap.setPage('b', 0, page);
    calls[1].resolve(line(110));
    await snap.whenReady();
    snap.release('a');
    snap.setPage('a', 0, page);
    assert.equal(snap.status, 'loading', 'a was forgotten');
    calls[2].resolve(line(100));
    await snap.whenReady();
    snap.release('a');
    assert.equal(snap.status, 'none', 'the shown document was released');
    snap.setPage('b', 0, page);
    assert.equal(snap.status, 'ready', 'b was not touched');
  });

  test('a failed read is reported as failed, not as none, and does not throw; it is tried again next time', async () => {
    const snap = createSnap({ extract: async () => { throw new Error('broken'); } });
    const log = console.error;
    const logged = [];
    console.error = (...a) => logged.push(a.join(' '));
    try {
      snap.setPage('d', 0, page);
      await snap.whenReady();
    } finally {
      console.error = log;
    }
    assert.equal(snap.status, 'failed');
    assert.equal(logged.length, 1);
    assert.equal(snap.query({ x: 200, y: 100 }, 5), null);
    snap.setPage(null, 0, null);
    snap.setPage('d', 0, page);
    assert.equal(snap.status, 'loading', 'a failure is not cached');
    await snap.whenReady();
  });
});

describe('a crashing build worker', () => {
  test('is reported as an error, not swallowed: the page ends as failed and the error is logged', async () => {
    class CrashingWorker {
      constructor() { this.terminated = false; }
      postMessage() { setTimeout(() => this.onerror?.({ message: 'boom' }), 0); }
      terminate() { this.terminated = true; }
    }
    globalThis.Worker = CrashingWorker;
    const log = console.error;
    const logged = [];
    console.error = (...a) => logged.push(a.join(' '));
    try {
      const snap = createSnap({ extract: async () => line(100) });
      snap.setPage('d', 0, page);
      await snap.whenReady();
      assert.equal(snap.status, 'failed');
      assert.equal(logged.length, 1);
      assert.match(logged[0], /boom/);
    } finally {
      console.error = log;
      delete globalThis.Worker;
    }
  });
});

describe('the short-lived reader', () => {
  const reader = () => {
    const state = { opened: 0, closed: 0, signal: null };
    const open = async (signal) => {
      state.opened += 1;
      state.signal = signal;
      return { page: { tag: 'second' }, optionalContent: null, close: () => { state.closed += 1; } };
    };
    return { state, open };
  };

  test('lines are read from the second page, which is closed as soon as they are out', async () => {
    const { state, open } = reader();
    const seen = [];
    const snap = createSnap({ extract: async (p) => { seen.push(p.tag); return line(100); } });
    snap.setPage('d', 0, page, { open });
    await snap.whenReady();
    assert.deepEqual(seen, ['second']);
    assert.deepEqual([state.opened, state.closed], [1, 1]);
    assert.equal(snap.status, 'ready');
  });

  test('cancelling while the lines are being read closes the second document at once', async () => {
    const { state, open } = reader();
    const { extract, calls } = fakeExtract();
    const snap = createSnap({ extract });
    snap.setPage('d', 0, page, { open });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(calls.length, 1);
    assert.equal(state.closed, 0);
    snap.setPage('d', 1, null);
    assert.equal(state.closed, 1, 'closed synchronously by the cancel');
    await snap.whenReady();
    assert.equal(snap.status, 'none');
  });

  test('a read that finished opening after it was cancelled is closed and never extracted', async () => {
    const closed = [];
    let finishOpen;
    const open = () => new Promise((resolve) => { finishOpen = () => resolve({ page: {}, close: () => closed.push(1) }); });
    let extracted = 0;
    const snap = createSnap({ extract: async () => { extracted += 1; return line(100); } });
    snap.setPage('d', 0, page, { open });
    snap.setPage('d', 0, null);
    finishOpen();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual([closed.length, extracted], [1, 0]);
  });

  test('a reader that cannot open ends as failed', async () => {
    const snap = createSnap({ extract: async () => line(100) });
    const log = console.error;
    console.error = () => {};
    try {
      snap.setPage('d', 0, page, { open: async () => { throw new Error('no bytes'); } });
      await snap.whenReady();
    } finally {
      console.error = log;
    }
    assert.equal(snap.status, 'failed');
  });
});

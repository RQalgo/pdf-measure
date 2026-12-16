import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DENSE_OPERATORS, createReleaser, isDense } from '../../js/pdf/release.js';

const page = (operators) => ({ recordedBBoxes: operators === undefined ? null : { length: operators } });
const noWait = () => Promise.resolve();

function setup() {
  const log = [];
  const pdfs = new Map();
  const add = (id, { failures = 0, delay = 0 } = {}) => {
    let left = failures;
    pdfs.set(id, {
      async cleanup() {
        log.push(`start ${id}`);
        await new Promise((r) => setTimeout(r, delay));
        if (left-- > 0) throw new Error('currently rendering');
        log.push(`done ${id}`);
      },
    });
  };
  const releaser = createReleaser({ getPdf: (id) => pdfs.get(id), wait: noWait });
  return { log, add, releaser };
}

test('a page is dense from the threshold up, and also when its size is not known yet', () => {
  assert.equal(isDense(page(DENSE_OPERATORS - 1)), false);
  assert.equal(isDense(page(DENSE_OPERATORS)), true);
  assert.equal(isDense(page(402)), false);
  assert.equal(isDense(page(undefined)), true, 'a page still being drawn has no recording yet');
  assert.equal(isDense(undefined), true);
});

test('a dense file is released when the user goes to another file; a light one is kept', async () => {
  const { log, add, releaser } = setup();
  add('dense');
  add('light');
  releaser.shown('dense', page(300000));
  releaser.shown('light', page(400));
  await releaser.releaseOthers('other');
  assert.deepEqual(log, ['start dense', 'done dense']);
});

test('the file being shown is never released', async () => {
  const { log, add, releaser } = setup();
  add('dense');
  releaser.shown('dense', page(300000));
  await releaser.releaseOthers('dense');
  assert.deepEqual(log, []);
});

test('two dense files are released one after the other, each finished before the next starts', async () => {
  const { log, add, releaser } = setup();
  add('a', { delay: 10 });
  add('b', { delay: 10 });
  releaser.shown('a', page(300000));
  releaser.shown('b', page(300000));
  await releaser.releaseOthers('c');
  assert.deepEqual(log, ['start a', 'done a', 'start b', 'done b']);
});

test('the call resolves only after the cleanup is finished, so the next page is parsed after it', async () => {
  const { log, add, releaser } = setup();
  add('a', { delay: 20 });
  releaser.shown('a', page(300000));
  await releaser.releaseOthers('b');
  log.push('next page parsed');
  assert.deepEqual(log, ['start a', 'done a', 'next page parsed']);
});

test('a cleanup that PDF.js refuses is tried again, and a file is released once', async () => {
  const { log, add, releaser } = setup();
  add('a', { failures: 2 });
  releaser.shown('a', page(300000));
  await releaser.releaseOthers('b');
  assert.deepEqual(log, ['start a', 'start a', 'start a', 'done a']);
  await releaser.releaseOthers('b');
  assert.equal(log.length, 4, 'nothing more to release');
});

test('a file that was closed is forgotten', async () => {
  const { log, add, releaser } = setup();
  add('a');
  releaser.shown('a', page(300000));
  releaser.forget('a');
  await releaser.releaseOthers('b');
  assert.deepEqual(log, []);
});

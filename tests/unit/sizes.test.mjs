// The sizes of the open files (js/sizes/index.js) with stand-ins for PDF.js: reads that are abandoned, and the cache.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSizes } from '../../js/sizes/index.js';
import { createSnap } from '../../js/snap/index.js';

const view = { transform: [1, 0, 0, 1, 0, 0], width: 100, height: 100 };
const pdfPage = { getViewport: () => view, cleanup() {}, getTextContent: async () => ({ items: [] }), getOperatorList: async () => ({ fnArray: [], argsArray: [] }) };
const open = async () => ({ page: pdfPage, optionalContent: null, close() {} });
const empty = { scales: [], activeScaleId: null, routes: [] };
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
/** Whether `work` finishes without anything else happening. */
const finishes = (work) => Promise.race([work.then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 500))]);

test('a page turned while its lines are read does not hold up ensure, which then reads the page itself', async () => {
  const sizes = createSizes({ open });
  const snap = createSnap({ extract: () => new Promise(() => {}) }); // never settles, as PDF.js may once its copy is closed
  const ready = [];
  sizes.on('ready', ({ pageIndex }) => ready.push(pageIndex));
  snap.setPage('d', 0, pdfPage, { open, capture: () => sizes.capture('d', 0) });
  await settle();
  const waiting = sizes.ensure('d', [0], { 0: empty });
  snap.setPage('d', 1, pdfPage, { open, capture: () => sizes.capture('d', 1) });
  assert.equal(await finishes(waiting), true);
  assert.equal((await waiting).has(0), true);
  assert.deepEqual(ready, [0]);
  snap.setPage(null, 0, null);
  sizes.release('d');
});

test('closing a document finishes what waits on a read under way', async () => {
  const sizes = createSizes({ open });
  sizes.capture('d', 0); // never done, never cancelled
  const waiting = sizes.ensure('d', [0], { 0: empty });
  await settle();
  sizes.release('d');
  assert.equal(await finishes(waiting), true);
});

test('a change of a route\u2019s own scale works the sizes out again', async () => {
  const sizes = createSizes({ open });
  const route = { id: 'r', scaleId: 'a', points: [{ id: 'p', x: 0, y: 0 }, { id: 'q', x: 50, y: 0 }], bends: {}, markers: [] };
  const page = { scales: [{ id: 'a', n: 100 }, { id: 'b', n: 50 }], activeScaleId: 'a', routes: [route] };
  await sizes.ensure('d', [0], { 0: page });
  const first = sizes.sizesFor('d', 0, page);
  assert.equal(sizes.sizesFor('d', 0, page), first);
  assert.notEqual(sizes.sizesFor('d', 0, { ...page, routes: [{ ...route, scaleId: 'b' }] }), first);
});

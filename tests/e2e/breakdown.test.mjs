// End-to-end tests for Task 18 part 2: the breakdown buttons on route rows, the selected route and the totals, and the
// read-only dialog they open. Real clicks and keys; routes are put into the store for set-up only.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchApp, openFixtures } from './helpers.mjs';
import { driver } from './route-helpers.mjs';

const SHOTS = '/home/claude/review/t18';
mkdirSync(SHOTS, { recursive: true });
const t = {};
const { ev, setScale } = driver(t);
/** Page points in one real metre at 1:100. */
const M = (72 / 25.4) * 10;

before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1280, height: 720 } }));
});
after(async () => {
  assert.deepEqual(t.problems, [], 'no console errors or failed requests');
  await t.close();
});
afterEach(async () => {
  await t.page.evaluate(() => document.querySelector('dialog.breakdown-dialog')?.close());
  await t.page.setViewportSize({ width: 1280, height: 720 });
  await t.page.evaluate(() => {
    const { store, tools } = window.__app;
    tools.use('select');
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
  });
  await t.page.evaluate(() => window.__app.whenIdle());
  await t.page.waitForTimeout(600); // the panel ignores presses for a moment after a click that redrew the list
});

const rows = () => t.page.locator('#panel-routes .route-row');
const rowNamed = (name) => rows().filter({ has: t.page.locator('.route-name', { hasText: new RegExp(`^${name}$`) }) });
const rowButton = (name) => rowNamed(name).getByRole('button', { name: `Breakdown of ${name}` });
const dialog = () => t.page.locator('dialog.breakdown-dialog');
const lines = () => dialog().locator('.bd-list li').allInnerTexts();
const shot = (name) => t.page.screenshot({ path: `${SHOTS}/${name}.png` });
const settle = () => t.page.waitForTimeout(650);
const flatten = (s) => s.replace(/\s+/g, ' ').trim();

/** Everything a read-only dialog must leave alone. */
const snapshot = () => ev(() => {
  const { store } = window.__app;
  return JSON.stringify({ project: store.project, selection: store.selection, active: [store.activeDocId, store.activePageIndex], undo: store.canUndo(), redo: store.canRedo() });
});

/** Puts a route on a page of the active file. `n` is a scale of the route's own, null for none, undefined for the page scale. */
const putRoute = (pageIndex, name, coords, { n = undefined } = {}) => ev(async ({ pageIndex, name, coords, n, M }) => {
  const { createRoute, createRoutePt, createScale } = await import('./js/core/model.js');
  const { store } = window.__app;
  store.commit(store.activeDocId, 'Add route', (d) => {
    const page = d.pages[pageIndex];
    let scaleId = page.activeScaleId;
    if (n === null) scaleId = null;
    else if (n !== undefined) {
      const s = createScale({ name: `1:${n}`, n, method: 'ratio' });
      page.scales.push(s);
      scaleId = s.id;
    }
    page.routes.push(createRoute({ name, color: '#4f46e5', scaleId, points: coords.map(([x, y]) => createRoutePt({ x: 100 + x * M, y: 100 + y * M })) }));
  });
}, { pageIndex, name, coords, n, M });

const EXAMPLE = [[0, 0], [3, 0], [3, 2], [4, 2]];
const EXAMPLE_TEXT = '6.00 m total = 3.00 m > 90° elbow right > 2.00 m > 90° elbow left > 1.00 m';

async function onePage() {
  await openFixtures(t, 'a1-landscape-1-100');
  await setScale(100);
}

async function threePages() {
  await openFixtures(t, 'mixed-sizes');
  for (const i of [0, 1, 2]) await setScale(100, i);
  await putRoute(0, 'Route 1', EXAMPLE);
  await putRoute(0, 'Route 2', [[0, 5], [4, 5]]);
  await putRoute(1, 'Route 3', [[0, 0], [2, 0], [2, 3]]);
  await putRoute(2, 'Route 4', [[0, 0], [5, 0]]);
  await putRoute(2, 'Route 5', [[0, 2], [1, 2], [1, 4]], { n: 50 });
  await ev(() => window.__app.store.setActive(window.__app.store.activeDocId, 0));
  await ev(() => window.__app.whenIdle());
  await settle();
}

describe('one route', () => {
  test('the example route: 3 m, elbow right, 2 m, elbow left, 1 m', async () => {
    await onePage();
    await putRoute(0, 'Route 1', EXAMPLE);
    await putRoute(0, 'Route 2', [[0, 6], [2, 6]]);
    await settle();
    const before = await snapshot();
    await rowButton('Route 2').click();
    await dialog().waitFor();
    assert.equal(flatten(await dialog().locator('h2').innerText()), 'Route 2 \u2014 2.00 m total');
    await t.page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
    await rowButton('Route 1').click();
    await dialog().waitFor();
    assert.equal(flatten(await dialog().locator('h2').innerText()), 'Route 1 \u2014 6.00 m total');
    assert.equal(flatten(await dialog().locator('.bd-line').innerText()), EXAMPLE_TEXT);
    assert.deepEqual(await lines(), ['1. 3.00 m', '2. 90° elbow right', '3. 2.00 m', '4. 90° elbow left', '5. 1.00 m']);
    assert.match(await dialog().locator('.bd-counts').innerText(), /2 × 90°/);
    await shot('route-example-1280x720');
    await dialog().getByRole('button', { name: 'Close' }).click();
    await dialog().waitFor({ state: 'detached' });
    assert.equal(await snapshot(), before, 'drawing, selection and history are as they were');
  });

  test('the button is a real icon button beside the pencil and the row keeps its width', async () => {
    await onePage();
    await putRoute(0, 'A route with a very long name that cannot fit in the panel at all', EXAMPLE);
    await putRoute(0, 'Route 2', EXAMPLE);
    await settle();
    const row = rows().first();
    const box = await row.boundingBox();
    const panel = await t.page.locator('#panel').boundingBox();
    assert.ok(box.x >= panel.x && box.x + box.width <= panel.x + panel.width + 1, 'the row is inside the panel');
    const names = await row.locator('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')));
    const long = 'A route with a very long name that cannot fit in the panel at all';
    assert.deepEqual(names, [`Change colour of ${long}`, `Rename ${long}`, `Breakdown of ${long}`, names[3], `Delete ${long}`]);
    const overflow = await row.evaluate((r) => r.scrollWidth > r.clientWidth);
    assert.equal(overflow, false, 'no horizontal overflow in the row');
    const b = await rowButton(long).boundingBox();
    const pencil = await row.getByRole('button', { name: `Rename ${long}` }).boundingBox();
    assert.ok(b.x > pencil.x && Math.abs(b.y - pencil.y) < 2 && b.width === pencil.width, 'next to the pencil, the same size');
    assert.equal(await rowButton(long).getAttribute('title'), `Breakdown of ${long}`);
  });

  test('the button is reached by Tab after the pencil and opens with the keyboard', async () => {
    await onePage();
    await putRoute(0, 'Route 1', EXAMPLE);
    await settle();
    await rowNamed('Route 1').getByRole('button', { name: 'Rename Route 1' }).focus();
    await t.page.keyboard.press('Tab');
    assert.equal(await ev(() => document.activeElement.getAttribute('aria-label')), 'Breakdown of Route 1');
    await t.page.keyboard.press('Enter');
    await dialog().waitFor();
    assert.equal(flatten(await dialog().locator('.bd-line').innerText()), EXAMPLE_TEXT);
  });

  test('a branch with a tee, and the route that ends on it', async () => {
    await onePage();
    await putRoute(0, 'Route 1', [[0, 0], [4, 0]]);
    await putRoute(0, 'Route 2', [[2, 0], [2, 3]]);
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    assert.equal(flatten(await dialog().locator('.bd-line').innerText()), '4.00 m total = 2.00 m > tee (straight) > 2.00 m');
    await shot('route-tee-main-1280x720');
    await t.page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
    await rowButton('Route 2').click();
    await dialog().waitFor();
    const text = flatten(await dialog().locator('.bd-line').innerText());
    assert.equal(text, '3.00 m total = starts on Route 1 > 3.00 m');
    assert.deepEqual(await lines(), ['1. starts on Route 1', '2. 3.00 m']);
    assert.equal(await dialog().locator('.bd-item[data-kind=note]').count(), 1);
  });

  test('a route with its own scale says so and uses it', async () => {
    await onePage();
    await putRoute(0, 'Route 1', [[0, 0], [4, 0], [4, 2]], { n: 50 });
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    assert.equal(flatten(await dialog().locator('h2').innerText()), 'Route 1 \u2014 3.00 m total, own scale 1:50');
    assert.equal(flatten(await dialog().locator('.bd-line').innerText()), '3.00 m total = 2.00 m > 90° elbow right > 1.00 m');
    await shot('route-own-scale-1280x720');
  });

  test('a route without a scale shows paper millimetres and says so', async () => {
    await onePage();
    await putRoute(0, 'Route 1', [[0, 0], [2, 0], [2, 1]], { n: null });
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    assert.match(flatten(await dialog().locator('h2').innerText()), /^Route 1 \u2014 \d+(\.\d+)? mm on paper \(no scale\)$/);
    const text = flatten(await dialog().locator('.bd-line').innerText());
    assert.match(text, /^\d+(\.\d+)? mm on paper \(no scale\) = \d+(\.\d+)? mm > 90° elbow right > \d+(\.\d+)? mm$/);
    assert.doesNotMatch(text, / m /);
    assert.match(await dialog().innerText(), /no scale yet, so its lengths are millimetres on paper/);
    await shot('route-no-scale-1280x720');
  });

  test('the selected route has the button too, and it opens that route', async () => {
    await onePage();
    await putRoute(0, 'Route 1', EXAMPLE);
    await putRoute(0, 'Route 2', [[0, 6], [2, 6]]);
    await settle();
    await rowNamed('Route 1').locator('.route-name').click();
    await settle();
    await t.page.locator('#panel-details').getByRole('button', { name: 'Breakdown of Route 1' }).click();
    await dialog().waitFor();
    assert.equal(flatten(await dialog().locator('.bd-line').innerText()), EXAMPLE_TEXT);
  });

  test('hovering or focusing a line marks that run or fitting on the drawing', async () => {
    await onePage();
    await putRoute(0, 'Route 1', EXAMPLE);
    await settle();
    await ev(() => window.__app.viewport.fit());
    await rowButton('Route 1').click();
    await dialog().waitFor();
    const marks = () => ev(() => {
      window.__app.overlay.flush();
      return [...document.querySelectorAll('[data-layer=breakdown] .bd-mark')].map((n) => n.tagName);
    });
    assert.deepEqual(await marks(), []);
    await dialog().locator('.bd-list li').nth(2).hover();
    assert.deepEqual(await marks(), ['polyline']);
    await dialog().locator('.bd-list li').nth(1).hover();
    assert.deepEqual(await marks(), ['circle']);
    await shot('route-hover-fitting-1280x720');
    await dialog().locator('h2').hover();
    assert.deepEqual(await marks(), []);
    await dialog().locator('.bd-list li').nth(4).focus();
    assert.deepEqual(await marks(), ['polyline']);
    await t.page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
    assert.deepEqual(await ev(() => window.__app.overlay.layerIds().includes('breakdown')), false, 'the layer is gone with the dialog');
  });
});

describe('page and file', () => {
  test('This page lists every route of the page and its numbers equal the totals panel', async () => {
    await threePages();
    const panel = t.page.locator('#panel-totals [data-scope=page]');
    await panel.getByRole('button', { name: 'Breakdown of every route on this page' }).click();
    await dialog().waitFor();
    assert.deepEqual((await dialog().locator('.bd-route').allInnerTexts()).map(flatten), [
      `Route 1: ${EXAMPLE_TEXT}`,
      'Route 2: 4.00 m total = 4.00 m',
    ]);
    assert.equal(flatten(await dialog().locator('.bd-total').innerText()), flatten(await panel.locator('.tt-line').innerText()));
    assert.equal(flatten(await dialog().locator('.bd-counts').innerText()), flatten(await panel.locator('.tt-counts').innerText()));
    await shot('page-1280x720');
  });

  test('This file is grouped by page and its numbers equal the totals panel', async () => {
    await threePages();
    const panel = t.page.locator('#panel-totals [data-scope=file]');
    await panel.getByRole('button', { name: 'Breakdown of every route in this file' }).click();
    await dialog().waitFor();
    assert.deepEqual((await dialog().locator('.bd-page h3').allInnerTexts()), ['Page 1', 'Page 2', 'Page 3']);
    assert.equal(await dialog().locator('.bd-route').count(), 5);
    const texts = (await dialog().locator('.bd-route').allInnerTexts()).map(flatten);
    assert.equal(texts[0], `Route 1: ${EXAMPLE_TEXT}`);
    assert.equal(texts[2], 'Route 3: 5.00 m total = 2.00 m > 90° elbow right > 3.00 m');
    assert.equal(texts[4], 'Route 5: 1.50 m total = 0.50 m > 90° elbow right > 1.00 m');
    assert.equal(flatten(await dialog().locator('.bd-total').innerText()), flatten(await panel.locator('.tt-line').innerText()));
    assert.equal(flatten(await dialog().locator('.bd-counts').innerText()), flatten(await panel.locator('.tt-counts').innerText()));
    await shot('file-1280x720');
  });
});

describe('closing and changing underneath', () => {
  test('Esc closes the dialog and changes nothing, and a key typed there starts no tool', async () => {
    await onePage();
    await putRoute(0, 'Route 1', EXAMPLE);
    await settle();
    await rowNamed('Route 1').locator('.route-name').click();
    await settle();
    const before = await snapshot();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    await t.page.keyboard.press('t'); // the trace shortcut must not start a tool behind the dialog
    assert.equal(await ev(() => window.__app.tools.active.id), 'select');
    await t.page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
    assert.equal(await snapshot(), before);
  });

  test('undo while the dialog is open updates the numbers, and undoing the route closes it', async () => {
    await onePage();
    await putRoute(0, 'Route 1', EXAMPLE);
    await settle();
    await ev(() => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Lengthen', (d) => { d.pages[0].routes[0].points.at(-1).x += 2 * 10 * 72 / 25.4; });
    });
    await rowButton('Route 1').click();
    await dialog().waitFor();
    assert.equal(flatten(await dialog().locator('.bd-line').innerText()), '8.00 m total = 3.00 m > 90° elbow right > 2.00 m > 90° elbow left > 3.00 m');
    // The dialog is modal, so the page's own undo button and keys cannot be reached: the undo comes from the store, as a toast's Undo would.
    await ev(() => window.__app.store.undo());
    await t.page.waitForFunction(() => document.querySelector('.bd-line')?.textContent.startsWith('6.00 m total'));
    assert.equal(flatten(await dialog().locator('h2').innerText()), 'Route 1 \u2014 6.00 m total');
    await ev(() => window.__app.store.undo()); // the route itself goes
    await dialog().waitFor({ state: 'detached' });
    assert.equal(await ev(() => window.__app.store.activePage().routes.length), 0);
  });

  test('a route changed from another page of the file while open updates a file breakdown', async () => {
    await threePages();
    await t.page.locator('#panel-totals [data-scope=file]').getByRole('button', { name: /Breakdown/ }).click();
    await dialog().waitFor();
    await ev(() => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Delete route', (d) => { d.pages[2].routes.pop(); });
    });
    await t.page.waitForFunction(() => document.querySelectorAll('.bd-route').length === 4);
    const panel = t.page.locator('#panel-totals [data-scope=file]');
    assert.equal(flatten(await dialog().locator('.bd-total').innerText()), flatten(await panel.locator('.tt-line').innerText()));
  });
});

describe('rows of another page', () => {
  test('the button on a route of another page opens that route and leaves the page and selection alone', async () => {
    await threePages();
    const before = await snapshot();
    await rowButton('Route 5').click();
    await dialog().waitFor();
    assert.equal(flatten(await dialog().locator('h2').innerText()), 'Route 5 \u2014 1.50 m total, own scale 1:50');
    assert.equal(flatten(await dialog().locator('.bd-line').innerText()), '1.50 m total = 0.50 m > 90° elbow right > 1.00 m');
    assert.equal(await ev(() => window.__app.store.activePageIndex), 0, 'still on page 1');
    await shot('other-page-route-1280x720');
    await t.page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
    assert.equal(await snapshot(), before);
    await rowButton('Route 3').click();
    await dialog().waitFor();
    assert.equal(flatten(await dialog().locator('.bd-line').innerText()), '5.00 m total = 2.00 m > 90° elbow right > 3.00 m');
  });
});

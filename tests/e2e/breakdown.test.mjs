// End-to-end tests for Task 18 part 2: the breakdown buttons on route rows, the selected route and the totals, and the
// read-only dialog they open. Real clicks and keys; routes are put into the store for set-up only.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { launchApp, openFixtures } from './helpers.mjs';
import { A4, pdfFile, sheetName } from './files-helpers.mjs';
import { driver } from './route-helpers.mjs';

const SHOTS = process.env.SHOTS_DIR ?? tmpdir();
mkdirSync(SHOTS, { recursive: true });
const t = {};
const { ev, setScale, click, at } = driver(t);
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
    assert.equal(flatten(await dialog().locator('.bd-line').innerText()), '4.00 m total = 2.00 m > tee (straight), branch right > 2.00 m');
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
    assert.equal(texts[4], 'Route 5 (own scale 1:50): 1.50 m total = 0.50 m > 90° elbow right > 1.00 m');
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

  test('Ctrl+Z on the drawing while the dialog is open updates the numbers; undoing the route closes it', async () => {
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
    await click({ x: 700, y: 500 }); // the drawing, away from the route: the dialog does not block it
    await t.page.keyboard.press('Control+z');
    await t.page.waitForFunction(() => document.querySelector('.bd-line')?.textContent.startsWith('6.00 m total'));
    assert.equal(flatten(await dialog().locator('h2').innerText()), 'Route 1 \u2014 6.00 m total');
    await t.page.keyboard.press('Control+z'); // the route itself goes
    await dialog().waitFor({ state: 'detached' });
    assert.equal(await ev(() => window.__app.store.activePage().routes.length), 0);
  });

  test('deleting a route from the list while its dialog is open closes it', async () => {
    await onePage();
    await putRoute(0, 'Route 1', EXAMPLE);
    await putRoute(0, 'Route 2', [[0, 6], [2, 6]]);
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    await rowNamed('Route 1').getByRole('button', { name: 'Delete Route 1' }).click();
    await dialog().waitFor({ state: 'detached' });
    assert.deepEqual(await ev(() => window.__app.store.activePage().routes.map((r) => r.name)), ['Route 2']);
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

  test('opening another file with the real file input closes a file, a page and a route dialog', async () => {
    await threePages();
    const open = async (button) => {
      await button.click();
      await dialog().waitFor();
    };
    const second = await pdfFile(sheetName(2), [A4]);
    for (const button of [
      () => t.page.locator('#panel-totals [data-scope=file]').getByRole('button', { name: /Breakdown/ }),
      () => t.page.locator('#panel-totals [data-scope=page]').getByRole('button', { name: /Breakdown/ }),
      () => rowButton('Route 1'),
    ]) {
      await open(button());
      await t.page.setInputFiles('#file-input', [second]);
      await dialog().waitFor({ state: 'detached' });
      await t.page.waitForFunction(() => window.__app.store.project.documents.length === 2);
      await ev(() => window.__app.whenIdle());
      // Back to the first file for the next round, and remove the one just opened.
      await ev(() => {
        const { store } = window.__app;
        store.removeDocument(store.project.documents[1].id);
      });
      await settle();
    }
  });

  test('showing another file by its tab, or another page for a page view, closes the dialog', async () => {
    await threePages();
    await t.page.setInputFiles('#file-input', [await pdfFile(sheetName(2), [A4])]);
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 2);
    await ev(() => window.__app.whenIdle());
    await t.page.locator('#tabs .tab .tab-label').first().click();
    await t.page.waitForFunction(() => window.__app.store.project.documents[0].id === window.__app.store.activeDocId);
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    await t.page.locator('#tabs .tab .tab-label').nth(1).click();
    await dialog().waitFor({ state: 'detached' });
    await t.page.locator('#tabs .tab .tab-label').first().click();
    await settle();
    await t.page.locator('#panel-totals [data-scope=page]').getByRole('button', { name: /Breakdown/ }).click();
    await dialog().waitFor();
    await t.page.locator('.page-next').click();
    await dialog().waitFor({ state: 'detached' });
  });

  test('Esc and Close give the focus back to the button that opened the dialog, even if the list was redrawn', async () => {
    await onePage();
    await putRoute(0, 'Route 1', EXAMPLE);
    await putRoute(0, 'Route 2', [[0, 6], [2, 6]]);
    await settle();
    await rowButton('Route 2').click();
    await dialog().waitFor();
    await ev(() => { // redraws the list
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Rename route', (d) => { d.pages[0].routes[1].color = '#b42318'; });
    });
    await t.page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
    assert.equal(await ev(() => document.activeElement.getAttribute('aria-label')), 'Breakdown of Route 2');
    await rowButton('Route 1').click();
    await dialog().waitFor();
    await dialog().getByRole('button', { name: 'Close' }).click();
    await dialog().waitFor({ state: 'detached' });
    assert.equal(await ev(() => document.activeElement.getAttribute('aria-label')), 'Breakdown of Route 1');
  });
});

describe('the dialog beside the drawing', () => {
  test('it is docked at the bottom left of the drawing, about 420 px wide, and does not block the drawing', async () => {
    await onePage();
    await putRoute(0, 'Route 1', EXAMPLE);
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    const g = await ev(() => {
      const d = document.querySelector('dialog.breakdown-dialog').getBoundingClientRect();
      const s = document.getElementById('stage').getBoundingClientRect();
      return { dl: d.left - s.left, db: s.bottom - d.bottom, w: d.width, dr: d.right <= s.right, modal: document.querySelector('dialog.breakdown-dialog').matches(':modal') };
    });
    assert.equal(g.modal, false);
    assert.ok(g.dl >= 0 && g.dl <= 20 && g.db >= 0 && g.db <= 20, `docked ${JSON.stringify(g)}`);
    assert.ok(g.w > 380 && g.w <= 421, `width ${g.w}`);
    await click({ x: 600, y: 500 });
    assert.equal(await dialog().count(), 1, 'a click on the drawing leaves it open');
    await shot('docked-1280x720');
  });

  test('a click on a step centres the view on the free part of the drawing, right of the dialog, keeps the zoom, and changes no selection or history', async () => {
    await onePage();
    await putRoute(0, 'Route 1', EXAMPLE);
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    await ev(() => {
      const { viewport } = window.__app;
      viewport.zoomAt({ x: 0, y: 0 }, 4);
      viewport.panBy(-200, 0);
    });
    const before = await snapshot();
    const scale = await ev(() => window.__app.viewport.scale);
    await dialog().locator('.bd-list li').nth(2).click(); // the 2 m run from (3, 0) to (3, 2)
    const centre = await ev(({ M }) => {
      const { viewport } = window.__app;
      const s = viewport.toScreen({ x: 100 + 3 * M, y: 100 + 1 * M });
      const stage = document.getElementById('stage').getBoundingClientRect();
      const free = document.querySelector('dialog.breakdown-dialog').getBoundingClientRect().right - stage.left;
      return { dx: s.x - (free + viewport.stageWidth) / 2, dy: s.y - viewport.stageHeight / 2, scale: viewport.scale };
    }, { M });
    assert.ok(Math.abs(centre.dx) < 1.5 && Math.abs(centre.dy) < 1.5, `centred ${JSON.stringify(centre)}`);
    assert.equal(centre.scale, scale, 'zoom unchanged');
    assert.equal(await snapshot(), before, 'no selection or history change');
  });
});

describe('the dialog and the drawing on small windows', () => {
  const STAIRS = Array.from({ length: 12 }, (_, i) => [Math.ceil(i / 2), Math.floor(i / 2)]); // ten corners

  for (const [w, h] of [[1280, 720], [1024, 640], [900, 600]]) {
    test(`${w}x${h}: the dialog is capped, and no step's mark is under it after a click, at fit zoom and zoomed in`, async () => {
      await t.page.setViewportSize({ width: w, height: h });
      await onePage();
      await putRoute(0, 'Route 1', STAIRS);
      await settle();
      await ev(() => window.__app.viewport.fit());
      await rowButton('Route 1').click();
      await dialog().waitFor();
      const g = await ev(() => {
        const d = document.querySelector('dialog.breakdown-dialog').getBoundingClientRect();
        const s = document.getElementById('stage').getBoundingClientRect();
        return { w: d.width, h: d.height, sw: s.width, sh: s.height };
      });
      assert.ok(g.w <= 420.5 && g.w <= 0.45 * g.sw + 0.5, `width ${g.w} of ${g.sw}`);
      assert.ok(g.h <= 0.55 * g.sh + 0.5, `height ${g.h} of ${g.sh}`);
      const count = await dialog().locator('.bd-list li').count();
      assert.equal(count, 21);
      for (const zoomed of [false, true]) {
        if (zoomed) await ev(() => window.__app.viewport.zoomAt({ x: 300, y: 200 }, 3));
        const before = await dialog().evaluate((d) => { const r = d.getBoundingClientRect(); return [r.width, r.height, r.top]; });
        for (let i = 0; i < count; i++) {
          const li = dialog().locator('.bd-list li').nth(i);
          await li.scrollIntoViewIfNeeded();
          await li.click();
          const hit = await ev(() => {
            window.__app.overlay.flush();
            const mark = document.querySelector('[data-layer=breakdown] .bd-mark')?.getBoundingClientRect();
            const d = document.querySelector('dialog.breakdown-dialog').getBoundingClientRect();
            return { mark: mark && [mark.left, mark.top, mark.right, mark.bottom], d: [d.left, d.top, d.right, d.bottom], size: [d.width, d.height, d.top] };
          });
          assert.ok(hit.mark, `step ${i + 1} is marked`);
          const [ml, mt, mr, mb] = hit.mark;
          const [dl, dt, dr, db] = hit.d;
          assert.ok(!(ml < dr && dl < mr && mt < db && dt < mb), `step ${i + 1} (${zoomed ? 'zoomed' : 'fit'}) mark ${hit.mark.map(Math.round)} is under the dialog ${hit.d.map(Math.round)}`);
          assert.deepEqual(hit.size, before, 'the dialog keeps its size');
        }
      }
      await shot(`stairs-${w}x${h}`);
    });
  }

  test('1024x640: toasts stay clear of the dialog, and its Close button can be hit and clicked', async () => {
    await t.page.setViewportSize({ width: 1024, height: 640 });
    await onePage();
    await putRoute(0, 'Route 1', [[0, 0], [4, 0]]);
    await putRoute(0, 'Route 2', [[2, 0], [2, 3]]);
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    await rowNamed('Route 2').locator('.route-name').click(); // select the route that starts on Route 1: deleting it uncounts the tee
    await t.page.keyboard.press('Delete');
    await t.page.locator('#toasts .toast').first().waitFor();
    const rects = await ev(() => {
      const box = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
      return { dialog: box(document.querySelector('dialog.breakdown-dialog')), toasts: [...document.querySelectorAll('#toasts .toast')].map(box) };
    });
    assert.ok(rects.toasts.length >= 1);
    for (const [l, t0, r, b] of rects.toasts) {
      const [dl, dt, dr, db] = rects.dialog;
      assert.ok(!(l < dr && dl < r && t0 < db && dt < b), `toast ${[l, t0, r, b].map(Math.round)} covers the dialog ${rects.dialog.map(Math.round)}`);
    }
    await shot('toasts-1024x640');
    const close = dialog().getByRole('button', { name: 'Close' });
    const box = await close.boundingBox();
    assert.equal(await ev(({ x, y }) => document.elementFromPoint(x, y)?.textContent, { x: box.x + box.width / 2, y: box.y + box.height / 2 }), 'Close');
    await close.click();
    await dialog().waitFor({ state: 'detached' });
    assert.equal(await ev(() => document.getElementById('toasts').style.cssText), '', 'the toasts go back to their place');
  });
});

describe('the totals buttons', () => {
  for (const [w, h] of [[1280, 720], [1024, 640], [900, 600]]) {
    test(`${w}x${h}: no button overlaps Export or another, and a real click on each opens its dialog`, async () => {
      await t.page.setViewportSize({ width: w, height: h });
      await threePages();
      const boxes = await ev(() => [...document.querySelectorAll('#panel-totals button')].map((b) => {
        const r = b.getBoundingClientRect();
        return { name: b.getAttribute('aria-label') ?? b.textContent, l: r.left, r: r.right, t: r.top, b: r.bottom };
      }));
      assert.ok(boxes.length >= 3, 'Export and two breakdown buttons');
      for (const a of boxes) for (const c of boxes) {
        if (a !== c) assert.ok(!(a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b), `${a.name} overlaps ${c.name}`);
      }
      for (const name of ['Breakdown of every route in this file', 'Breakdown of every route on this page']) {
        const button = t.page.getByRole('button', { name });
        const box = await button.boundingBox();
        const top = await ev(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label'), { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        assert.equal(top, name, 'nothing is on top of the button');
        await button.click();
        await dialog().waitFor();
        await t.page.keyboard.press('Escape');
        await dialog().waitFor({ state: 'detached' });
      }
      if (w === 1280) await shot('totals-1280x720');
    });
  }
});

describe('what the steps say', () => {
  test('a note says so when the rounded steps do not add up to the rounded total', async () => {
    await onePage();
    await putRoute(0, 'Route 1', [[0, 0], [1.004, 0], [1.004, 1.004], [2.008, 1.004]]);
    await putRoute(0, 'Route 2', EXAMPLE);
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    assert.match(flatten(await dialog().locator('.bd-line').innerText()), /^3\.01 m total = 1\.00 m > 90° elbow right > 1\.00 m > 90° elbow left > 1\.00 m$/);
    assert.equal(flatten(await dialog().locator('.bd-rounding').innerText()), 'Each step is rounded to 0.01 m, so they may not add up exactly.');
    await shot('rounding-1280x720');
    await t.page.keyboard.press('Escape');
    await rowButton('Route 2').click();
    await dialog().waitFor();
    assert.equal(await dialog().locator('.bd-rounding').count(), 0, 'no note when they add up');
  });

  test('the page and file lists name an own scale after the route name', async () => {
    await onePage();
    await putRoute(0, 'Route 1', EXAMPLE);
    await putRoute(0, 'Route 2', [[0, 6], [2, 6], [2, 8]], { n: 50 });
    await settle();
    await t.page.locator('#panel-totals [data-scope=file]').getByRole('button', { name: /Breakdown/ }).click();
    await dialog().waitFor();
    assert.deepEqual((await dialog().locator('.bd-route').allInnerTexts()).map(flatten), [
      `Route 1: ${EXAMPLE_TEXT}`,
      'Route 2 (own scale 1:50): 2.00 m total = 1.00 m > 90° elbow right > 1.00 m',
    ]);
  });

  test('a long route name keeps at least 14 characters in its row at 1280x720', async () => {
    await onePage();
    const long = 'Basement Sample Pipe Run A Long Name';
    await putRoute(0, long, EXAMPLE);
    await settle();
    const fit = await ev(() => {
      const name = document.querySelector('#panel-routes .route-name');
      const probe = document.createElement('span');
      probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${getComputedStyle(name).font}`;
      probe.textContent = name.textContent.slice(0, 14);
      document.body.appendChild(probe);
      const need = probe.getBoundingClientRect().width;
      probe.remove();
      return { have: name.clientWidth, need, title: name.title };
    });
    assert.ok(fit.have >= fit.need, `the name has ${fit.have}px, 14 characters need ${fit.need}px`);
    assert.equal(fit.title, long);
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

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
/** The table rows of the dialog as "1 | 3.00 | 90° elbow right"; the DN fields are left out. */
const lines = (table = dialog()) => table.locator('.bd-table tbody tr').evaluateAll((all) => all.map((tr) => [...tr.cells].filter((c, i) => i !== 2).map((c) => c.textContent).join(' | ')));
const tableRow = (i) => dialog().locator('.bd-table tbody tr').nth(i);
const headline = async () => flatten(await dialog().locator('.bd-headline').innerText());
const title = async () => flatten(await dialog().locator('h2').innerText());
const scaleButton = () => dialog().getByRole('button', { name: 'Scale for this route' });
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
const EXAMPLE_LINE = '6.00 m total / 2 × 90°';
const EXAMPLE_ROWS = ['1 | 3.00 | 90° elbow right', '2 | 2.00 | 90° elbow left', '3 | 1.00 | End'];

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
    assert.equal(await title(), 'Route 2');
    assert.equal(await headline(), '2.00 m total');
    await t.page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
    await rowButton('Route 1').click();
    await dialog().waitFor();
    assert.equal(await title(), 'Route 1');
    assert.equal(await headline(), EXAMPLE_LINE);
    assert.deepEqual(await dialog().locator('.bd-table th').allInnerTexts(), ['Run', 'Length (m)', 'DN', 'Fitting at its end']);
    assert.deepEqual(await lines(), EXAMPLE_ROWS);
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
    assert.deepEqual(names, [`Change colour of ${long}`, `Rename ${long}`, `Breakdown of ${long}`, `Delete ${long}`]);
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
    assert.deepEqual(await lines(), EXAMPLE_ROWS);
  });

  test('a branch with a tee, and the route that ends on it', async () => {
    await onePage();
    await putRoute(0, 'Route 1', [[0, 0], [4, 0]]);
    await putRoute(0, 'Route 2', [[2, 0], [2, 3]]);
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    assert.equal(await headline(), '4.00 m total / 1 tee (str)');
    assert.deepEqual(await lines(), ['1 | 2.00 | Tee (straight), branch right', '2 | 2.00 | End']);
    await shot('route-tee-main-1280x720');
    await t.page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
    await rowButton('Route 2').click();
    await dialog().waitFor();
    assert.equal(await headline(), '3.00 m total');
    assert.deepEqual(await lines(), [' |  | Starts on Route 1', '1 | 3.00 | End']);
    assert.equal(await dialog().locator('.bd-item[data-kind=note][tabindex]').count(), 0);
    assert.equal(await dialog().locator('.bd-item[data-kind=note]').count(), 1);
  });

  test('the icons show the inlet at the left, the way through in the accent colour and the third opening in grey', async () => {
    await onePage();
    await putRoute(0, 'Route 1', [[0, 0], [4, 0], [4, 3]]);
    await putRoute(0, 'Route 2', [[2, 0], [2, -3]]); // left of the way Route 1 runs
    await putRoute(0, 'Route 3', [[4, 0], [6, 0]]); // carries on the way Route 1 arrives at its corner
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    const icons = await dialog().locator('.bd-table .bd-icon').evaluateAll((all) => all.map((svg) => [...svg.querySelectorAll('path')].map((p) => `${p.getAttribute('class')} ${p.getAttribute('d')}`)));
    assert.deepEqual(icons, [
      ['bd-icon-other M8 8V1', 'bd-icon-route M1 8H15'],
      ['bd-icon-other M8 8H15', 'bd-icon-route M1 8H8V15'],
    ]);
    assert.deepEqual(await lines(), ['1 | 2.00 | Tee (straight), branch left', '2 | 2.00 | Tee (branch) right, inlet at straight', '3 | 3.00 | End']);
  });

  test('a route with its own scale uses it, and the ruler button is in the accent colour and says so', async () => {
    await onePage();
    await putRoute(0, 'Route 1', [[0, 0], [4, 0], [4, 2]], { n: 50 });
    await putRoute(0, 'Route 2', EXAMPLE);
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    assert.equal(await title(), 'Route 1');
    assert.equal(await headline(), '3.00 m total / 1 × 90°');
    assert.equal(await scaleButton().getAttribute('title'), 'Scale for this route. Own scale, 1:50');
    assert.equal(await scaleButton().innerText(), '');
    const colour = () => scaleButton().evaluate((b) => getComputedStyle(b).color);
    const accent = await colour();
    await shot('route-own-scale-1280x720');
    await scaleButton().click();
    await t.page.locator('.rscale-pop').waitFor();
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.locator('.rscale-pop').count(), 0);
    await rowButton('Route 2').click();
    await dialog().waitFor();
    assert.equal(await scaleButton().getAttribute('title'), 'Scale for this route. Uses the page scale, 1:100');
    assert.notEqual(await colour(), accent);
  });

  test('a route without a scale shows paper millimetres', async () => {
    await onePage();
    await putRoute(0, 'Route 1', [[0, 0], [2, 0], [2, 1]], { n: null });
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    assert.match(await headline(), /^\d+\.\d mm on paper \/ 1 × 90°$/);
    assert.deepEqual(await dialog().locator('.bd-table th').allInnerTexts(), ['Run', 'Length (mm)', 'DN', 'Fitting at its end']);
    assert.match((await lines())[0], /^1 \| \d+\.\d \| 90° elbow right$/);
    assert.equal(await scaleButton().evaluate((b) => b.classList.contains('is-own')), true);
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
    assert.deepEqual(await lines(), EXAMPLE_ROWS);
  });

  test('hovering or focusing a row marks that run or fitting on the drawing', async () => {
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
    await tableRow(1).hover(); // the second run and the elbow at its end
    assert.deepEqual(await marks(), ['polyline', 'circle']);
    await shot('route-hover-fitting-1280x720');
    await tableRow(2).hover();
    assert.deepEqual(await marks(), ['polyline']);
    await dialog().locator('h2').hover();
    assert.deepEqual(await marks(), []);
    await tableRow(2).focus();
    assert.deepEqual(await marks(), ['polyline']);
    await ev(() => { // a change elsewhere keeps the focus on the row
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Recolour', (d) => { d.pages[0].routes[0].color = '#b42318'; });
    });
    assert.equal(await ev(() => document.activeElement.textContent), '31.00End');
    await t.page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
    assert.deepEqual(await ev(() => window.__app.overlay.layerIds().includes('breakdown')), false, 'the layer is gone with the dialog');
  });
});

/** The total of a block of the totals panel written as the dialog writes it: "This page: 2 routes, 19.40 m". */
const totalLine = (panel) => panel.evaluate((n) => `${n.querySelector('.tt-label').textContent}: ${n.querySelector('.tt-routes').textContent}, ${n.querySelector('.tt-big').textContent}`);

describe('page and file', () => {
  const toggle = (name) => dialog().getByRole('button', { name: new RegExp(`^${name} `) });
  const listed = () => dialog().locator('.bd-route').evaluateAll((all) => all.map((li) => [
    li.querySelector('.bd-toggle-name').textContent, li.querySelector('.bd-toggle-length').textContent, li.querySelector('.bd-route-counts').textContent,
  ].join(' | ')));
  const height = async () => (await dialog().boundingBox()).height;

  test('This page lists every route of the page, closed, and its numbers equal the totals panel', async () => {
    await threePages();
    const panel = t.page.locator('#panel-totals [data-scope=page]');
    await panel.getByRole('button', { name: 'Breakdown of every route on this page' }).click();
    await dialog().waitFor();
    assert.deepEqual(await listed(), ['Route 1 | 6.00 m | 2 × 90°', 'Route 2 | 4.00 m | no fittings']);
    assert.equal(await dialog().locator('.bd-table:visible').count(), 0);
    assert.equal(flatten(await dialog().locator('.bd-total').innerText()), await totalLine(panel));
    assert.equal(flatten(await dialog().locator('.bd-counts').innerText()), flatten(await panel.locator('.tt-counts').innerText()));
    const before = await height();
    await toggle('Route 1').click();
    assert.equal(await toggle('Route 1').getAttribute('aria-expanded'), 'true');
    assert.deepEqual(await lines(), [...EXAMPLE_ROWS, '1 | 4.00 | End'], 'both tables exist');
    assert.equal(await dialog().locator('.bd-table:visible').count(), 1);
    assert.equal(await height(), before, 'the panel keeps its size');
    assert.equal(await dialog().locator('.bd-strip, .bd-item[tabindex]').count(), 0, 'no strip and nothing to mark');
    await shot('page-1280x720');
  });

  test('This file is grouped by page, keeps opened routes open through a change, and its numbers equal the totals panel', async () => {
    await threePages();
    const panel = t.page.locator('#panel-totals [data-scope=file]');
    await panel.getByRole('button', { name: 'Breakdown of every route in this file' }).click();
    await dialog().waitFor();
    assert.deepEqual((await dialog().locator('.bd-page h3').allInnerTexts()), ['Page 1', 'Page 2', 'Page 3']);
    assert.deepEqual(await listed(), [
      'Route 1 | 6.00 m | 2 × 90°', 'Route 2 | 4.00 m | no fittings', 'Route 3 | 5.00 m | 1 × 90°', 'Route 4 | 5.00 m | no fittings',
      'Route 5 | 1.50 m | 1 × 90°   own scale 1:50',
    ]);
    assert.equal(flatten(await dialog().locator('.bd-total').innerText()), await totalLine(panel));
    assert.equal(flatten(await dialog().locator('.bd-counts').innerText()), flatten(await panel.locator('.tt-counts').innerText()));
    await toggle('Route 3').focus();
    await t.page.keyboard.press('Enter');
    await ev(() => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Recolour', (d) => { d.pages[0].routes[0].color = '#b42318'; });
    });
    assert.equal(await toggle('Route 3').getAttribute('aria-expanded'), 'true');
    assert.equal(await dialog().locator('.bd-table:visible').count(), 1);
    assert.equal(await ev(() => document.activeElement.querySelector('.bd-toggle-name')?.textContent), 'Route 3');
    await shot('file-1280x720');
    await toggle('Route 3').click();
    assert.equal(await dialog().locator('.bd-table:visible').count(), 0);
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
    assert.equal(await headline(), '8.00 m total / 2 × 90°');
    await click({ x: 700, y: 500 }); // the drawing, away from the route: the dialog does not block it
    await t.page.keyboard.press('Control+z');
    await t.page.waitForFunction(() => document.querySelector('.bd-headline')?.textContent.startsWith('6.00 m total'));
    assert.equal(await headline(), EXAMPLE_LINE);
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
    assert.equal(flatten(await dialog().locator('.bd-total').innerText()), await totalLine(panel));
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

  test('a click on a row zooms to its run with some drawing around it, right of the dialog, and changes no selection or history', async () => {
    await onePage();
    await putRoute(0, 'Route 1', EXAMPLE);
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    const before = await snapshot();
    const place = (from, to) => ev(({ M, from, to }) => {
      const { viewport } = window.__app;
      const [a, b] = [from, to].map(([x, y]) => viewport.toScreen({ x: 100 + x * M, y: 100 + y * M }));
      const stage = document.getElementById('stage').getBoundingClientRect();
      const free = document.querySelector('dialog.breakdown-dialog').getBoundingClientRect().right - stage.left;
      return { dx: (a.x + b.x) / 2 - (free + viewport.stageWidth) / 2, dy: (a.y + b.y) / 2 - viewport.stageHeight / 2, left: Math.min(a.x, b.x) - free, right: viewport.stageWidth - Math.max(a.x, b.x),
        top: Math.min(a.y, b.y), bottom: viewport.stageHeight - Math.max(a.y, b.y), scale: viewport.scale, around: 45 * viewport.scale };
    }, { M, from, to });
    for (const [row, from, to] of [[1, [3, 0], [3, 2]], [0, [0, 0], [3, 0]]]) {
      await tableRow(row).locator('td').nth(1).click();
      const p = await place(from, to);
      assert.ok(Math.abs(p.dx) < 1.5 && Math.abs(p.dy) < 1.5, `centred ${JSON.stringify(p)}`);
      for (const side of ['left', 'right', 'top', 'bottom']) assert.ok(p[side] >= p.around - 1, `room at the ${side} ${JSON.stringify(p)}`);
      assert.ok(Math.min(p.left, p.top) < p.around + 40, `no closer look is possible ${JSON.stringify(p)}`);
      assert.equal(await ev(() => document.activeElement.className), 'bd-dn', 'ready to type its size');
    }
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
      assert.ok(g.h <= g.sh - 24 + 0.5, `height ${g.h} of ${g.sh}`);
      const count = await dialog().locator('.bd-table tbody tr').count();
      assert.equal(count, 11);
      for (const zoomed of [false, true]) {
        if (zoomed) await ev(() => window.__app.viewport.zoomAt({ x: 300, y: 200 }, 3));
        const before = await dialog().evaluate((d) => { const r = d.getBoundingClientRect(); return [r.width, r.height, r.top]; });
        for (let i = 0; i < count; i++) {
          const li = tableRow(i);
          await li.scrollIntoViewIfNeeded();
          await li.locator('td').nth(1).click(); // the DN field is a control of its own
          const hit = await ev(() => {
            window.__app.overlay.flush();
            const mark = document.querySelector('[data-layer=breakdown] .bd-mark')?.getBoundingClientRect();
            const d = document.querySelector('dialog.breakdown-dialog').getBoundingClientRect();
            return { mark: mark && [mark.left, mark.top, mark.right, mark.bottom], d: [d.left, d.top, d.right, d.bottom], size: [d.width, d.height, d.top] };
          });
          assert.ok(hit.mark, `row ${i + 1} is marked`);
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
  test('there is no rounding note, even when the shown runs do not add up to the shown total', async () => {
    await onePage();
    await putRoute(0, 'Route 1', [[0, 0], [1.004, 0], [1.004, 1.004], [2.008, 1.004]]);
    await settle();
    await rowButton('Route 1').click();
    await dialog().waitFor();
    assert.equal(await headline(), '3.01 m total / 2 × 90°');
    assert.deepEqual(await lines(), ['1 | 1.00 | 90° elbow right', '2 | 1.00 | 90° elbow left', '3 | 1.00 | End']);
    assert.doesNotMatch(await dialog().innerText(), /rounded/);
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
    assert.equal(await title(), 'Route 5');
    assert.deepEqual(await lines(), ['1 | 0.50 | 90° elbow right', '2 | 1.00 | End']);
    assert.equal(await ev(() => window.__app.store.activePageIndex), 0, 'still on page 1');
    await shot('other-page-route-1280x720');
    await t.page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
    assert.equal(await snapshot(), before);
    await rowButton('Route 3').click();
    await dialog().waitFor();
    assert.equal(await headline(), '5.00 m total / 1 × 90°');
  });
});

describe('a long route', () => {
  /** A staircase of 22 runs with three branches: tees (straight) and, on the first corner, a tee (branch). */
  async function longRoute() {
    await onePage();
    const stairs = Array.from({ length: 23 }, (_, i) => [Math.ceil(i / 2) * 1.6, Math.floor(i / 2) * 1.1]);
    await putRoute(0, 'Sample riser', stairs);
    await putRoute(0, 'Branch', [[0.8, 0], [0.8, -1]]);
    await putRoute(0, 'Corner branch', [[1.6, 0], [3, 0]]);
    await settle();
    await rowButton('Sample riser').click();
    await dialog().waitFor();
  }
  const geometry = () => ev(() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect();
    const scroll = document.querySelector('.bd-scroll');
    const shown = [...scroll.querySelectorAll('tbody tr')].filter((tr) => tr.getBoundingClientRect().bottom <= scroll.getBoundingClientRect().bottom + 0.5);
    return {
      shown: shown.length, sideways: scroll.scrollWidth > scroll.clientWidth, scrolls: scroll.scrollHeight > scroll.clientHeight,
      head: box('.bd-table th').top - box('.bd-scroll').top, close: box('.breakdown-dialog .dialog-actions button').bottom <= box('dialog.breakdown-dialog').bottom,
      headline: box('.bd-headline').height, height: box('dialog.breakdown-dialog').height, stage: box('#stage').height,
    };
  });

  test('15 rows show, only the table scrolls, its header stays and Close is in view', async () => {
    await t.page.setViewportSize({ width: 1920, height: 1080 });
    await longRoute();
    assert.equal((await lines()).length, 23, '22 runs, one of them cut in two by a tee');
    let g = await geometry();
    assert.deepEqual([g.shown, g.scrolls, g.sideways, g.close], [15, true, false, true]);
    assert.ok(g.headline < 24, 'the totals are on one line');
    await dialog().locator('.bd-scroll').evaluate((n) => { n.scrollTop = n.scrollHeight; });
    g = await geometry();
    assert.ok(Math.abs(g.head) < 1, `the header stays at the top: ${g.head}`);
    await shot('long-route-1920x1080');
  });

  test('a low drawing area caps the panel and the table shrinks', async () => {
    await t.page.setViewportSize({ width: 900, height: 600 });
    await longRoute();
    const g = await geometry();
    assert.ok(g.height <= g.stage - 24 + 0.5 && g.shown < 15, JSON.stringify(g));
    assert.deepEqual([g.scrolls, g.sideways, g.close], [true, false, true]);
    await shot('long-route-900x600');
  });

  test('the strip draws the route to scale with its fittings, round distances that do not touch, and a legend of what is there', async () => {
    await longRoute();
    const strip = dialog().locator('.bd-strip svg');
    assert.equal(await strip.getAttribute('role'), 'img');
    assert.match(await strip.getAttribute('aria-label'), /^Sample riser to scale, [\d.]+ m: 20 × 90°, 1 tee \(straight\), 1 tee \(branch\)$/);
    assert.deepEqual(await dialog().locator('.bd-legend span').allInnerTexts(), ['elbow', 'tee (str)', 'tee (br)']);
    assert.deepEqual([await strip.locator('circle').count(), await strip.locator('.bd-strip-tee-straight').count(), await strip.locator('.bd-strip-tee-branch').count()], [20, 1, 1]);
    const labels = await strip.locator('text').evaluateAll((all) => all.map((n) => { const r = n.getBoundingClientRect(); return { text: n.textContent, l: r.left, r: r.right }; }));
    assert.ok(labels.length >= 3 && labels.length <= 6, labels.map((l) => l.text).join());
    assert.equal(labels[0].text, '0');
    assert.match(labels.at(-1).text, / m$/);
    for (let i = 1; i < labels.length; i++) assert.ok(labels[i].l > labels[i - 1].r, `${labels[i - 1].text} touches ${labels[i].text}`);
    const first = Number((await strip.locator('.bd-strip-tee-straight').getAttribute('x1')).replace('%', ''));
    assert.ok(Math.abs(first - (0.8 / 29.7) * 100) < 0.05, `the first tee is 0.8 m along: ${first}%`);
  });
});

describe('the DN field', () => {
  const field = (i) => dialog().locator('.bd-dn').nth(i);
  const stored = () => ev(() => window.__app.store.activePage().routes.map((r) => r.markers.filter((m) => m.kind === 'size').map((m) => m.dn)));
  const start = async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await putRoute(0, 'Main', [[2 * M, 2 * M], [6 * M, 2 * M], [6 * M, 5 * M], [9 * M, 5 * M]]);
    await settle();
    await rowButton('Main').click();
  };

  test('is empty until typed in; Enter goes to the next run; each size is one undo step', async () => {
    await start();
    assert.deepEqual(await dialog().locator('.bd-dn').evaluateAll((all) => all.map((f) => f.value)), ['', '', '']);
    const before = await headline();
    await field(0).click();
    await t.page.keyboard.type('150');
    await t.page.keyboard.press('Enter');
    await t.page.keyboard.type('100');
    await t.page.keyboard.press('Tab');
    assert.deepEqual(await stored(), [[150, 100]]);
    assert.equal(await headline(), before);
    await shot('dn-field');
    await dialog().getByRole('button', { name: 'Close' }).click();
    await rowButton('Main').click();
    assert.deepEqual(await dialog().locator('.bd-dn').evaluateAll((all) => all.map((f) => f.value)), ['150', '100', '']);
    await t.page.getByRole('button', { name: /^Undo/ }).click();
    assert.deepEqual(await stored(), [[150]]);
    assert.equal(await field(1).inputValue(), '');
  });

  const values = () => dialog().locator('.bd-dn').evaluateAll((all) => all.map((f) => f.value));
  const view = () => ev(() => { const v = window.__app.viewport; return [v.scale, v.tx, v.ty].join(); });
  /** The runs that offer to take a size, with the arrows shown: ["2 above below"]. */
  const offers = () => dialog().locator('.bd-size').evaluateAll((all) => all.map((c, i) => [i + 1, ...[...c.querySelectorAll('.bd-take')].filter((b) => b.offsetWidth).map((b) => (/above/.test(b.title) ? 'above' : 'below'))].join(' ')));

  test('clicking or typing in it does not move the drawing or use a tool key; Esc takes back what was typed', async () => {
    await start();
    const before = await view();
    await field(2).click();
    await t.page.keyboard.type('65 t');
    assert.equal(await view(), before);
    assert.equal(await ev(() => window.__app.tools.active.id), 'select');
    assert.equal(await t.page.locator('.bd-mark').count() > 0, true, 'its run is marked on the drawing');
    await t.page.keyboard.press('Escape');
    assert.equal(await field(2).inputValue(), '');
    assert.equal(await dialog().count(), 1);
    await t.page.keyboard.press('Escape');
    assert.equal(await dialog().count(), 0);
  });

  test('typing from run to run: digits are completed, Enter zooms to the next run, = repeats the size above', async () => {
    await start();
    await tableRow(0).locator('td').nth(0).click();
    const first = await view();
    const tags = () => t.page.locator('[data-layer=routes] .labels:visible').count();
    assert.equal(await tags(), 0, 'no length tag over the printed sizes while typing');
    await t.page.keyboard.type('1');
    assert.equal(await field(0).inputValue(), '100');
    await t.page.keyboard.type('5'); // replaces the added digits
    assert.equal(await field(0).inputValue(), '15');
    await t.page.keyboard.type('0');
    await t.page.keyboard.press('Enter');
    assert.notEqual(await view(), first, 'the drawing went to run 2');
    await t.page.keyboard.press('=');
    await t.page.keyboard.type('6');
    await t.page.keyboard.press('Backspace');
    assert.equal(await field(2).inputValue(), '6', 'the added digit can be taken away');
    await t.page.keyboard.press('Backspace');
    await t.page.keyboard.type('8');
    await t.page.keyboard.press('Enter');
    assert.deepEqual(await values(), ['150', '150', '80']);
    assert.deepEqual(await stored(), [[150, 150, 80]]);
    await field(2).click();
    await t.page.keyboard.press('ArrowUp');
    assert.equal(await ev(() => document.activeElement.dataset.run), '2');
    await dialog().getByRole('button', { name: 'Close' }).click();
    assert.equal(await tags(), 1, 'the tags are back');
  });

  test('an odd size is rounded to the nearest one, and it says so', async () => {
    await start();
    await field(0).fill('63');
    await field(0).press('Enter');
    assert.equal(await field(0).inputValue(), '65');
    assert.deepEqual(await stored(), [[65]]);
    assert.match(await t.page.locator('#toasts').innerText(), /63 rounded to DN 65/);
  });

  test('an empty field offers the size above and below; one button fills all empty ones in one step', async () => {
    await start();
    assert.deepEqual(await offers(), ['1', '2', '3']);
    assert.equal(await dialog().locator('.bd-fill:visible').count(), 0, 'nothing to fill from');
    await field(0).fill('150');
    await field(0).press('Tab');
    await field(2).fill('80');
    await field(2).press('Tab');
    assert.deepEqual(await offers(), ['1', '2 above below', '3']);
    await shot('dn-inherit');
    const before = await view();
    await dialog().getByRole('button', { name: 'Run 2: same as the run below, 80' }).click();
    assert.deepEqual(await stored(), [[150, 80, 80]].map((r) => r.sort((a, b) => b - a)));
    assert.deepEqual(await values(), ['150', '80', '80']);
    assert.equal(await view(), before);
    assert.deepEqual(await offers(), ['1', '2', '3']);
    await field(0).fill('');
    await field(0).press('Tab');
    await field(1).fill('');
    await field(1).press('Tab');
    await dialog().getByRole('button', { name: 'Fill 2 empty DN' }).click();
    assert.deepEqual(await values(), ['80', '80', '80']);
    await t.page.getByRole('button', { name: /^Undo/ }).click();
    assert.deepEqual(await values(), ['', '', '80'], 'one undo step');
  });

  test('a size that is no number in range is refused; an emptied field clears the size', async () => {
    await start();
    await field(0).fill('80');
    await field(0).press('Enter');
    await field(0).fill('abc');
    await field(0).press('Tab');
    assert.equal(await field(0).getAttribute('aria-invalid'), 'true');
    assert.deepEqual(await stored(), [[80]]);
    await field(0).fill('');
    await field(0).press('Tab');
    assert.deepEqual(await stored(), [[]]);
  });

  test('works in the breakdown of a page and of the file', async () => {
    await start();
    await dialog().getByRole('button', { name: 'Close' }).click();
    for (const [name, dn] of [[/every route on this page/, '50'], [/every route in this file/, '40']]) {
      const button = t.page.getByRole('button', { name });
      if (!(await button.count())) continue;
      await button.first().click();
      await dialog().locator('.bd-toggle').first().click();
      await field(1).fill(dn);
      await field(1).press('Enter');
      assert.deepEqual(await stored(), [[Number(dn)]]);
      await dialog().getByRole('button', { name: 'Close' }).click();
    }
    assert.deepEqual(await stored(), [[40]]);
  });
});

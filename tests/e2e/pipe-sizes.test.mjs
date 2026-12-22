// End-to-end tests for the DN column: trace on the pipe-sizes drawing with real clicks, read the sizes in the breakdown,
// correct one, undo, save and load, and export.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { launchApp, openFixtures, waitIdle } from './helpers.mjs';
import { csvLines, driver, exportCsv } from './route-helpers.mjs';

const SHOTS = process.env.SHOTS_DIR ?? tmpdir();
mkdirSync(SHOTS, { recursive: true });
const t = {};
const { ev, routes, click, press, setScale, addRoute, viewModes } = driver(t);

before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1440, height: 900 } }));
});
after(async () => {
  assert.deepEqual(t.problems, [], 'no console errors or failed requests');
  await t.close();
});
afterEach(async () => {
  await t.page.setViewportSize({ width: 1440, height: 900 });
  await ev(() => {
    const { store, tools } = window.__app;
    tools.use('select');
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
  });
  await waitIdle(t);
  await t.page.waitForTimeout(600); // the panel ignores presses for a moment after a click that redrew the list
});

const dialog = () => t.page.locator('dialog.breakdown-dialog');
const cells = () => dialog().locator('.bd-dn');
const values = () => cells().allTextContents();
const rows = () => dialog().locator('.bd-table tbody tr').evaluateAll((all) => all.map((tr) => [...tr.cells].map((c) => c.textContent).join(' | ')));
const breakdownOf = (name) => t.page.locator('#panel-routes').getByRole('button', { name: `Breakdown of ${name}` }).click();
const pop = () => t.page.locator('.size-pop');
const shot = (name) => t.page.screenshot({ path: `${SHOTS}/${name}.png` });

/** Traces one route with real clicks and Enter. */
async function trace(points) {
  await viewModes.route(points);
  await ev(() => window.__app.snapUi && window.__app.snap.whenReady());
  await press('t');
  for (const p of points) await click(p);
  await press('Enter');
  await press('Escape');
}

const MAIN = [{ x: 100, y: 420 }, { x: 400, y: 420 }, { x: 700, y: 420 }, { x: 1000, y: 420 }];

async function open() {
  await openFixtures(t, 'pipe-sizes');
  await setScale(100);
  await ev(() => window.__app.snap.whenReady());
}

describe('pipe sizes', () => {
  test('the column holds the sizes read from the drawing, split where the user\u2019s point is at a change of size', async () => {
    await open();
    await trace(MAIN);
    assert.equal((await routes())[0].points.length, 4);
    await breakdownOf('Route 1');
    await cells().first().waitFor();
    assert.deepEqual(await values(), ['150', '100']);
    const text = await rows();
    assert.match(text[0], /^1a \| 10\.58 \| 150 \| Size change$/);
    assert.match(text[1], /^1b \| 21\.17 \| 100 \| End$/);
    assert.equal(await dialog().locator('.bd-table th').nth(2).textContent(), 'DN');
    assert.equal(await cells().first().getAttribute('title'), 'Label \u201cDN 150 TEST\u201d');
    assert.equal(await dialog().locator('.bd-table caption').count(), 0, 'nothing here is a guess');
    assert.equal(await dialog().locator('.bd-table tbody tr').first().locator('svg').count(), 0, 'no fitting icon on a size change');
    assert.match(await dialog().locator('.bd-headline').innerText(), /no fittings|total/);
    await shot('sizes-1440');
    await t.page.setViewportSize({ width: 1024, height: 700 });
    await t.page.waitForTimeout(200);
    const lengths = await dialog().locator('.bd-table tbody td:nth-child(2)').evaluateAll((all) => all.map((c) => c.getBoundingClientRect().height));
    assert.ok(lengths.every((h) => h < 30), `lengths do not wrap: ${lengths}`);
    assert.ok(await dialog().locator('.bd-scroll').evaluate((n) => n.scrollWidth <= n.clientWidth), 'nothing sticks out sideways');
    await shot('sizes-1024');
  });

  test('a branch and a parallel pipe each get their own size', async () => {
    await open();
    for (const points of [[{ x: 400, y: 420 }, { x: 400, y: 200 }], [{ x: 700, y: 420 }, { x: 700, y: 620 }], [{ x: 100, y: 724 }, { x: 600, y: 724 }], [{ x: 720, y: 160 }, { x: 1080, y: 160 }]]) await trace(points);
    const seen = [];
    for (const name of ['Route 1', 'Route 2', 'Route 3', 'Route 4']) {
      await breakdownOf(name);
      await cells().first().waitFor();
      seen.push(await values());
      if (name === 'Route 2') {
        assert.equal(await cells().first().getAttribute('title'), 'Drawn as wide as DN 50 pipes');
        assert.ok(await cells().first().evaluate((n) => n.classList.contains('is-guess')));
        assert.equal(await dialog().locator('.bd-table caption').textContent(), '~ is a best guess.');
      }
    }
    assert.deepEqual(seen, [['50'], ['~50'], ['32'], ['65']]);
  });

  test('a size is corrected in a popover, is one undo step, and can be given back to the app', async () => {
    await open();
    await trace(MAIN);
    await breakdownOf('Route 1');
    await cells().nth(1).click();
    await pop().waitFor();
    assert.equal(await pop().locator('input[type=number]').inputValue(), '100');
    assert.equal(await pop().getByRole('button', { name: 'Use the app\u2019s guess' }).count(), 0);
    await pop().locator('input[type=number]').fill('5');
    await pop().getByRole('button', { name: 'Set' }).click();
    assert.equal(await pop().locator('.size-error').textContent(), 'Type a whole number from 10 to 2400.');
    await pop().locator('input[type=number]').fill('80');
    await shot('sizes-popover');
    await t.page.keyboard.press('Enter');
    await pop().waitFor({ state: 'detached' });
    assert.deepEqual(await values(), ['150', '80']);
    assert.equal(await cells().nth(1).getAttribute('title'), 'Set by you');
    assert.ok(await cells().nth(1).evaluate((n) => n.classList.contains('is-user')));
    assert.ok(await cells().nth(1).evaluate((n) => n === document.activeElement), 'the focus stays on the cell');
    assert.deepEqual((await routes())[0].markers.map((m) => [m.kind, m.dn]), [['size', 80], ['size', 80]], 'one in each part of the run');

    await ev(() => window.__app.store.undo());
    assert.deepEqual(await values(), ['150', '100']);
    await ev(() => window.__app.store.redo());
    assert.deepEqual(await values(), ['150', '80']);

    // By keyboard: Enter opens the popover and does not centre the drawing.
    const view = await ev(() => JSON.stringify([window.__app.viewport.tx, window.__app.viewport.ty]));
    await cells().nth(1).focus();
    await t.page.keyboard.press('Enter');
    await pop().waitFor();
    assert.equal(await ev(() => JSON.stringify([window.__app.viewport.tx, window.__app.viewport.ty])), view);
    await t.page.keyboard.press('Escape');
    await pop().waitFor({ state: 'detached' });
    assert.ok(await dialog().isVisible(), 'Escape shuts the popover only');
    await cells().nth(1).click();
    await pop().getByRole('button', { name: 'Use the app\u2019s guess' }).click();
    assert.deepEqual(await values(), ['150', '100']);
    assert.deepEqual((await routes())[0].markers, []);
  });

  test('a row of several parts can be set as a whole or part by part, each part marked on the drawing', async () => {
    await open();
    await trace([{ x: 400, y: 420 }, { x: 550, y: 420 }, { x: 700, y: 420 }]);
    await breakdownOf('Route 1');
    await cells().first().waitFor();
    assert.deepEqual(await values(), ['100']);
    await cells().first().click();
    const choices = pop().locator('.size-part');
    assert.deepEqual(await choices.allTextContents(), ['Whole run', 'Part 1 (5.29 m)', 'Part 2 (5.29 m)']);
    assert.ok(await choices.first().locator('input').isChecked());
    const mark = () => ev(() => {
      window.__app.overlay.flush();
      const line = document.querySelector('[data-layer=breakdown] .bd-mark');
      return line && Math.round(line.getBoundingClientRect().width);
    });
    await choices.nth(2).hover();
    const part = await mark();
    await choices.first().hover();
    assert.ok((await mark()) > 1.7 * part && part > 0, 'the part, then the whole run');
    await choices.nth(2).click();
    await pop().locator('input[type=number]').fill('5');
    await pop().getByRole('button', { name: 'Set' }).click();
    assert.equal(await pop().locator('.size-error').textContent(), 'Type a whole number from 10 to 2400.');
    await pop().locator('input[type=number]').fill('65');
    assert.equal(await pop().locator('.size-error').textContent(), '', 'gone once the value changes');
    await shot('sizes-parts');
    await t.page.keyboard.press('Enter');
    await pop().waitFor({ state: 'detached' });
    await t.page.mouse.move(700, 100); // off the table, where a row under the pointer would be marked
    assert.equal(await mark(), null);
    assert.deepEqual(await values(), ['~100', '65']);
    assert.deepEqual((await rows()).map((r) => r.split(' | ')[3]), ['Size change', 'End']);

    // The whole of the second row, then give the first back to the app.
    await cells().first().click();
    assert.equal(await pop().locator('.size-part').count(), 0, 'one part: nothing to choose');
    await pop().locator('input[type=number]').fill('80');
    await t.page.keyboard.press('Enter');
    assert.deepEqual(await values(), ['80', '65']);
    await cells().first().click();
    await pop().getByRole('button', { name: 'Use the app\u2019s guess' }).click();
    assert.deepEqual((await routes())[0].markers.map((m) => m.dn), [65]);
    await ev(() => window.__app.store.undo());
    await ev(() => window.__app.store.undo());
    await ev(() => window.__app.store.undo());
    assert.deepEqual((await routes())[0].markers, [], 'each was one undo step');
  });

  test('a set size is saved, loaded and exported', async () => {
    await open();
    await trace(MAIN);
    await breakdownOf('Route 1');
    await cells().nth(1).click();
    await pop().locator('input[type=number]').fill('80');
    await t.page.keyboard.press('Enter');
    await dialog().getByRole('button', { name: 'Close' }).click();

    const table = csvLines((await exportCsv(t.page)).text);
    assert.ok(table.includes('Page,Route,Run,Length (m),DN,DN source,From start (m),Fitting at its end,Direction,Branch / inlet,Note'), table.join('\n'));
    assert.ok(table.includes('1,Route 1,1a,10.58,150,label,10.58,Size change,,,'));
    assert.ok(table.includes('1,Route 1,1b,21.17,80,set by you,31.75,End,,,'));

    await ev(() => { window.showSaveFilePicker = undefined; });
    const [download] = await Promise.all([t.page.waitForEvent('download'), t.page.locator('#btn-save').click()]);
    const text = await readFile(await download.path(), 'utf8');
    assert.match(text, /"version": 2/);
    assert.match(text, /"dn": ?80\b/);
    await ev(() => { const { store } = window.__app; for (const d of [...store.project.documents]) store.removeDocument(d.id); store.markSaved(); });
    await openFixtures(t, 'pipe-sizes');
    await t.page.setInputFiles('#save-input', { name: 'saved.pdf-measure.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
    await t.page.locator('dialog[open]').getByRole('button', { name: 'Close' }).click(); // the load report
    await breakdownOf('Route 1');
    await cells().first().waitFor();
    assert.deepEqual(await values(), ['150', '80']);
  });

  test('a page not read yet shows \u2026 and fills in, and Export reads it first', async () => {
    await open();
    // A route on page 2 while page 1 is on show: page 2 has not been read.
    await ev(async () => {
      const { createRoute, createRoutePt } = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Add route', (d) => {
        d.pages[1].routes.push(createRoute({ name: 'Detail', color: '#4f46e5', scaleId: null, points: [[100, 200], [500, 200], [500, 400]].map(([x, y]) => createRoutePt({ x, y })) }));
      });
    });
    await setScale(50, 1);
    const atOnce = await ev(() => {
      document.querySelector('[aria-label="Breakdown of every route in this file"]').click();
      return [...document.querySelectorAll('.bd-dn-wait')].map((n) => n.textContent);
    });
    assert.deepEqual(atOnce, ['\u2026', '\u2026']);
    await dialog().locator('.bd-dn').first().waitFor({ state: 'attached' });
    assert.deepEqual(await values(), ['40', '~40']);
    await dialog().getByRole('button', { name: 'Close' }).click();

    // While Export works the button says so, and a second click does nothing.
    const busy = await ev(() => {
      const button = document.querySelector('.tt-export');
      window.__downloads = 0;
      const original = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function click() { window.__downloads += 1; HTMLAnchorElement.prototype.click = original; };
      button.click();
      button.click();
      return [button.textContent, button.disabled];
    });
    assert.deepEqual(busy, ['Exporting\u2026', true]);
    await t.page.waitForFunction(() => !document.querySelector('.tt-export').disabled);
    assert.equal(await ev(() => window.__downloads), 1, 'one file for two clicks');
  });

  test('Export reads the pages that have routes and were never shown', async () => {
    await open();
    await setScale(50, 1);
    await ev(async () => {
      const { createRoute, createRoutePt } = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Add route', (d) => {
        d.pages[1].routes.push(createRoute({ name: 'Detail', color: '#4f46e5', scaleId: d.pages[1].activeScaleId, points: [[100, 200], [500, 200]].map(([x, y]) => createRoutePt({ x, y })) }));
      });
    });
    const table = csvLines((await exportCsv(t.page)).text);
    assert.ok(table.some((line) => /^2,Detail,1,[\d.]+,40,label,/.test(line)), table.join('\n'));
  });

  test('a scan has nothing to go by', async () => {
    await openFixtures(t, 'scan');
    await setScale(100);
    await addRoute([{ x: 200, y: 200 }, { x: 500, y: 200 }]);
    await breakdownOf('Route 1');
    await cells().first().waitFor();
    assert.deepEqual(await values(), ['\u2013']);
    assert.equal(await dialog().locator('.bd-table caption').count(), 0);
    await cells().first().click();
    await pop().locator('input[type=number]').fill('100');
    await t.page.keyboard.press('Enter');
    assert.deepEqual(await values(), ['100']);
  });

  test('a dense drawing, whose lines are indexed in a worker, gets the same answer', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const sheet = doc.addPage([800, 600]);
    for (let i = 0; i < 60_000; i++) {
      const x = 50 + (i % 300) * 2.3, y = 50 + Math.floor(i / 300) * 1.2;
      sheet.drawLine({ start: { x, y }, end: { x: x + 1.8, y }, thickness: 0.2 });
    }
    sheet.drawLine({ start: { x: 100, y: 500 }, end: { x: 700, y: 500 }, thickness: 2 });
    sheet.drawText('DN 125', { x: 380, y: 505, size: 9, font });
    await openFixtures(t, { name: 'dense-labelled.pdf', buffer: Buffer.from(await doc.save()) });
    await setScale(100);
    await addRoute([{ x: 100, y: 100 }, { x: 700, y: 100 }]);
    await breakdownOf('Route 1');
    await cells().first().waitFor();
    assert.deepEqual(await values(), ['125']);
  });

  test('turning the page while its lines are being read does not leave Export waiting', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const sheet = doc.addPage([800, 600]);
    for (let i = 0; i < 150_000; i++) {
      const x = 50 + (i % 300) * 2.3, y = 50 + Math.floor(i / 300) * 0.9;
      sheet.drawLine({ start: { x, y }, end: { x: x + 1.8, y }, thickness: 0.2 });
    }
    sheet.drawLine({ start: { x: 100, y: 560 }, end: { x: 700, y: 560 }, thickness: 2 });
    sheet.drawText('DN 125', { x: 380, y: 565, size: 9, font });
    doc.addPage([800, 600]);
    // The page is turned just after the reading of its lines has started.
    await ev(() => {
      const { sizes, store } = window.__app;
      const capture = sizes.capture;
      window.__turned = false;
      sizes.capture = (...args) => {
        sizes.capture = capture;
        setTimeout(() => { store.setActive(store.activeDocId, 1); window.__turned = true; }, 20);
        return capture(...args);
      };
    });
    await openFixtures(t, { name: 'two-pages.pdf', buffer: Buffer.from(await doc.save()) });
    await t.page.waitForFunction(() => window.__turned);
    await waitIdle(t);
    // A route on the page that was left, without going back to it (which would read it again).
    await ev(async () => {
      const { createRoute, createRoutePt } = await import('./js/core/model.js');
      const { store } = window.__app;
      const points = [[100, 40], [700, 40]].map(([x, y]) => createRoutePt({ x, y }));
      store.commit(store.activeDocId, 'Add route', (d) => { d.pages[0].routes.push(createRoute({ name: 'Route 1', color: '#4f46e5', scaleId: null, points })); });
    });
    const [download] = await Promise.all([t.page.waitForEvent('download', { timeout: 60_000 }), t.page.locator('.tt-export').click()]);
    assert.match(await readFile(await download.path(), 'utf8'), /,125,label,/);
  });

  test('an export that fails says so and can be tried again', async () => {
    await open();
    await trace(MAIN);
    await ev(() => {
      window.__createObjectURL = URL.createObjectURL;
      URL.createObjectURL = () => { throw new Error('made up'); };
    });
    try {
      await t.page.locator('.tt-export').click();
      await t.page.getByText('The table could not be exported. Try again.').waitFor();
      assert.equal(await t.page.locator('.tt-export').isEnabled(), true);
      const logged = t.problems.splice(0);
      assert.equal(logged.length, 1);
      assert.match(logged[0], /^console warning: Export failed: Error: made up/, 'the cause is logged');
    } finally {
      await ev(() => { URL.createObjectURL = window.__createObjectURL; });
    }
  });
});

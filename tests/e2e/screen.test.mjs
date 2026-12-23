// The screen itself: no bar under the drawing, the live line at its top right, the collapsed Measurements section, file
// tabs that use the free width, the file list button and the page control. Real mouse and keyboard throughout.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import { tabLabels } from '../../js/ui/names.js';
import { dropWaiting, fixturePath, launchApp, openFixtures, waitIdle } from './helpers.mjs';

let t;
before(async () => { t = await launchApp(); });
after(async () => { await t.close(); });
afterEach(async () => {
  await t.page.keyboard.press('Escape');
  await t.page.evaluate(() => {
    const { store, tools } = window.__app;
    tools.use('select');
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
  });
  await dropWaiting(t);
  await t.page.setViewportSize({ width: 1280, height: 720 });
  assert.deepEqual(t.problems, []);
});

/** Copies of one drawing under invented names; the added comment makes each a different file. */
async function openNamed(...names) {
  const bytes = await readFile(fixturePath('a1-landscape-1-100'));
  await openFixtures(t, ...names.map((name, i) => ({ name, buffer: Buffer.concat([bytes, Buffer.from(`\n%${name}${i}`)]) })));
  await t.page.evaluate(() => window.__app.snap.whenReady());
}

const box = (selector) => t.page.locator(selector).boundingBox();
const hint = () => t.page.locator('#status-hint').textContent();
const onStage = async (x, y, options) => {
  const stage = await box('#stage');
  await t.page.mouse.click(stage.x + x, stage.y + y, options);
};
const labels = () => t.page.locator('.tab-label').allTextContents();
const cut = () => t.page.evaluate(() => { const s = document.querySelector('.tabs-strip'); return s.scrollWidth > s.clientWidth; });

describe('no bottom bar', () => {
  test('the drawing reaches the bottom of the window, and an unscaled page says so in the Scale section', async () => {
    await openNamed('Plan.pdf');
    assert.equal(await t.page.locator('footer, .statusbar').count(), 0);
    const stage = await box('#stage');
    assert.equal(Math.round(stage.y + stage.height), 720);
    assert.match(await t.page.locator('#panel-scale').innerText(), /Lengths show paper mm/);
    assert.equal(await t.page.locator('#h-scale .section-summary').innerText(), 'not set');
  });
});

describe('the live line', () => {
  test('is absent when there is nothing to say, and names only the next step while tracing and measuring', async () => {
    await openNamed('Plan.pdf');
    const live = t.page.locator('#live');
    assert.equal(await live.isVisible(), false, 'the select tool says nothing');
    await t.page.keyboard.press('t');
    assert.equal(await hint(), 'Click along the pipe');
    await onStage(200, 200);
    assert.equal(await hint(), 'Click along the pipe');
    await onStage(400, 200);
    assert.equal(await hint(), 'Right-click to finish');
    await onStage(400, 200, { button: 'right' });
    assert.equal(await t.page.evaluate(() => window.__app.store.activePage().routes.length), 1);
    assert.equal(await hint(), 'Click along the pipe');
    await t.page.keyboard.press('v');
    await onStage(300, 200);
    assert.equal(await t.page.evaluate(() => window.__app.store.selection?.type), 'route');
    assert.equal(await live.isVisible(), false, 'nothing with a route selected either');
    await t.page.keyboard.press('m');
    assert.equal(await hint(), 'Click two points');
    await onStage(200, 300);
    assert.equal(await hint(), '');
    assert.equal(await live.isVisible(), false);
    await t.page.keyboard.press('v');
    await t.page.locator('.sc-measure').click();
    assert.equal(await hint(), 'Click both ends of a known length');
  });

  for (const width of [1280, 1024]) {
    test(`sits at the top right of the drawing, clear of the zoom buttons and the docked breakdown, at ${width} wide`, async () => {
      await t.page.setViewportSize({ width, height: 700 });
      await openNamed('Plan.pdf');
      await t.page.keyboard.press('t');
      await onStage(200, 200);
      await onStage(400, 200);
      await onStage(400, 200, { button: 'right' });
      await t.page.keyboard.press('v');
      await onStage(300, 200);
      await t.page.locator('#panel-details .rd-steps').click();
      await t.page.locator('#btn-trace, [data-action="trace"], [data-tool="trace"]').first().click();
      const [live, stage, zoom, dialog] = await Promise.all(['#live', '#stage', '#zoom-controls', '.breakdown-dialog'].map(box));
      assert.ok(live.height < 30, 'one line');
      assert.ok(Math.abs(stage.x + stage.width - (live.x + live.width) - 12) <= 1 && live.y - stage.y <= 12);
      assert.ok(live.y + live.height < zoom.y);
      assert.ok(live.x >= dialog.x + dialog.width, 'right of the breakdown');
      assert.equal(await t.page.locator('#live').evaluate((n) => getComputedStyle(n).pointerEvents), 'none');
    });
  }

  test('a click on it goes through to the drawing', async () => {
    await openNamed('Plan.pdf');
    await t.page.keyboard.press('t');
    const live = await box('#live');
    await t.page.mouse.click(live.x + 10, live.y + live.height / 2);
    assert.equal(await t.page.evaluate(() => window.__app.tools.active.ownsHistory()), true, 'a corner was placed under it');
  });
});

describe('the Measurements section', () => {
  test('starts collapsed, counts in its heading, stays as left, and opens by mouse or keyboard', async () => {
    await openNamed('Plan.pdf');
    const toggle = t.page.locator('#h-measurements button');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal((await toggle.innerText()).replace(/\s+/g, ' '), 'MEASUREMENTS');
    await t.page.keyboard.press('m');
    for (const y of [200, 300]) {
      await onStage(200, y);
      await onStage(400, y);
    }
    assert.equal((await toggle.innerText()).replace(/\s+/g, ' '), 'MEASUREMENTS (2)');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'adding and selecting do not open it');
    assert.equal(await t.page.locator('.measure-row').first().isVisible(), false);
    // selecting on the drawing and deleting works while it is collapsed
    await t.page.keyboard.press('v');
    await onStage(300, 200);
    assert.equal(await t.page.evaluate(() => window.__app.store.selection?.type), 'measure');
    await t.page.keyboard.press('Delete');
    assert.equal((await toggle.innerText()).replace(/\s+/g, ' '), 'MEASUREMENTS (1)');
    await t.page.mouse.move(1200, 500); // over the drawing, Space pans instead
    await toggle.focus();
    await t.page.keyboard.press('Enter');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await t.page.locator('.measure-row').isVisible(), true);
    await t.page.keyboard.press('Space');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  });
});

describe('file tabs', () => {
  const long = [1, 2, 3, 4].map((n) => `Sample Tower Plumbing and Sanitary Layout Level ${n}.pdf`);

  test('names show in full while there is room, are shortened when there is not, and come back', async () => {
    await openNamed(...long.slice(0, 2));
    const full = long.map((n) => n.replace('.pdf', ''));
    assert.deepEqual(await labels(), full.slice(0, 2));
    assert.equal(await cut(), false);
    const widths = await t.page.evaluate(() => [...document.querySelectorAll('.tab')].map((n) => n.getBoundingClientRect().width));
    assert.ok(widths.every((w) => w < 450), `no tab is stretched past its text: ${widths}`);
    await openNamed(...long.slice(2));
    const shortened = await labels();
    assert.ok(shortened.every((l) => l.includes('…')), shortened.join(' | '));
    assert.equal(new Set(shortened).size, 4);
    assert.equal(await cut(), false, 'shortened just enough to fit');
    await t.page.setViewportSize({ width: 1920, height: 720 });
    await t.page.waitForFunction(() => !document.querySelector('.tab-label').textContent.includes('…'));
    assert.deepEqual(await labels(), full);
    await t.page.setViewportSize({ width: 900, height: 720 });
    await t.page.waitForFunction(() => document.querySelector('.tab-label').textContent.includes('…'));
    assert.deepEqual(await labels(), tabLabels(long), 'the minimum: the shared start hidden, then the row scrolls');
    await t.page.locator('.tab-close').last().click();
    await t.page.locator('.tab-close').last().click();
    await t.page.locator('.tab-close').last().click();
    await t.page.waitForFunction((name) => document.querySelector('.tab-label').textContent === name, full[0]);
  });

  test('one very long name is cut while the short ones stay whole, and the active tab stays in view', async () => {
    const huge = `${'Very long invented drawing title '.repeat(6)}end.pdf`;
    await openNamed(huge, 'Short.pdf', 'Other.pdf');
    const shown = await labels();
    assert.ok(shown.includes('Short') && shown.includes('Other'), shown.join(' | '));
    assert.equal(await cut(), false);
    await openNamed(...Array.from({ length: 8 }, (_, i) => `Invented drawing number ${i + 10}.pdf`));
    await t.page.locator('.tabs-list-button').click();
    await t.page.locator('.menu [role=option]').last().click();
    await waitIdle(t);
    const [tab, strip] = await Promise.all([box('.tab[aria-selected="true"]'), box('.tabs-strip')]);
    assert.ok(tab.x >= strip.x - 1 && tab.x + tab.width <= strip.x + strip.width + 1);
  });

  test('the file list button is an icon with a name, and lists every file', async () => {
    await openNamed('One.pdf', 'Two.pdf', 'Three.pdf');
    const button = t.page.locator('.tabs-list-button');
    assert.equal(await button.textContent(), '');
    assert.equal(await button.locator('svg').count(), 1);
    assert.equal(await button.getAttribute('title'), 'All open files');
    assert.equal(await button.getAttribute('aria-label'), 'All open files');
    await button.click();
    assert.equal(await t.page.locator('.menu [role=option]').count(), 3);
  });
});

describe('the page control', () => {
  test('has arrows, the box and the total, and no page list', async () => {
    const pdf = await PDFDocument.create();
    for (let i = 0; i < 3; i++) pdf.addPage([595, 842]);
    await openFixtures(t, { name: 'Sheets.pdf', buffer: Buffer.from(await pdf.save()) });
    assert.equal(await t.page.locator('#page-control button').count(), 2);
    assert.match(await t.page.locator('#page-control').innerText(), /of 3/);
    await t.page.locator('.page-next').click();
    assert.equal(await t.page.locator('.page-input').inputValue(), '2');
    await t.page.keyboard.press('PageDown');
    assert.equal(await t.page.locator('.page-input').inputValue(), '3');
    await t.page.locator('.page-input').click();
    await t.page.keyboard.type('7');
    await t.page.keyboard.press('Enter');
    assert.equal(await hint(), 'Pages 1 to 3');
    await t.page.keyboard.press('Escape');
    assert.equal(await hint(), '');
  });
});

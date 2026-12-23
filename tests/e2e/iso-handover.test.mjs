// Isometric gen: from the button in PDF Measure, with routes that were traced, to the sheet.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { FIXTURES, launchApp, openFixtures } from './helpers.mjs';
import { button, stateOf, toastTexts } from './iso-helpers.mjs';
import { driver } from './route-helpers.mjs';

const NAME = 'a1-landscape-1-100';
let t;
let d;
let sheet;
before(async () => {
  t = await launchApp({ viewport: { width: 1440, height: 900 } });
  await openFixtures(t, NAME);
  d = driver(t);
  await d.setScale(100);
});
after(async () => { await t?.close(); });

/** Traces the fixture's first route with real clicks. */
async function trace() {
  const { points } = FIXTURES[NAME].pages[0].routes[0];
  await d.viewModes.route(points);
  await d.press('t');
  for (const p of points) await d.click(p);
  await d.press('Enter');
}

const send = () => t.page.getByRole('button', { name: 'Isometric gen' }).click();

test('a traced route arrives on the sheet in its own tab', async () => {
  await trace();
  assert.equal((await d.routes()).length, 1);
  const [tab] = await Promise.all([t.page.context().waitForEvent('page'), send()]);
  sheet = tab;
  sheet.on('pageerror', (err) => t.problems.push(`pageerror: ${err.message}`));
  sheet.on('console', (msg) => { if (msg.type() === 'error') t.problems.push(`console error: ${msg.text()}`); });
  await sheet.locator('.band').first().waitFor({ state: 'attached' });
  const [route] = await d.routes();
  const state = await stateOf(sheet);
  assert.deepEqual(state.pieces.map((p) => p.name), [route.name]);
  assert.ok(state.pieces[0].pipes.every((p) => p.length > 0));
  assert.equal(await sheet.locator('.route-name').textContent(), route.name);
});

test('the button again asks what to do with a sheet that has routes: Cancel, Add or Replace', async () => {
  const count = async () => (await stateOf(sheet)).pieces.length;
  const again = async (choice) => {
    await t.page.bringToFront();
    await send();
    const dialog = sheet.getByRole('dialog');
    await dialog.waitFor();
    await button(sheet, choice).click();
    await dialog.waitFor({ state: 'detached' });
  };
  await sheet.evaluate(() => {
    window.picks = 0;
    window.showSaveFilePicker = async () => {
      window.picks += 1;
      return { name: 'a.isometric.txt', createWritable: async () => ({ write: async () => {}, close: async () => {} }) };
    };
  });
  const save = async () => {
    await sheet.bringToFront();
    await button(sheet, 'Save').click();
    await sheet.locator('[aria-label="Save"][data-dirty="false"]').waitFor();
  };
  await save();
  await again('Cancel');
  assert.equal(await count(), 1);
  await again('Add');
  await sheet.waitForFunction(() => window.__iso.store.state.pieces.length === 2);
  await save();
  assert.equal(await sheet.evaluate(() => window.picks), 1, 'routes added to a sheet leave it that file\u2019s');
  await again('Replace');
  await sheet.waitForFunction(() => window.__iso.store.state.pieces.length === 1);
  await save();
  assert.equal(await sheet.evaluate(() => window.picks), 2, 'after Replace, Save asks where again');
  assert.equal(t.page.context().pages().length, 2, 'the same tab every time');
});

test('a blocked tab is said', async () => {
  await t.page.evaluate(() => { window.open = () => null; });
  await send();
  assert.match((await toastTexts(t.page)).join(), /blocked the new tab/);
});

test('nothing went wrong on the way', () => {
  assert.deepEqual(t.problems, []);
});

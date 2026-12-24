// Isometric gen from PDF Measure with several routes: the dialog that asks which to send, with two files.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { launchApp, openFixtures } from './helpers.mjs';
import { button, stateOf } from './iso-helpers.mjs';
import { driver } from './route-helpers.mjs';

let t;
let d;
let sheet;
before(async () => {
  t = await launchApp({ viewport: { width: 1280, height: 720 } });
  await openFixtures(t, 'a1-landscape-1-100', 'a3-portrait-single-line');
  d = driver(t);
});
after(async () => { await t?.close(); });

const dialog = () => t.page.getByRole('dialog', { name: 'Routes for Isometric gen' });
const open = () => t.page.getByRole('button', { name: 'Isometric gen' }).click();
const box = (name) => dialog().getByRole('checkbox', { name });
const showTab = (i) => t.page.evaluate((i) => window.__app.store.setActive(window.__app.store.project.documents[i].id), i);
const select = (id) => t.page.evaluate((id) => window.__app.store.setSelection(id && { type: 'route', id }), id);
const mixed = (locator) => locator.evaluate((node) => node.indeterminate);

test('with several routes the button asks which, with the selected one ticked', async () => {
  await showTab(0);
  await d.setScale(100);
  // Two routes of one name, to be told apart.
  await d.addRoute([{ x: 100, y: 100 }, { x: 400, y: 100 }], { name: 'Supply', prefix: 'a' });
  const second = await d.addRoute([{ x: 100, y: 300 }, { x: 250, y: 300 }], { name: 'Supply', prefix: 'b' });
  await showTab(1);
  await d.setScale(100);
  await d.addRoute([{ x: 100, y: 100 }, { x: 300, y: 100 }], { name: 'A return line with a long name that does not fit in the dialog on one line at all', prefix: 'c' });
  await showTab(0);
  await select(second);
  await open();
  await dialog().waitFor();
  const boxes = dialog().getByRole('checkbox');
  assert.equal(await boxes.count(), 7, 'two files, two pages, three routes');
  assert.deepEqual(await boxes.evaluateAll((all) => all.map((b) => b.checked)), [false, false, false, true, false, false, false]);
  assert.equal(await mixed(boxes.nth(0)), true);
  assert.equal(await mixed(boxes.nth(1)), true);
  assert.equal(await mixed(boxes.nth(4)), false);
  assert.ok(await dialog().getByRole('button', { name: 'Send 1 route' }).isEnabled());
  assert.match(await dialog().textContent(), /3\.\d\d m|\d+\.\d\d m/);
  if (process.env.SHOTS) await t.page.screenshot({ path: `${process.env.SHOTS}/9-picker-1280.png` });
});

test('a file box ticks its group, nothing ticked sends nothing, and Cancel opens no tab', async () => {
  const boxes = dialog().getByRole('checkbox');
  await boxes.nth(0).check();
  assert.ok(await dialog().getByRole('button', { name: 'Send 2 routes' }).isEnabled());
  await boxes.nth(0).uncheck();
  assert.ok(await dialog().getByRole('button', { name: 'Send 0 routes' }).isDisabled());
  await button(t.page, 'Cancel').click();
  await dialog().waitFor({ state: 'detached' });
  assert.equal(t.page.context().pages().length, 1);
});

test('the keyboard ticks a route and Enter sends only that one to a new tab', async () => {
  await select(null);
  await open();
  await dialog().waitFor();
  const route = dialog().getByRole('checkbox').nth(2);
  await route.focus();
  if (!await route.isChecked()) await t.page.keyboard.press('Space');
  const other = dialog().getByRole('checkbox').nth(3);
  if (await other.isChecked()) await other.uncheck();
  await route.focus();
  const [tab] = await Promise.all([t.page.context().waitForEvent('page'), t.page.keyboard.press('Enter')]);
  sheet = tab;
  sheet.on('pageerror', (err) => t.problems.push(`pageerror: ${err.message}`));
  await sheet.locator('.band').first().waitFor({ state: 'attached' });
  const state = await stateOf(sheet);
  assert.deepEqual(state.pieces.map((p) => p.name), ['Supply']);
  assert.equal(state.pieces[0].pipes.length, 1);
});

test('nothing went wrong on the way', () => {
  assert.deepEqual(t.problems, []);
});

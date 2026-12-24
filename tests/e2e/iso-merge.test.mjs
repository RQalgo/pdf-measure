// Isometric gen: several routes selected, merged and removed with the mouse, and the shape of tanks and sets of pumps in
// the right bar. All rows are invented.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { button, clickAt, csv, drawn, drag, handle, listRow, loadCsv, onBand, openIso, piece, selectionOf, stateOf } from './iso-helpers.mjs';

let t;
let page;
before(async () => {
  t = await openIso({ width: 1280, height: 720 });
  page = t.page;
});
after(async () => { await t?.close(); });

const LINES = csv('lines.csv', [
  '1,B1,First,E,6,100,,,Pump', '2,B1,Second,N,6,80,,,Start', '3,B1,Third,E,6,80,Tank,,', '4,B1,Third,N,4,80,,,Start',
]);
const THREE = csv('three.csv', ['1,B1,First,E,6,100,,,Pump', '2,B1,Second,N,6,80,,,Start', '3,B1,Third,E,6,80,,,Start', '4,B1,Third,N,4,80,Tank,,']);
const undo = () => page.keyboard.press('Control+z');
const fresh = async (file) => {
  while ((await stateOf(page)).pieces.length) await undo();
  await page.keyboard.press('Escape');
  await loadCsv(page, file);
  await drawn(page);
};
const names = async () => (await stateOf(page)).pieces.map((p) => p.name);
const chosen = () => page.evaluate(() => window.__iso.store.chosen().map((id) => window.__iso.store.state.pieces.find((p) => p.id === id).name));
const title = () => page.locator('.iso-right .several-title').textContent();
const row = async (name, modifiers) => (await listRow(page, name)).locator('.row-main').click({ modifiers });
const onSheet = async (name, key) => {
  const at = await onBand(page, name, 0, 0.5);
  await page.keyboard.down(key);
  await clickAt(page, at);
  await page.keyboard.up(key);
  await drawn(page);
};
const joinStart = async (child, parent) => {
  await drag(page, await handle(page, child, 'start'), await handle(page, parent, 'end'));
  await drawn(page);
};

test('Shift or Ctrl and a click adds routes to the selection, on both sides, and takes them out', async () => {
  await fresh(THREE);
  await row('First');
  await row('Third', ['Shift']);
  await drawn(page);
  assert.deepEqual(await chosen(), ['First', 'Third']);
  assert.equal(await title(), 'First and Third selected');
  assert.equal(await page.locator('.band.selected').count(), 2);
  assert.equal(await page.locator('.iso-left .route-row.selected').count(), 2);
  assert.deepEqual(await page.locator('.iso-right button').allTextContents(), ['Merge', 'Delete']);
  await onSheet('Second', 'Control');
  assert.equal(await title(), 'First, Third and Second selected');
  await onSheet('Third', 'Shift');
  assert.equal(await title(), 'First and Second selected');
  assert.equal(await button(page, 'Merge').isDisabled(), true);
  assert.equal(await button(page, 'Merge').getAttribute('title'), 'Join them first');
  await page.keyboard.press('Escape');
  assert.equal(await selectionOf(page), null);
  await row('First');
  await row('Second', ['ControlOrMeta']);
  await row('Third');
  assert.deepEqual(await chosen(), ['Third']);
});

test('routes that follow each other are merged into the first, in one step of Undo', async () => {
  await fresh(THREE);
  await joinStart('Second', 'First');
  await joinStart('Third', 'Second');
  const before = await stateOf(page);
  await row('Third');
  await row('First', ['Shift']);
  await row('Second', ['Shift']);
  await drawn(page);
  assert.equal(await button(page, 'Merge').isDisabled(), false);
  await button(page, 'Merge').click();
  await drawn(page);
  assert.deepEqual(await names(), ['First']);
  assert.equal((await piece(page, 'First')).pipes.length, 4);
  assert.deepEqual(await chosen(), ['First']);
  await undo();
  await drawn(page);
  assert.deepEqual(await stateOf(page), before);
});

test('Delete removes all the selected routes, by key or button, as one change', async () => {
  for (const way of ['key', 'button']) {
    await fresh(THREE);
    await row('First');
    await row('Second', ['Shift']);
    await drawn(page);
    if (way === 'key') await page.keyboard.press('Delete');
    else await button(page, 'Delete').click();
    await drawn(page);
    assert.deepEqual(await names(), ['Third'], way);
    await undo();
    await drawn(page);
    assert.equal((await names()).length, 3, way);
  }
});

const stepped = (key) => page.locator(`.iso-right [data-value="${key}"]`).textContent();
const circles = () => page.locator('.iso-drawing ellipse').count();
const tableCells = () => page.locator('.iso-table text').allTextContents();

test('a pump end can be a set, and a tank end has its shape, size and join', async () => {
  await fresh(csv('one.csv', ['1,B1,Line,E,6,100,,,Pump', '2,B1,Line,N,6,100,Tank,,']));
  await (await listRow(page, 'Line')).locator('.row-main').click();
  await drawn(page);
  const before = await tableCells();
  assert.equal(await stepped('start:pumps'), '1');
  assert.equal(await page.getByRole('group', { name: 'Route joins the manifold at at the start' }).count(), 0);
  await button(page, 'More: pumps at the start').click();
  await button(page, 'More: pumps at the start').click();
  await drawn(page);
  assert.equal(await stepped('start:pumps'), '3');
  assert.equal(await circles(), 3);
  assert.notDeepEqual(await tableCells(), before);
  await page.locator('[data-key="start:join:Left"]').click();
  await drawn(page);
  assert.deepEqual((await piece(page, 'Line')).startSet, { pumps: 3, join: 'Left' });

  await page.locator('[data-key="end:shape:Round"]').click();
  await button(page, 'More: height at the end').click();
  await page.locator('[data-key="end:join:Bottom"]').click();
  await drawn(page);
  assert.equal(await button(page, 'More: width at the end').isDisabled(), true);
  assert.deepEqual((await piece(page, 'Line')).pipes.at(-1).tank, { shape: 'Round', length: 5, width: 4, height: 4, join: 'Bottom' });
});

test('nothing went wrong on the way', () => {
  assert.deepEqual(t.problems, []);
});

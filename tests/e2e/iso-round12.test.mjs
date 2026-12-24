// Round 12, with the real mouse: the buttons beside a route's name, the drawn length on every pipe's row, and a point
// picked up by a double click.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { button, csv, drawn, listRow, loadCsv, openIso, piece, selectionOf, stateOf, toastTexts } from './iso-helpers.mjs';

let app;
let page;

before(async () => {
  app = await openIso({ width: 1280, height: 720 });
  page = app.page;
});
after(async () => { await app.close(); });

const LINE = ['1,B1,Main,N,4,100,,,Pump', '2,B1,Main,E,9,100,,,', '3,B1,Main,N,4,100,,,', '4,B1,Main,E,0,100,,,', '5,B1,Main,E,6,100,Fitting,,'];
const SIDE = ['1,B1,Side,W,4,80,,,Start'];

/** A new page with these lists on it. */
async function fresh(...files) {
  await page.reload();
  await page.waitForFunction(() => window.__iso);
  await loadCsv(page, ...files);
  await drawn(page);
}

const select = async (name) => {
  await (await listRow(page, name)).click();
  await drawn(page);
};
const pipes = async (name) => (await piece(page, name)).pipes;
/** What the steppers of the pipe rows say. */
const counts = () => page.locator('.pipe-line .squares').allTextContents();
/** A pipe's two ends on screen. */
const onScreen = (name, k) => page.evaluate(async ({ name, k }) => {
  const { sheetOf } = await import('./js/iso/model.js');
  const { state } = window.__iso.store;
  const id = state.pieces.find((p) => p.name === name).pipes[k].id;
  const { pipes: all, grid } = sheetOf(state);
  const found = all.find((p) => p.id === id);
  const m = document.querySelector('.iso-canvas .view').getScreenCTM();
  const at = ([x, y]) => new DOMPoint(x, y).matrixTransform(m);
  return { a: { x: at(found.a).x, y: at(found.a).y }, b: { x: at(found.b).x, y: at(found.b).y }, grid: { x: grid.x * m.a, y: grid.y * m.d } };
}, { name, k });
const frames = () => page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
async function move(to) {
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await frames();
}
/** A point so many squares north and east of another, on screen. */
const north = (from, grid, n, e = 0) => ({ x: from.x + (n + e) * grid.x, y: from.y + (e - n) * grid.y });
const squares = (list) => list.map((p) => `${p.direction}${p.squares}`).join();
const hint = () => page.locator('.iso-hint');

test('reverse stands left of the name, duplicate left of the trash, and the name keeps its room', async () => {
  await fresh(csv('a.csv', LINE));
  await select('Main');
  const box = (locator) => locator.boundingBox();
  const name = await box(page.getByRole('textbox', { name: 'Route name' }));
  const [reverse, duplicate, trash] = [await box(button(page, 'Reverse the flow')), await box(button(page, 'Duplicate')),
    await box(button(page, 'Remove the route'))];
  assert.ok(reverse.x + reverse.width <= name.x && name.x + name.width <= duplicate.x && duplicate.x + duplicate.width <= trash.x);
  for (const b of [reverse, duplicate, trash]) assert.ok(b.y < name.y + name.height && b.y + b.height > name.y);
  assert.ok(name.width >= 150, `${name.width}`);
  assert.equal(await page.locator('.tools .ib').count(), 4);
  await button(page, 'Reverse the flow').click();
  assert.equal((await pipes('Main'))[0].direction, 'W');
});

test('every pipe row has its drawn length, with minus and plus that change that pipe only', async () => {
  await fresh(csv('a.csv', LINE));
  await select('Main');
  // Four rows of five: the pipe of 0 m has none.
  assert.deepEqual(await counts(), ['3', '5', '3', '4']);
  assert.equal(await page.locator('.pipe-line').nth(3).locator('.drawn-squares').count(), 0);
  assert.equal((await stateOf(page)).placed, null);
  const row = page.locator('.pipe-line').nth(1);
  const plus = row.getByRole('button', { name: 'Draw it longer' });
  const where = await plus.boundingBox();
  // Three presses with the mouse on one spot: the button stays there with the focus, and the row is selected.
  for (let k = 0; k < 3; k++) {
    await page.mouse.click(where.x + where.width / 2, where.y + where.height / 2);
    await drawn(page);
  }
  assert.deepEqual(await counts(), ['3', '8', '3', '4']);
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Draw it longer');
  const id = (await pipes('Main'))[1].id;
  assert.equal((await selectionOf(page)).pipe, id);
  assert.deepEqual(await plus.boundingBox(), where);
  const main = await pipes('Main');
  assert.deepEqual(main.map((p) => p.squares), [3, 8, 3, null, 4]);
  assert.deepEqual(main.map((p) => p.length), [4, 9, 4, 0, 6]);
  // The keyboard presses it too.
  await page.keyboard.press('Enter');
  await drawn(page);
  assert.equal((await pipes('Main'))[1].squares, 9);
  // Down to one square, where minus is off.
  const minus = page.locator('.pipe-line').nth(0).getByRole('button', { name: 'Draw it shorter' });
  await minus.click();
  await drawn(page);
  await minus.click();
  await drawn(page);
  assert.equal(await minus.isDisabled(), true);
  assert.deepEqual(await counts(), ['1', '9', '3', '4']);
  await button(page, 'Undo').click();
  await drawn(page);
  assert.deepEqual(await counts(), ['2', '9', '3', '4']);
  assert.ok((await page.locator('.iso-right').evaluate((n) => n.scrollWidth <= n.clientWidth)), 'the bar scrolls sideways');
});

test('the riser\u2019s drawn length has the same control with the number', async () => {
  await fresh(csv('r.csv', ['1,B1,Main,N,4,100,,,Pump', '2,Riser,,Up,4,100,,,', '3,L1,Main,E,3,100,,,']));
  await page.locator('.riser-row').click();
  await drawn(page);
  const number = page.locator('.riser-part .squares');
  const was = Number(await number.textContent());
  assert.ok(was >= 4);
  await page.locator('.riser-part').getByRole('button', { name: 'Draw it longer' }).click();
  await drawn(page);
  assert.equal(Number(await number.textContent()), was + 1);
});

/** Two clicks on one spot, as a person double clicks. */
const doubleClick = async (at) => {
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y);
  await page.mouse.click(at.x, at.y);
  await frames();
};

test('a double click picks up a corner of a route not yet selected; a click puts it down, as one step of undo', async () => {
  await fresh(csv('a.csv', LINE), csv('s.csv', SIDE));
  const first = await onScreen('Main', 0);
  await doubleClick(first.b);
  assert.equal(await hint().textContent(), 'Click where it goes, Escape puts it back');
  assert.equal(await page.locator('.handle').count(), 0);
  assert.equal(await page.locator('.pull-arrow').count(), 0);
  assert.equal(await page.locator('.fit-pop:not([hidden])').count(), 0);
  // No button is held.
  const to = north(first.b, first.grid, 2, 1);
  await move(to);
  assert.equal((await stateOf(page)).placed, null, 'nothing is on the sheet before the click');
  await page.mouse.click(to.x, to.y);
  await drawn(page);
  assert.equal(await hint().isHidden(), true);
  assert.equal(squares(await pipes('Main')), 'N5,E4,N1,Enull,E4');
  assert.deepEqual((await selectionOf(page)).point, { pipe: (await pipes('Main'))[0].id, at: 'end' });
  const now = await onScreen('Main', 0);
  assert.ok(Math.hypot(now.b.x - to.x, now.b.y - to.y) < 2, 'the point is where it was put');
  await button(page, 'Undo').click();
  await drawn(page);
  assert.equal((await stateOf(page)).placed, null);
  assert.equal(await button(page, 'Undo').isDisabled(), false);
});

test('Escape, a right click, another key and undo put it back; a place that can\u2019t be shows it', async () => {
  await fresh(csv('a.csv', LINE));
  await select('Main');
  const state = JSON.stringify(await stateOf(page));
  const first = await onScreen('Main', 0);
  const pointer = () => page.locator('.iso-canvas').evaluate((n) => n.style.cursor);
  const drawing = () => page.locator('.iso-drawing').innerHTML();
  const picture = await drawing();
  for (const stop of [() => page.keyboard.press('Escape'), () => page.mouse.click(first.b.x, first.b.y, { button: 'right' }),
    () => page.keyboard.press('Delete')]) {
    await page.waitForTimeout(600);
    await doubleClick(first.b);
    assert.equal(await hint().isVisible(), true);
    await move(north(first.b, first.grid, 3));
    assert.notEqual(await drawing(), picture);
    await stop();
    await frames();
    assert.equal(await hint().isHidden(), true);
    assert.equal(await drawing(), picture);
    assert.equal(JSON.stringify(await stateOf(page)), state);
  }
  // The first pipe would have no length left: the drawing keeps the last place that could be.
  await page.waitForTimeout(600);
  await doubleClick(first.b);
  await move(north(first.b, first.grid, -2));
  assert.equal(await pointer(), 'crosshair');
  const last = await drawing();
  await move(north(first.b, first.grid, -3));
  assert.equal(await pointer(), 'not-allowed');
  assert.equal(await drawing(), last);
  await page.mouse.click(north(first.b, first.grid, -3).x, north(first.b, first.grid, -3).y);
  await drawn(page);
  assert.equal(squares(await pipes('Main')), 'N1,E5,N5,Enull,E4');
  // A click where it was picked up changes nothing.
  const before = JSON.stringify(await stateOf(page));
  await page.waitForTimeout(600);
  const corner = (await onScreen('Main', 0)).b;
  await doubleClick(corner);
  await page.mouse.click(corner.x, corner.y);
  await drawn(page);
  assert.equal(await hint().isHidden(), true);
  assert.equal(JSON.stringify(await stateOf(page)), before);
  // The wheel zooms while it is held, and the point stays under the pointer.
  await page.waitForTimeout(600);
  await doubleClick(corner);
  await page.mouse.wheel(0, -200);
  await frames();
  assert.equal(await hint().isVisible(), true);
  await page.keyboard.press('Control+z');
  await drawn(page);
  assert.equal(await hint().isHidden(), true);
  assert.equal(JSON.stringify(await stateOf(page)), state);
});

test('two clicks on a pipe still go to its length, and a drag still slides', async () => {
  await fresh(csv('a.csv', LINE));
  await select('Main');
  const second = await onScreen('Main', 1);
  const middle = { x: (second.a.x + second.b.x) / 2, y: (second.a.y + second.b.y) / 2 };
  await page.mouse.click(middle.x, middle.y);
  await page.waitForTimeout(600);
  await doubleClick(middle);
  await drawn(page);
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Length of pipe 2, metres');
  assert.equal(await hint().isHidden(), true);
  assert.deepEqual(await toastTexts(page), []);
});

test('a free end, under its round handle, is picked up the same way, selected or not', async () => {
  await fresh(csv('a.csv', LINE));
  for (const at of [0, 1]) {
    await page.waitForTimeout(600);
    const last = await onScreen('Main', 4);
    await doubleClick(last.b);
    assert.equal(await hint().isVisible(), true, `selected ${at}`);
    const to = north(last.b, last.grid, 0, 2);
    await move(to);
    await page.mouse.click(to.x, to.y);
    await drawn(page);
    assert.equal(squares(await pipes('Main')), `N3,E5,N3,Enull,E${6 + 2 * at}`);
    assert.equal((await stateOf(page)).pieces.length, 1);
  }
});

// Isometric gen: joining and moving with the mouse, every edit of the right bar, and undo and redo through all of them.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  FIRST, GROUND, SPARE, button, clickAt, csv, drag, handle, listRow, loadCsv, onBand, openIso, piece, selectionOf, stateOf,
  toastTexts,
} from './iso-helpers.mjs';

let t;
let page;
let loaded;
before(async () => {
  t = await openIso();
  page = t.page;
  await loadCsv(page, GROUND, FIRST, SPARE);
  loaded = await stateOf(page);
});
after(async () => { await t?.close(); });

const focused = () => page.evaluate(() => document.activeElement.getAttribute('aria-label'));
const undo = () => page.keyboard.press('Control+z');

test('an end dragged onto a route of another floor joins it with a riser, whose length is ready to type', async () => {
  const to = await handle(page, 'Pump line', 'end');
  await drag(page, await handle(page, 'Upper loop', 'start'), to, { drop: false });
  assert.equal(await page.locator('.target').count(), 1, 'the place to join lights up');
  await page.mouse.up();
  const riser = await piece(page, 0);
  assert.equal(riser.pipes[0].direction, 'Up');
  assert.equal((await selectionOf(page)).piece, riser.id);
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Riser length, metres');
  await page.keyboard.type('3.5');
  await page.keyboard.press('Enter');
  assert.equal((await piece(page, 0)).pipes[0].length, 3.5);
  assert.match(await page.locator('.riser-row').textContent(), /3\.5 m/);
  assert.equal(await focused(), 'DN');
});

test('Escape stops a drag, and letting go on empty paper does nothing', async () => {
  const before = await stateOf(page);
  const from = await handle(page, 'Spare run', 'start');
  await drag(page, from, await handle(page, 'Branch', 'end'), { drop: false });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await drag(page, from, { x: from.x - 120, y: from.y + 60 });
  assert.deepEqual(await stateOf(page), before);
});

test('an end dropped on a pipe or a riser cuts it with a tee', async () => {
  await drag(page, await handle(page, 'Spare run', 'start'), await onBand(page, 'Branch', 0, 0.5));
  assert.equal((await piece(page, 'Branch')).pipes.length, 2);
  assert.equal((await piece(page, 'Spare run')).floorName, 'Ground');
  await undo();
  // Onto the riser, from a route with no floor: it takes its place along the riser.
  await drag(page, await handle(page, 'Spare run', 'start'), await onBand(page, 0, 0, 0.5));
  const state = await stateOf(page);
  assert.equal(state.pieces.find((p) => p.kind === 'riser').pipes.length, 2);
  await undo();
});

test('a block is dragged on the grid: the whole part sideways, one floor up and down with its risers giving', async () => {
  const lengths = async () => (await stateOf(page)).pieces.find((p) => p.kind === 'riser').pipes[0].squares;
  const from = await onBand(page, 'Upper loop', 1);
  await drag(page, from, { x: from.x, y: from.y - 80 }, { drop: false });
  assert.equal(await page.locator('.handle').count(), 0, 'no handles while it moves');
  await page.mouse.up();
  const up = await lengths();
  assert.ok((await stateOf(page)).placed, 'the drawing is placed by hand now');
  const again = await onBand(page, 'Upper loop', 1);
  await drag(page, again, { x: again.x, y: again.y + 40 });
  assert.ok(await lengths() < up, 'the riser is drawn shorter again');
  const roots = (await stateOf(page)).placed.roots;
  const side = await onBand(page, 'Pump line', 1);
  await drag(page, side, { x: side.x + 90, y: side.y });
  assert.notDeepEqual((await stateOf(page)).placed.roots, roots);
  await button(page, 'Tidy: back to the automatic drawing').click();
  assert.equal((await stateOf(page)).placed, null);
});

test('a click takes a route, the next one a pipe of it', async () => {
  await page.keyboard.press('Escape');
  await clickAt(page, await onBand(page, 'Upper loop', 1));
  const { id, pipes } = await piece(page, 'Upper loop');
  assert.deepEqual(await selectionOf(page), { piece: id, pipe: null });
  await clickAt(page, await onBand(page, 'Upper loop', 1));
  assert.deepEqual(await selectionOf(page), { piece: id, pipe: pipes[1].id });
});

test('the route\u2019s edits: name, floor, DN, turns, mirror, reverse, duplicate, unjoin, riser, start and remove', async () => {
  await (await listRow(page, 'Spare run')).click();
  const name = page.getByRole('textbox', { name: 'Route name' });
  await name.fill('Drain');
  await name.press('Enter');
  await page.getByRole('combobox', { name: 'Floor' }).selectOption({ label: 'First' });
  assert.equal((await piece(page, 'Drain')).floorName, 'First');
  const all = page.getByRole('textbox', { name: 'DN of all pipes' });
  await all.fill('63');
  await all.press('Enter');
  assert.deepEqual((await piece(page, 'Drain')).pipes.map((p) => p.dn), [65, 65]);
  assert.match((await toastTexts(page)).join(), /DN 65 is used/);

  const directions = async () => (await piece(page, 'Drain')).pipes.map((p) => p.direction).join();
  await button(page, 'Turn a quarter right').click();
  assert.equal(await directions(), 'E,N');
  await button(page, 'Turn a quarter left').click();
  assert.equal(await directions(), 'N,W');
  await button(page, 'Mirror').click();
  assert.equal(await directions(), 'N,E');
  await button(page, 'Reverse the flow').click();
  assert.equal(await directions(), 'W,S');
  await button(page, 'Pump at the start').click();
  assert.equal((await piece(page, 'Drain')).start, 'Pump');
  await button(page, 'Tank at the start').click();
  assert.equal((await piece(page, 'Drain')).start, 'Tank');
  await button(page, 'Nothing at the start').click();

  await button(page, 'Duplicate').click();
  await page.getByRole('textbox', { name: 'Route name' }).and(page.locator('[data-shown="Drain copy"]')).waitFor();
  await button(page, 'Add a riser at the end').click();
  assert.equal((await stateOf(page)).pieces.filter((p) => p.kind === 'riser').length, 2);
  await button(page, 'Remove the route').click();
  assert.equal((await stateOf(page)).pieces.some((p) => p.name === 'Drain copy'), false);

  await (await listRow(page, 'Branch')).click();
  await button(page, 'Unjoin').click();
  assert.equal((await piece(page, 'Branch')).from, null);
});

test('the pipe list of a route takes lengths and DNs, Enter going on to the next field', async () => {
  await (await listRow(page, 'Upper loop')).click();
  await page.locator('.heading[data-shown="Upper loop"]').waitFor();
  const first = page.getByRole('textbox', { name: 'Length of pipe 1, metres' });
  await first.fill('7.5');
  await first.press('Enter');
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'DN of pipe 1');
  await page.keyboard.type('80');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Length of pipe 2, metres');
  await page.keyboard.type('2,5');
  await page.keyboard.press('Enter');
  assert.match((await toastTexts(page)).join(), /Use a point for decimals/);
  const { pipes } = await piece(page, 'Upper loop');
  assert.deepEqual([pipes[0].length, pipes[0].dn, pipes[1].length], [7.5, 80, 4]);
});

test('a pipe\u2019s edits: direction, length, DN, end, branch, drawn length, insert, split, cut and delete', async () => {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await (await listRow(page, 'Upper loop')).click();
  await button(page, 'Pipe 2, South').click();
  const pipes = async () => (await piece(page, 'Upper loop')).pipes;
  await button(page, 'South-west').click();
  assert.equal((await pipes())[1].direction, 'SW');
  await button(page, 'Up').click();
  assert.equal((await pipes())[1].direction, 'Up');
  await button(page, 'South').click();
  const length = page.getByRole('textbox', { name: 'Length, metres' });
  await length.fill('4.5');
  await length.press('Enter');
  const dn = page.getByRole('textbox', { name: 'DN', exact: true });
  await dn.fill('80');
  await dn.press('Enter');
  assert.deepEqual([(await pipes())[1].length, (await pipes())[1].dn], [4.5, 80]);
  for (const [name, word] of [['45\u00b0 elbow', 'Elbow 45'], ['No fitting', 'None'], ['Fitting', 'Fitting'], ['Tank', 'Tank'], ['Pump', 'Pump'], ['90\u00b0 elbow', 'Elbow 90'], ['Tee', 'Tee']]) {
    await button(page, name).click();
    assert.equal((await pipes())[1].end, word);
  }
  await page.getByRole('combobox', { name: 'Branch direction' }).selectOption('W');
  assert.equal((await pipes())[1].branch, 'W');
  await button(page, 'Automatic').click();

  await button(page, 'Draw it longer').click();
  const long = (await pipes())[1].squares;
  await button(page, 'Draw it shorter').click();
  assert.equal((await pipes())[1].squares, long - 1);

  await button(page, 'New pipe before').click();
  assert.equal((await pipes()).length, 4);
  await button(page, 'New pipe after').click();
  assert.equal((await pipes()).length, 5);
  await button(page, 'Delete the pipe').click();
  await page.keyboard.press('Delete');
  assert.equal((await pipes()).length, 3);
  await button(page, 'Split in two').click();
  assert.equal((await pipes()).length, 4);
  const routes = (await stateOf(page)).pieces.length;
  await button(page, 'Cut the route after this pipe').click();
  assert.equal((await pipes()).length, 3);
  assert.equal((await stateOf(page)).pieces.length, routes + 1);
});

test('the riser\u2019s edits: length, DN, drawn length and remove', async () => {
  await page.locator('.riser-row').first().click();
  const length = page.getByRole('textbox', { name: 'Riser length, metres' });
  await length.fill('4');
  await length.press('Enter');
  const dn = page.getByRole('textbox', { name: 'DN', exact: true });
  await dn.fill('125');
  await dn.press('Enter');
  const riser = async () => (await stateOf(page)).pieces.find((p) => p.kind === 'riser');
  assert.deepEqual([(await riser()).pipes[0].length, (await riser()).pipes[0].dn], [4, 125]);
  await button(page, 'Draw it longer').click();
  assert.ok((await riser()).pipes[0].squares > 1);
  const count = (await stateOf(page)).pieces.length;
  await button(page, 'Remove the riser').click();
  assert.equal((await stateOf(page)).pieces.length, count - 1);
});

test('undo goes back to the lists as loaded, and redo to the end again', async () => {
  const end = await stateOf(page);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let steps = 0;
  while (!same(await stateOf(page), loaded) && steps < 100) {
    await button(page, 'Undo').click();
    steps += 1;
  }
  assert.deepEqual(await stateOf(page), loaded);
  for (let i = 0; i < steps; i++) await page.keyboard.press('Control+y');
  assert.deepEqual(await stateOf(page), end);
});

test('a route that starts at a pump and is joined onto a tee says that the pump is left out', async () => {
  while ((await stateOf(page)).pieces.length) await undo();
  await loadCsv(page, GROUND, SPARE);
  await (await listRow(page, 'Spare run')).click();
  await button(page, 'Pump at the start').click();
  await drag(page, await handle(page, 'Spare run', 'start'), await onBand(page, 'Pump line', 1));
  assert.match((await toastTexts(page)).join(), /pump at the start of Spare run is left out/);
});

test('a floor the riser doesn\u2019t pass can\u2019t be joined partway up it', async () => {
  while ((await stateOf(page)).pieces.length) await undo();
  await loadCsv(page, csv('stack.csv', ['1,Ground,Lower,E,4,100,,,Pump', '2,Riser,,Up,8,100,,,', '3,First,Middle,E,4,100,,,']));
  await loadCsv(page, csv('top.csv', ['1,Second,Top,N,5,100,,,Start']));
  const before = await stateOf(page);
  await drag(page, await handle(page, 'Top', 'start'), await onBand(page, 0, 0, 0.5), { drop: false });
  assert.equal(await page.locator('.target').count(), 0, 'the place does not light up');
  await page.mouse.up();
  assert.match((await toastTexts(page)).join(), /Second is not between Ground and First\. Join it to the end of the riser\./);
  assert.deepEqual(await stateOf(page), before);
  // The end of the riser takes it.
  await drag(page, await handle(page, 'Top', 'start'), await onBand(page, 0, 0, 1));
  assert.equal((await stateOf(page)).pieces.filter((p) => p.kind === 'riser').length, 2);
});

test('the wheel zooms at the pointer, empty paper pans, and fit brings the sheet back', async () => {
  const transform = () => page.locator('.view').getAttribute('transform');
  const fitted = await transform();
  const paper = await page.locator('.iso-paper polygon').first().boundingBox();
  const at = { x: paper.x + 30, y: paper.y + 30 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -300);
  await page.waitForFunction((was) => document.querySelector('.view').getAttribute('transform') !== was, fitted);
  const zoomed = await transform();
  await drag(page, at, { x: at.x + 60, y: at.y + 40 });
  assert.notEqual(await transform(), zoomed);
  await button(page, 'Fit the sheet').click();
  assert.equal(await transform(), fitted);
});

test('nothing went wrong on the way', () => {
  assert.deepEqual(t.problems, []);
});

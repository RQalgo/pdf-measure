// Pulling pipes on the sheet: arrows, Shift, the length box, sliding, the fitting pop-up, Delete and a new route.
// All lists are invented.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { button, centre, clickAt, csv, drag, drawn, listRow, loadCsv, onBand, openIso, piece, selectionOf, stateOf } from './iso-helpers.mjs';

const LINE = csv('line.csv', ['1,Ground,Line,E,4,100,,,Start', '2,Ground,Line,N,6,80,,,', '3,Ground,Line,E,2,80,,,']);

let t;
let page;
before(async () => { t = await openIso(); page = t.page; });
after(async () => { await t?.close(); });

/** The sheet with one route only. */
async function fresh() {
  await page.reload();
  await page.waitForFunction(() => window.__iso);
  await loadCsv(page, LINE);
  await drawn(page);
}

const arrows = () => page.locator('.pull-arrow').evaluateAll((all) => all.map((a) => a.dataset.direction));
const arrow = (direction) => centre(page.locator(`.pull-arrow[data-direction="${direction}"]`));
const box = () => page.getByRole('textbox', { name: 'Length of the new pipe, metres' });
const undo = async () => { await page.keyboard.press('Control+z'); await drawn(page); };
const pipesOf = async (name = 'Line') => (await piece(page, name)).pipes;
const count = async () => (await stateOf(page)).pieces.length;

/** Clicks the route, then the point `t` of the way along its pipe `k` again. */
async function select(k, at, name = 'Line') {
  await clickAt(page, await onBand(page, name, 0, 0.5));
  await drawn(page);
  await clickAt(page, await onBand(page, name, k, at));
  await drawn(page);
}

test('a click takes the route, the next one a corner, an end or a pipe, and only then are there arrows', async () => {
  await fresh();
  await clickAt(page, await onBand(page, 'Line', 0));
  await drawn(page);
  assert.deepEqual(await arrows(), []);
  const [first, second] = await pipesOf();
  await clickAt(page, await onBand(page, 'Line', 0, 1));
  await drawn(page);
  assert.deepEqual((await selectionOf(page)).point, { pipe: first.id, at: 'end' });
  assert.deepEqual(await arrows(), ['E', 'S', 'Up', 'Down']);
  await clickAt(page, await onBand(page, 'Line', 1, 0.5));
  await drawn(page);
  assert.equal((await selectionOf(page)).pipe, second.id);
  assert.deepEqual(await arrows(), ['E', 'W', 'Up', 'Down']);
  assert.equal(await page.locator('.pull-arrow title').first().textContent(), 'Pull out a pipe');
});

test('Shift turns the arrows to the 45 degree directions while it is held', async () => {
  await fresh();
  await select(1, 0.5);
  await page.keyboard.down('Shift');
  await drawn(page);
  assert.deepEqual(await arrows(), ['NE', 'SE', 'SW', 'NW']);
  await page.keyboard.up('Shift');
  await drawn(page);
  assert.deepEqual(await arrows(), ['E', 'W', 'Up', 'Down']);
});

test('an arrow dragged out makes a pipe of that drawn length; Enter takes its metres in the same step of undo', async () => {
  await fresh();
  await select(2, 1);
  assert.deepEqual(await arrows(), ['N', 'E', 'S', 'Up', 'Down']);
  const from = await arrow('N');
  await drag(page, from, { x: from.x + 120, y: from.y - 70 }, { drop: false });
  assert.equal(await page.locator('.pull-line').count(), 1);
  await page.mouse.up();
  await drawn(page);
  const pipe = (await pipesOf()).at(-1);
  assert.deepEqual([pipe.direction, pipe.length, pipe.dn], ['N', null, 80]);
  assert.ok(pipe.squares > 3, `${pipe.squares}`);
  assert.equal(await box().evaluate((b) => b === document.activeElement), true);
  await page.keyboard.type('2.5');
  await page.keyboard.press('Enter');
  await drawn(page);
  assert.equal((await pipesOf()).at(-1).length, 2.5);
  assert.equal(await box().count(), 0);
  // The new end is selected, so the next pipe can be pulled from it.
  assert.deepEqual((await selectionOf(page)).point, { pipe: pipe.id, at: 'end' });
  assert.ok((await arrows()).length);
  await undo();
  assert.equal((await pipesOf()).length, 3);
});

test('a click on an arrow adds 3 squares; Escape in the box takes the pipe back', async () => {
  await fresh();
  await select(2, 1);
  await clickAt(page, await arrow('S'));
  await drawn(page);
  assert.equal((await pipesOf()).at(-1).squares, 3);
  await page.keyboard.press('Escape');
  await drawn(page);
  assert.equal((await pipesOf()).length, 3);
  assert.equal(await box().count(), 0);
});

test('an empty box stays "?", and leaving it keeps the pipe', async () => {
  await fresh();
  await select(1, 0.5);
  await clickAt(page, await arrow('E'));
  await drawn(page);
  await page.mouse.click(5, 200);
  await drawn(page);
  assert.equal(await box().count(), 0);
  const state = await stateOf(page);
  assert.equal(state.pieces.length, 2);
  assert.equal(state.pieces[1].pipes[0].length, null);
  // Out of the middle of a pipe: a new route with its tee, the metres shared.
  const line = await pipesOf();
  assert.equal(line.length, 4);
  assert.equal(line[1].length + line[2].length, 6);
  assert.ok(line[1].end.startsWith('Tee'));
  await undo();
  assert.equal(await count(), 1);
});

test('dragging the selected corner slides it: drawn lengths change, metres stay', async () => {
  await fresh();
  await select(0, 1);
  await clickAt(page, await button(page, 'Zoom in').boundingBox().then((b) => ({ x: b.x + 2, y: b.y + 2 })));
  await drawn(page);
  await page.locator('.ib[aria-label="Fit the sheet"]').click();
  await drawn(page);
  const corner = await onBand(page, 'Line', 0, 1);
  await drag(page, corner, { x: corner.x + 60, y: corner.y + 35 });
  await drawn(page);
  const [a, b] = await pipesOf();
  const state = await stateOf(page);
  assert.ok(state.placed);
  assert.ok(a.squares > 3, `${a.squares}`);
  assert.deepEqual([a.length, b.length], [4, 6]);
  assert.deepEqual((await selectionOf(page)).point, { pipe: a.id, at: 'end' });
  await undo();
  assert.equal((await stateOf(page)).placed, null);
});

test('the corner\u2019s pop-up sets its elbow; an end\u2019s what stands there', async () => {
  await fresh();
  await select(0, 1);
  await button(page, 'Not a bend').click();
  await drawn(page);
  assert.equal((await pipesOf())[0].end, 'None');
  await button(page, '90\u00b0').click();
  await drawn(page);
  assert.equal((await pipesOf())[0].end, '');
  await clickAt(page, await onBand(page, 'Line', 2, 1));
  await drawn(page);
  await button(page, 'Tank here').click();
  await drawn(page);
  assert.equal((await pipesOf())[2].end, 'Tank');
});

test('Delete takes the selected pipe and what follows closes up; with a corner selected it does nothing', async () => {
  await fresh();
  await select(0, 1);
  await page.keyboard.press('Delete');
  await drawn(page);
  assert.equal((await pipesOf()).length, 3);
  await clickAt(page, await onBand(page, 'Line', 1, 0.5));
  await drawn(page);
  await page.keyboard.press('Delete');
  await drawn(page);
  assert.deepEqual((await pipesOf()).map((p) => p.length), [4, 2]);
  await undo();
  await select(1, 0.5);
  await button(page, 'Remove pipe 2').click();
  await drawn(page);
  assert.equal((await pipesOf()).length, 2);
});

test('two quick clicks on a selected pipe go to its length', async () => {
  await fresh();
  await select(1, 0.5);
  const at = await onBand(page, 'Line', 1, 0.5);
  await page.mouse.dblclick(at.x, at.y);
  await drawn(page);
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Length of pipe 2, metres');
});

test('the + of Unassigned routes draws a new one, also on an empty sheet', async () => {
  await page.reload();
  await page.waitForFunction(() => window.__iso);
  await button(page, 'New route').click();
  await drawn(page);
  assert.equal(await page.locator('.iso-empty').isVisible(), false);
  const route = await piece(page, 'Route 1');
  assert.deepEqual([route.floor, route.pipes.length, route.pipes[0].direction, route.pipes[0].squares], [null, 1, 'E', 5]);
  assert.equal(await box().evaluate((b) => b === document.activeElement), true);
  await page.keyboard.type('7');
  await page.keyboard.press('Enter');
  await drawn(page);
  assert.equal((await piece(page, 'Route 1')).pipes[0].length, 7);
  await undo();
  assert.equal(await count(), 0);
});

test('with several routes selected, or a hidden one, nothing of the pulling shows', async () => {
  await fresh();
  await select(1, 0.5);
  await (await listRow(page, 'Line')).locator('xpath=..').getByRole('button', { name: 'Hide Line' }).click();
  await drawn(page);
  assert.deepEqual(await arrows(), []);
  await fresh();
  await button(page, 'New route').click();
  await page.keyboard.press('Enter');
  await drawn(page);
  assert.ok((await arrows()).length);
  await (await listRow(page, 'Line')).locator('button').first().click({ modifiers: ['Control'] });
  await drawn(page);
  assert.deepEqual(await arrows(), []);
  assert.deepEqual(t.problems, []);
});

test('the arrows stay inside the window at any zoom, and go when their point is out of it', async () => {
  await fresh();
  await select(2, 1);
  for (let i = 0; i < 2; i++) await button(page, 'Zoom in').click();
  await drawn(page);
  const stage = await page.locator('.iso-stage').boundingBox();
  assert.ok((await arrows()).length);
  for (const d of await arrows()) {
    const p = await arrow(d);
    assert.ok(p.x > stage.x && p.x < stage.x + stage.width && p.y > stage.y && p.y < stage.y + stage.height, `${d} ${p.x} ${p.y}`);
  }
  // Panned far to one side.
  for (let i = 0; i < 3; i++) {
    await drag(page, { x: stage.x + stage.width - 60, y: stage.y + 30 }, { x: stage.x + 30, y: stage.y + 30 });
  }
  await drawn(page);
  assert.deepEqual(await arrows(), []);
  assert.deepEqual(t.problems, []);
});

test('on a tee of the selected route a click takes the point, not the branch that leaves there', async () => {
  await page.reload();
  await page.waitForFunction(() => window.__iso);
  await loadCsv(page, csv('tee.csv', ['1,Ground,Main,E,4,100,,,Start', '2,Ground,Main,E,4,100,Tee,,', '3,Ground,Main,E,4,100,,,', '4,Ground,Side,N,3,80,,,2',
    '5,Ground,Other,S,3,80,,,2']));
  await drawn(page);
  await select(1, 1, 'Main');
  const [, second] = await pipesOf('Main');
  assert.deepEqual(await selectionOf(page), { piece: (await piece(page, 'Main')).id, pipe: null, point: { pipe: second.id, at: 'end' } });
  assert.deepEqual(await arrows(), ['Up', 'Down']);
});

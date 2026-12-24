// Isometric gen: the two bars (levels, eyes, removing, parking, the ends of a route), choosing the path of the table,
// splitting, and moving ends that are joined.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  FIRST, GROUND, SPARE, button, clickAt, csv, drag, drawn, handle, listRow, loadCsv, onBand, openIso, piece, selectionOf, stateOf,
  toastTexts,
} from './iso-helpers.mjs';

let t;
let page;
before(async () => {
  t = await openIso({ width: 1280, height: 720 });
  page = t.page;
});
after(async () => { await t?.close(); });

/** A short run that ends at a tee with nothing on it, and a length with three decimals. */
const STUB = csv('stub.csv', ['1,Ground,Stub,E,3.125,100,,,Start', '2,Ground,Stub,N,2,100,Tee,,']);

const sheetTexts = () => page.locator('.iso-canvas text').allTextContents();
const undo = () => page.keyboard.press('Control+z');
const fresh = async (...files) => {
  while ((await stateOf(page)).pieces.length) await undo();
  await page.keyboard.press('Escape');
  await loadCsv(page, ...files);
};
const risers = async () => (await stateOf(page)).pieces.filter((p) => p.kind === 'riser');
const level = async (floor, text) => {
  const field = page.getByRole('textbox', { name: `Finished floor level of ${floor}, metres` });
  await field.fill(text);
  await field.press('Enter');
};
const polygons = () => page.locator('.iso-canvas polygon').evaluateAll((all) => all.map((p) => p.getAttribute('points')));

test('the bars show two decimals at most, and leaving a field as it is keeps the stored length', async () => {
  await fresh(STUB);
  await (await listRow(page, 'Stub')).click();
  await drawn(page);
  assert.equal(await (await listRow(page, 'Stub')).locator('.route-metres').textContent(), '5.13 m');
  const first = page.getByRole('textbox', { name: 'Length of pipe 1, metres' });
  assert.equal(await first.inputValue(), '3.13');
  await first.focus();
  await first.press('Enter');
  assert.equal((await piece(page, 'Stub')).pipes[0].length, 3.125);
});

test('pump, tank, fitting or nothing go at the end too, taking the place of a tee there, on a route and on its copy', async () => {
  await button(page, 'Tank at the end').click();
  assert.equal((await piece(page, 'Stub')).pipes.at(-1).end, 'Tank');
  assert.match((await toastTexts(page)).join(), /tee at that end is replaced/);
  await button(page, 'Nothing at the end').click();
  await button(page, 'Duplicate').click();
  await page.locator('.heading[data-shown="Stub copy"]').waitFor();
  await button(page, 'Pump at the end').click();
  await button(page, 'Tank at the start').click();
  await (await listRow(page, 'Stub')).click();
  await button(page, 'Fitting at the end').click();
  await button(page, 'Pump at the start').click();
  const [one, copy] = [await piece(page, 'Stub'), await piece(page, 'Stub copy')];
  assert.deepEqual([one.start, one.pipes.at(-1).end, copy.start, copy.pipes.at(-1).end], ['Pump', 'Fitting', 'Tank', 'Pump']);
});

test('levels typed on the floors give the riser its length; a typed length can go back to automatic', async () => {
  await fresh(GROUND, FIRST);
  await level('Ground', '0');
  await level('First', '3,5');
  assert.match((await toastTexts(page)).join(), /Use a point for decimals/);
  await level('First', '3.456');
  await drag(page, await handle(page, 'Upper loop', 'start'), await handle(page, 'Pump line', 'end'));
  const [riser] = await risers();
  assert.equal(riser.pipes[0].length, null);
  // The length is known, so the dragged route stays selected and nothing is asked.
  assert.equal((await selectionOf(page)).piece, (await piece(page, 'Upper loop')).id);
  const row = page.locator('.riser-row');
  await drawn(page);
  assert.equal(await row.locator('.automatic').textContent(), '3.46 m');
  assert.equal(await row.locator('.automatic').getAttribute('title'), 'From the floor levels');
  await row.locator('.row-main').click();
  const field = page.getByRole('textbox', { name: 'Riser length, metres' });
  assert.deepEqual([await field.inputValue(), await field.getAttribute('placeholder')], ['', '3.46']);
  assert.match(await page.locator('.iso-right').textContent(), /Automatic, from the floor levels/);
  await field.fill('5');
  await field.press('Enter');
  assert.equal((await risers())[0].pipes[0].length, 5);
  await button(page, 'Back to automatic').click();
  assert.equal((await risers())[0].pipes[0].length, null);
});

test('the eye takes a floor or a route off the drawing and the table', async () => {
  assert.ok((await sheetTexts()).includes('First'));
  await button(page, 'Hide First').click();
  assert.ok(!(await sheetTexts()).includes('First'));
  await drawn(page);
  assert.match(await (await listRow(page, 'Upper loop')).getAttribute('class'), /\boff\b/);
  await button(page, 'Show First').click();
  await button(page, 'Hide Branch').click();
  assert.equal(await page.locator(`.band[data-piece="${(await piece(page, 'Branch')).id}"]`).count(), 0);
  await button(page, 'Show Branch').click();
  assert.equal(await page.locator(`.band[data-piece="${(await piece(page, 'Branch')).id}"]`).count(), 1);
});

test('a floor and a route are removed from the left bar; routes are parked in Unassigned routes, which is always there', async () => {
  const unassigned = page.locator('.unassigned');
  await drawn(page);
  assert.equal(await unassigned.locator('.floor-empty').count(), 1);
  await (await listRow(page, 'Branch')).locator('.row-main').dragTo(unassigned);
  assert.equal((await piece(page, 'Branch')).floorName, null);
  await undo();
  await button(page, 'Remove Ground').click();
  assert.match((await toastTexts(page)).join(), /2 routes are now in Unassigned routes\./);
  await drawn(page);
  assert.equal(await unassigned.locator('.route-row').count(), 2);
  await undo();
  await button(page, 'Remove Branch').click();
  assert.equal((await stateOf(page)).pieces.some((p) => p.name === 'Branch'), false);
  await undo();
});

test('flow arrows show the way of the flow, turn when it is reversed and can be switched off', async () => {
  await fresh(SPARE);
  const all = await polygons();
  await button(page, 'Arrows').click();
  const without = await polygons();
  assert.equal(all.length - without.length, 2, 'one arrow per pipe');
  await button(page, 'Arrows').click();
  await (await listRow(page, 'Spare run')).click();
  const arrows = async () => (await polygons()).filter((p) => !without.includes(p)).join();
  const before = await arrows();
  await button(page, 'Reverse the flow').click();
  assert.notEqual(await arrows(), before);
});

test('the table is taken from one clicked point to another, numbered along the way, and cleared again', async () => {
  await fresh(GROUND);
  const rows = async () => (await sheetTexts()).filter((s) => / to /.test(s) && s !== 'Not to scale');
  const all = await rows();
  await page.locator('.path-pick').click();
  assert.equal(await page.locator('.iso-hint').textContent(), 'Click the start of the table');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.iso-hint').isVisible(), false);
  await page.locator('.path-pick').click();
  await clickAt(page, await onBand(page, 'Branch', 0, 0.98));
  assert.equal(await page.locator('.iso-hint').textContent(), 'Click the end of the table');
  await clickAt(page, await onBand(page, 'Pump line', 0, 0.02));
  assert.ok((await stateOf(page)).path);
  assert.equal(await page.locator('.mark').count(), 2);
  assert.match((await rows())[0], /^Fitting to Point 1/);
  assert.ok(!(await rows()).some((s) => s.includes('End of Pump line')), 'what is not on the way is left out');
  await button(page, 'Table of the whole sheet again').click();
  assert.deepEqual(await rows(), all);
});

test('where several pieces meet, the path takes the start of the one joined last, so it goes along when that moves', async () => {
  await fresh(GROUND);
  await drawn(page);
  assert.equal(await page.locator('.path-pick').textContent(), 'Table: whole sheet');
  await page.locator('.path-pick').click();
  // The tee: the main ends a pipe there, and the branch starts there.
  await clickAt(page, await onBand(page, 'Branch', 0, 0));
  await clickAt(page, await onBand(page, 'Pump line', 0, 0.02));
  await drawn(page);
  const { path } = await stateOf(page);
  assert.deepEqual(path.from, { pipe: (await piece(page, 'Branch')).pipes[0].id, at: 'start' });
  await drawn(page);
  assert.equal(await page.locator('.path-pick').textContent(), 'Table: A to B');
  await button(page, 'Table of the whole sheet again').click();
});

test('a route is split where it is clicked, the two lengths shown at the pointer', async () => {
  await (await listRow(page, 'Pump line')).click();
  await button(page, 'Split the route').click();
  assert.equal(await page.locator('.iso-hint').textContent(), 'Click where to split Pump line');
  const point = await onBand(page, 'Pump line', 1, 0.5);
  await page.mouse.move(point.x, point.y);
  assert.match(await page.locator('.iso-tip').textContent(), /^\d+(\.\d+)? m +\| +\d+(\.\d+)? m$/);
  const count = (await stateOf(page)).pieces.length;
  await clickAt(page, point);
  assert.equal((await stateOf(page)).pieces.length, count + 1);
  assert.equal(await page.locator('.iso-hint').isVisible(), false);
});

test('a joined end is dragged off, onto another route, or left where it is; Delete removes the route', async () => {
  await fresh(GROUND, SPARE);
  await drag(page, await handle(page, 'Spare run', 'start'), await handle(page, 'Branch', 'end'));
  assert.ok((await piece(page, 'Spare run')).from);
  const joined = await stateOf(page);
  // Selecting the route shows the handles of both its ends, joined or not.
  await (await listRow(page, 'Spare run')).click();
  await drawn(page);
  assert.match(await page.locator('.iso-right .end-row').first().textContent(), /Joined to Branch/);
  const from = await handle(page, 'Spare run', 'start');
  await drag(page, from, { x: from.x + 4, y: from.y + 3 });
  assert.deepEqual(await stateOf(page), joined);
  await drag(page, from, { x: from.x, y: from.y + 130 });
  await (await listRow(page, 'Spare run')).click();
  await drawn(page);
  assert.doesNotMatch(await page.locator('.iso-right').textContent(), /Joined to/);
  await undo();
  await (await listRow(page, 'Spare run')).click();
  await drag(page, await handle(page, 'Spare run', 'start'), await handle(page, 'Pump line', 'end'));
  await page.getByText('Joined to Pump line').waitFor();
  await page.keyboard.press('Delete');
  assert.equal((await stateOf(page)).pieces.some((p) => p.name === 'Spare run'), false);
});

test('nothing went wrong on the way', () => {
  assert.deepEqual(t.problems, []);
});

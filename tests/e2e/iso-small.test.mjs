// Isometric gen, the small changes of round 11: the top bar, the start of a new sheet, the DN fields of the right bar, the
// selected pipe, the names of routes from several files and floors in the order of their levels. All rows are invented.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { button, csv, drawn, listRow, loadCsv, openIso, piece, selectionOf, stateOf, toastTexts } from './iso-helpers.mjs';

let t;
let page;
before(async () => {
  t = await openIso({ width: 1280, height: 720 });
  page = t.page;
});
after(async () => { await t?.close(); });

const LINE = csv('line.csv', ['1,B1,Line,E,4,100,,,Pump', '2,B1,Line,N,6,,,,', '3,B1,Line,E,3,,,,', '4,B1,Line,N,2,80,,,']);
const undo = () => page.keyboard.press('Control+z');
const fresh = async (...files) => {
  while ((await stateOf(page)).pieces.length) await undo();
  await page.keyboard.press('Escape');
  await loadCsv(page, ...files);
};
const sizes = async (name = 'Line') => (await piece(page, name)).pipes.map((p) => p.dn);
const field = (name) => page.getByRole('textbox', { name, exact: true });
const focusedName = () => page.evaluate(() => document.activeElement.getAttribute('aria-label'));
const marked = () => page.locator('.iso-right .marked').evaluateAll((all) => all.map((row) => row.dataset.pipe));
const sheetMark = () => page.locator('.iso-canvas .sel-pipe').evaluateAll((all) => all.map((l) => `${l.getAttribute('x1')},${l.getAttribute('y1')}`));

test('a new sheet has one empty floor, is not unsaved, and the two ways in are on the top bar', async () => {
  assert.deepEqual((await stateOf(page)).floors.map((f) => f.name), ['Floor 1']);
  assert.equal(await page.title(), 'Isometric gen');
  assert.equal(await page.locator('.iso-empty').isVisible(), true);
  for (const name of ['Load list', 'Paste rows', 'Save', 'Load', 'Undo', 'Redo', 'Download', 'Help']) {
    assert.equal(await page.locator('.topbar').getByRole('button', { name, exact: true }).count(), 1, name);
  }
  assert.deepEqual(await page.locator('.panel-head button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label'))), ['New floor']);
  assert.equal(await page.locator('.unassigned h3').textContent(), 'Unassigned routes');
});

test('the top bar fits a window 1000 wide, with and without its words', async () => {
  await loadCsv(page, LINE);
  for (const width of [1000, 1100, 1280, 1440]) {
    await page.setViewportSize({ width, height: 720 });
    const out = await page.locator('.topbar').evaluate((bar) => {
      const boxes = [...bar.querySelectorAll('button, h1')].filter((n) => n.offsetWidth).map((n) => n.getBoundingClientRect())
        .sort((a, b) => a.left - b.left);
      return boxes.every((box, i) => box.right <= window.innerWidth && (!i || box.left >= boxes[i - 1].right));
    });
    assert.ok(out, `nothing overlaps or is cut at ${width}`);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  // The floor that came with the sheet gave way to the list's own.
  assert.deepEqual((await stateOf(page)).floors.map((f) => f.name), ['B1']);
});

test('the DN fields complete, round, step with the keys and take the size beside them', async () => {
  await fresh(LINE);
  await (await listRow(page, 'Line')).click();
  await drawn(page);
  const dn = (n) => field(`DN of pipe ${n}`);
  await dn(2).click();
  await drawn(page);
  await page.keyboard.type('6');
  assert.equal(await dn(2).inputValue(), '65');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'DN of pipe 3');
  assert.deepEqual(await sizes(), [100, 65, null, 80]);
  await page.keyboard.press('=');
  await drawn(page);
  assert.equal(await focusedName(), 'DN of pipe 4');
  assert.deepEqual(await sizes(), [100, 65, 65, 80]);
  await page.keyboard.press('ArrowUp');
  await drawn(page);
  assert.equal(await focusedName(), 'DN of pipe 3');
  await page.keyboard.type('77');
  await page.keyboard.press('ArrowDown');
  assert.match((await toastTexts(page)).join(), /77 rounded to DN 80/);
  assert.deepEqual(await sizes(), [100, 65, 80, 80]);
});

test('an empty DN offers the sizes beside it, and Fill fills all of them in one step', async () => {
  await fresh(LINE);
  await (await listRow(page, 'Line')).click();
  await drawn(page);
  await button(page, 'Pipe 2: same as the pipe above, 100').click();
  await drawn(page);
  assert.deepEqual(await sizes(), [100, 100, null, 80]);
  await undo();
  await drawn(page);
  await button(page, 'Fill 2 empty DN').click();
  await drawn(page);
  assert.deepEqual(await sizes(), [100, 100, 100, 80]);
  await undo();
  assert.deepEqual(await sizes(), [100, null, null, 80]);
});

test('Enter in a length goes to the next length, Tab across to the DN, and the boxes are one size', async () => {
  await drawn(page);
  await field('Length of pipe 1, metres').click();
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');
  await drawn(page);
  assert.equal(await focusedName(), 'Length of pipe 2, metres');
  await page.keyboard.type('7');
  await page.keyboard.press('Tab');
  await drawn(page);
  assert.equal(await focusedName(), 'DN of pipe 2');
  assert.deepEqual((await piece(page, 'Line')).pipes.slice(0, 2).map((p) => p.length), [5, 7]);
  const [length, dn] = [await field('Length of pipe 2, metres').boundingBox(), await field('DN of pipe 2').boundingBox()];
  assert.deepEqual([length.width, length.height], [dn.width, dn.height]);
});

test('a selected pipe stays marked on both sides; pointing at another row marks that one meanwhile', async () => {
  await fresh(LINE);
  await (await listRow(page, 'Line')).click();
  await drawn(page);
  const ids = (await piece(page, 'Line')).pipes.map((p) => p.id);
  assert.deepEqual(await marked(), []);
  await page.locator(`[data-pipe="${ids[2]}"] .way`).click();
  await drawn(page);
  assert.equal((await selectionOf(page)).pipe, ids[2]);
  assert.deepEqual(await marked(), [ids[2]]);
  const third = await sheetMark();
  assert.equal(third.length, 1);
  await page.mouse.move(5, 500);
  assert.deepEqual(await sheetMark(), third);
  await page.locator(`[data-pipe="${ids[0]}"] .way`).hover();
  assert.notDeepEqual(await sheetMark(), third);
  await page.mouse.move(5, 500);
  assert.deepEqual(await sheetMark(), third);
  // Getting into a field selects its pipe, and typing goes on.
  await field('Length of pipe 2, metres').click();
  await drawn(page);
  assert.deepEqual(await marked(), [ids[1]]);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('8.5');
  await page.keyboard.press('Tab');
  await drawn(page);
  assert.equal((await piece(page, 'Line')).pipes[1].length, 8.5);
  assert.equal(await focusedName(), 'DN of pipe 2');
});

test('the trash stands beside the name, and there is no button for a riser', async () => {
  const name = await field('Route name').boundingBox();
  const trash = await button(page, 'Remove the route').boundingBox();
  assert.ok(trash.x >= name.x + name.width && trash.y < name.y + name.height && trash.y + trash.height > name.y);
  assert.equal(await button(page, 'Add a riser at the end').count(), 0);
  assert.equal(await button(page, 'Arrows').count(), 1);
});

test('two files with a Route 1 are told apart, and show where they are from', async () => {
  const file = (name) => csv(name, ['1,B1,Route 1,E,4,100,,,Start']);
  await fresh(file('roof.csv'));
  await drawn(page);
  assert.equal(await page.locator('.route-source').count(), 0);
  await loadCsv(page, file('plant.csv'));
  await drawn(page);
  assert.deepEqual(await page.locator('.route-name').allTextContents(), ['Route 1 (A)', 'Route 1 (B)']);
  // The lines say which file each letter is.
  assert.deepEqual(await page.locator('.route-source').allTextContents(), ['A: roof.csv', 'B: plant.csv']);
  await (await listRow(page, 'Route 1 (B)')).click();
  await drawn(page);
  assert.equal(await page.locator('.iso-right .source').textContent(), 'B: plant.csv');
  assert.equal(await page.locator('.iso-right .source').getAttribute('title'), 'B: plant.csv');
  await undo();
  await drawn(page);
  assert.deepEqual(await page.locator('.route-name').allTextContents(), ['Route 1']);
});

test('on a floor a route says its source, unless its name has the page and there is one file', async () => {
  await fresh(csv('roof.csv', ['1,B1,Route 1,E,4,100,,,Start', '2,B1,Main,N,4,100,,,']));
  await drawn(page);
  await loadCsv(page, csv('plant.csv', ['1,B1,Route 1,E,4,100,,,Start']));
  await drawn(page);
  assert.deepEqual(await page.locator('.route-source').allTextContents(), ['A: roof.csv', 'A: roof.csv', 'B: plant.csv']);
});

test('unassigned routes say their source once, in the heading of the group', async () => {
  await fresh(csv('roof.csv', ['1,,Main,E,4,100,,,Start']));
  await drawn(page);
  await loadCsv(page, csv('plant.csv', ['1,,Other,E,4,100,,,Start']));
  await drawn(page);
  assert.deepEqual(await page.locator('.tray-source').allTextContents(), ['roof.csv', 'plant.csv']);
  // Where two files have a Route 1, the headings say the letters.
  await loadCsv(page, csv('plant.csv', ['1,,Route 1,E,4,100,,,Start']), csv('spare.csv', ['1,,Route 1,E,4,100,,,Start']));
  await drawn(page);
  assert.deepEqual(await page.locator('.tray-source').allTextContents(), ['roof.csv', 'A: plant.csv', 'B: spare.csv']);
  assert.equal(await page.locator('.route-source').count(), 0);
});

test('floors sort by their levels, and a move against them is off', async () => {
  await fresh(csv('two.csv', ['1,Low,A,E,4,100,,,Start', '2,High,B,E,4,100,,,Start']));
  await drawn(page);
  const level = async (floor, text) => {
    const input = field(`Finished floor level of ${floor}, metres`);
    await input.fill(text);
    await input.press('Enter');
    await drawn(page);
  };
  const shown = () => page.locator('.floor-name').evaluateAll((all) => all.map((i) => i.value));
  await level('Low', '6');
  await level('High', '-3');
  assert.deepEqual(await shown(), ['Low', 'High']);
  assert.equal(await page.getByRole('button', { name: 'Move High up', includeHidden: true }).isDisabled(), true);
  await level('High', '9');
  assert.deepEqual(await shown(), ['High', 'Low']);
});

test('nothing went wrong on the way', () => {
  assert.deepEqual(t.problems, []);
});

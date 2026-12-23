// Isometric gen: the sheet file (Save, Load, the unsaved dot, dropped files), dragged labels and gaps at crossings.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { FIRST, GROUND, button, csv, drag, drawn, loadCsv, openIso, stateOf, toastTexts } from './iso-helpers.mjs';

let t;
let page;
before(async () => {
  t = await openIso({ width: 1280, height: 720 });
  page = t.page;
});
after(async () => { await t?.close(); });

/** East, north, back west and then south across the first pipe. */
const LOOP = csv('loop.csv', ['1,Ground,Loop,E,10,100,,,Start', '2,Ground,Loop,N,5,100,,,', '3,Ground,Loop,W,5,100,,,', '4,Ground,Loop,S,20,100,,,']);

const save = () => button(page, 'Save');
const dirty = async () => {
  await drawn(page);
  return (await save().getAttribute('data-dirty')) === 'true';
};
const asksToLeave = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
const tableTexts = () => page.locator('.iso-table text').allTextContents();
const dialog = () => page.locator('dialog[open]');
const asFile = (name, text, mimeType = 'text/plain') => ({ name, mimeType, buffer: Buffer.from(text) });
const drop = (name, text) => page.evaluate(({ name, text }) => {
  const data = new DataTransfer();
  data.items.add(new File([text], name));
  for (const type of ['dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
}, { name, text });
/** A new page with nothing on it, without the browser's file pickers when `pickers` is false. */
const reload = async ({ pickers = false } = {}) => {
  await page.reload();
  await page.waitForFunction(() => window.__iso);
  if (!pickers) await page.evaluate(() => { window.showSaveFilePicker = undefined; window.showOpenFilePicker = undefined; });
};

let sheetText;
let table;

test('the dot shows unsaved work; Ctrl+S without file pickers downloads, and the loaded file gives the same table', async () => {
  await reload();
  assert.equal(await dirty(), false);
  assert.equal(await asksToLeave(), false);
  await loadCsv(page, GROUND, FIRST);
  const title = page.getByRole('textbox', { name: /title/i });
  await title.fill('Invented plant');
  assert.equal(await dirty(), true);
  assert.match(await page.title(), /^\u25cf /);
  assert.equal(await asksToLeave(), true);
  // Ctrl+S in the field takes it over first.
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  assert.equal(download.suggestedFilename(), 'Invented plant.isometric.txt');
  sheetText = await readFile(await download.path(), 'utf8');
  assert.match(sheetText, /^ISOMETRIC GEN SHEET/);
  assert.equal(await dirty(), false);
  assert.equal(await asksToLeave(), false);
  table = await tableTexts();
  const state = await stateOf(page);

  await reload();
  assert.equal((await stateOf(page)).pieces.length, 0);
  await page.setInputFiles('#sheet-input', asFile('plant.isometric.txt', sheetText));
  await page.waitForFunction(() => window.__iso.store.state.pieces.length);
  assert.deepEqual(await stateOf(page), state);
  assert.deepEqual(await tableTexts(), table);
  assert.equal(await dirty(), false);
  assert.equal(await button(page, 'Undo').isDisabled(), true);
});

test('a change asks before another sheet replaces it, and undone it counts as saved', async () => {
  await page.locator('.iso-floors .eye').first().click();
  assert.equal(await dirty(), true);
  await page.setInputFiles('#sheet-input', asFile('plant.isometric.txt', sheetText));
  await dialog().getByText('Replace this sheet?').waitFor();
  await dialog().getByRole('button', { name: 'Cancel' }).click();
  assert.equal((await stateOf(page)).hidden.length, 1);
  await page.keyboard.press('Control+z');
  assert.equal(await dirty(), false);
});

test('Ctrl+S asks where the first time, then writes to the same file', async () => {
  await reload({ pickers: true });
  await page.evaluate(() => {
    window.picks = [];
    window.writes = [];
    window.showSaveFilePicker = async ({ suggestedName }) => {
      window.picks.push(suggestedName);
      return {
        name: 'chosen.isometric.txt',
        createWritable: async () => ({ write: async (text) => { window.writes.push(text); }, close: async () => {} }),
      };
    };
  });
  await loadCsv(page, GROUND);
  await save().click();
  await page.waitForFunction(() => window.writes.length === 1);
  await page.locator('.iso-floors .eye').first().click();
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => window.writes.length === 2);
  assert.deepEqual(await page.evaluate(() => window.picks), ['isometric.isometric.txt']);
  assert.equal(await dirty(), false);
});

test('a dropped file is known by its content: a sheet is loaded, others are said to be what they are', async () => {
  await reload();
  await drop('whatever.csv', sheetText);
  await page.waitForFunction(() => window.__iso.store.state.pieces.length);
  assert.deepEqual(await tableTexts(), table);
  await drop('drawing.txt', '%PDF-1.7 not really');
  await dialog().getByText(/This is a PDF drawing/).waitFor();
  await dialog().getByRole('button').first().click();
  await page.setInputFiles('#sheet-input', asFile('rows.txt', GROUND.buffer.toString()));
  await dialog().getByText(/This is a pipe list/).waitFor();
  await dialog().getByRole('button').first().click();
  await page.setInputFiles('#sheet-input', asFile('cut.txt', sheetText.slice(0, 600)));
  await dialog().getByText(/end of the file is missing/).waitFor();
  await dialog().getByRole('button').first().click();
  assert.deepEqual(await tableTexts(), table);
});

const labelNodes = () => page.locator('.iso-drawing text');
const middle = async (locator) => {
  const box = await locator.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test('a label is dragged in one step of Undo, gets a line when far, and Tidy puts it back', async () => {
  await reload();
  await loadCsv(page, GROUND);
  const label = labelNodes().filter({ hasText: '6.0m' });
  const from = await middle(label);
  await page.mouse.move(from.x, from.y);
  await page.locator('.iso-overlay .label-box').waitFor();
  assert.equal(await page.locator('.iso-canvas').evaluate((n) => n.style.cursor), 'move');
  const lines = () => page.locator('.iso-drawing polyline[stroke="#6b6b6b"]').count();
  assert.equal(await lines(), 0);
  await drag(page, from, { x: from.x + 20, y: from.y + 90 });
  const state = await stateOf(page);
  assert.equal(Object.keys(state.labels).length, 1);
  assert.equal(state.placed, null, 'the label moved, not the route');
  const to = await middle(label);
  assert.ok(Math.abs(to.x - from.x - 20) < 3 && Math.abs(to.y - from.y - 90) < 3, `${to.x - from.x}, ${to.y - from.y}`);
  assert.equal(await lines(), 1);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await stateOf(page)).labels, {});
  await page.keyboard.press('Control+y');
  await button(page, 'Tidy: back to the automatic drawing').click();
  assert.deepEqual((await stateOf(page)).labels, {});
});

test('where two pipes cross without meeting, one of them is broken', async () => {
  await reload();
  await loadCsv(page, LOOP);
  assert.equal(await page.locator('.iso-drawing polyline[stroke="#1a73e8"]').count(), 5);
  assert.equal((await toastTexts(page)).length, 0);
});

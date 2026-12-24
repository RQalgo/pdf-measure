// Isometric gen: getting routes in, floors, the sheet settings, the downloads and the warning before leaving.

import assert from 'node:assert/strict';
import { readXlsx } from '../../js/core/xlsx.js';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import {
  FIRST, GROUND, HEADER, SPARE, button, csv, listRow, loadCsv, openIso, piece, stateOf, toastTexts, drawn,
} from './iso-helpers.mjs';

let t;
let page;
before(async () => {
  t = await openIso({ width: 1280, height: 720 });
  page = t.page;
});
after(async () => { await t?.close(); });

const sheetTexts = () => page.locator('.iso-canvas text').allTextContents();

test('an empty page offers the two ways in, and leaving it asks nothing', async () => {
  assert.equal(await page.locator('.iso-empty').isVisible(), true);
  assert.equal(await page.locator('.iso-canvas').isVisible(), false);
  assert.equal(await page.getByRole('button', { name: 'Download' }).isDisabled(), true);
  assert.equal(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), false);
});

test('a refused row is listed by its number and nothing is loaded', async () => {
  await page.setInputFiles('#csv-input', [GROUND, csv('bad.csv', ['1,Ground,A,N,3,150,,,Start', '2,Ground,A,Sideways,4,100,,,'])]);
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  assert.match(await dialog.textContent(), /Nothing was loaded.*bad\.csv: Row 3/s);
  await button(page, 'Close').click();
  assert.equal((await stateOf(page)).pieces.length, 0);
});

test('CSV files come in several at once, as one step of undo, on their floors', async () => {
  await loadCsv(page, GROUND, FIRST, SPARE);
  assert.equal((await piece(page, 'Pump line')).floorName, 'Ground');
  assert.equal((await piece(page, 'Upper loop')).floorName, 'First');
  assert.equal((await piece(page, 'Spare run')).floorName, null);
  await drawn(page);
  assert.match(await page.locator('.unassigned').textContent(), /spare\.csv.*Spare run/s);
  assert.ok((await sheetTexts()).includes('Pump to Point 1'));
  await page.keyboard.press('Control+z');
  assert.equal((await stateOf(page)).pieces.length, 0);
  await page.keyboard.press('Control+y');
  assert.equal((await stateOf(page)).pieces.length, 4);
  assert.equal(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), true);
});

test('rows pasted in the dialog are added beside what is there', async () => {
  await button(page, 'Paste rows').click();
  await page.getByRole('textbox', { name: 'Rows of a pipe list' }).fill(`${HEADER}\n1,Roof,Vent,N,2,50,,,Start`);
  await page.getByRole('dialog').getByRole('button', { name: 'Load', exact: true }).click();
  await page.locator('.route-name', { hasText: 'Vent' }).waitFor();
  assert.equal((await piece(page, 'Vent')).floorName, 'Roof');
  await button(page, 'Undo').click();
});

test('a CSV file dropped on the page is loaded', async () => {
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.items.add(new File([text], 'dropped.csv', { type: 'text/csv' }));
    for (const type of ['dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
  }, `${HEADER}\n1,Roof,Overflow,N,2,50,,,Start`);
  await page.locator('.route-name', { hasText: 'Overflow' }).waitFor();
  assert.equal((await piece(page, 'Overflow')).floorName, 'Roof');
  await button(page, 'Undo').click();
});

test('a route and a whole group are dragged onto floors; floors are renamed, added, moved and removed', async () => {
  await (await listRow(page, 'Spare run')).locator('.row-main').dragTo(page.locator('.floor').filter({ has: page.locator('input[aria-label="Floor name"]') }).first());
  assert.equal((await piece(page, 'Spare run')).floorName, 'First');
  await drawn(page);
  assert.equal(await page.locator('.unassigned .route-row').count(), 0);
  await button(page, 'Undo').click();

  await button(page, 'New floor').click();
  await page.locator('.floor').nth(2).waitFor();
  const top = page.locator('.floor-name').first();
  await drawn(page);
  assert.equal(await top.inputValue(), 'Floor 3');
  await top.fill('Roof');
  await top.press('Enter');
  assert.deepEqual((await stateOf(page)).floors.map((f) => f.name), ['Ground', 'First', 'Roof']);
  await page.locator('.tray-source').dragTo(page.locator('.floor').first());
  assert.equal((await piece(page, 'Spare run')).floorName, 'Roof');
  await button(page, 'Undo').click();

  await page.locator('.floor').first().hover();
  await button(page, 'Move Roof down').click();
  assert.deepEqual((await stateOf(page)).floors.map((f) => f.name), ['Ground', 'Roof', 'First']);
  await button(page, 'Move Roof up').click();
  await button(page, 'Remove Roof').click();
  assert.deepEqual((await stateOf(page)).floors.map((f) => f.name), ['Ground', 'First']);

  await page.locator('.floor-name').first().fill('Ground');
  await page.locator('.floor-name').first().press('Enter');
  assert.match((await toastTexts(page)).join(), /already a floor called Ground/);
  await drawn(page);
  assert.equal(await page.locator('.floor-name').first().inputValue(), 'First');
});

test('the sheet settings change the table: title, footer, detail, Floor, DN and risers', async () => {
  await page.getByRole('textbox', { name: 'Title' }).fill('Sample plant room');
  await page.getByRole('textbox', { name: 'Footer' }).fill('Invented for a test');
  await page.getByRole('textbox', { name: 'Footer' }).press('Enter');
  let texts = await sheetTexts();
  assert.ok(texts.includes('Sample plant room') && texts.includes('Invented for a test'));
  assert.ok(texts.includes('Floor') && texts.includes('DN') && texts.includes('Bends'));
  await button(page, 'Detailed').click();
  assert.ok((await sheetTexts()).includes('45\u00b0'));
  await button(page, 'Floor').click();
  await button(page, 'DN').click();
  texts = await sheetTexts();
  assert.ok(!texts.includes('Floor') && !texts.includes('DN'));
  await button(page, 'Floor').click();
  await button(page, 'DN').click();
  await button(page, 'Combined').click();
  await button(page, 'Risers').click();
  assert.equal((await stateOf(page)).settings.showRisers, false);
  await button(page, 'Risers').click();
});

test('the downloads open and hold the texts of the table, without the blocks', async () => {
  const take = async (kind) => {
    await page.getByRole('button', { name: 'Download' }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: kind }).click()]);
    return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
  };
  const table = await take('Excel');
  assert.equal(table.name, 'Sample plant room.xlsx');
  const { sheets } = await readXlsx(table.bytes);
  assert.deepEqual(sheets.map((s) => s.name), ['Pipe list', 'Summary']);
  assert.match(sheets[0].rows.join(), /Pump line.*Upper loop.*Spare run/s);

  const png = await take('PNG');
  assert.deepEqual([...png.bytes.subarray(1, 4)].map((c) => String.fromCharCode(c)).join(''), 'PNG');
  assert.deepEqual([png.bytes.readUInt32BE(16), png.bytes.readUInt32BE(20)], [595 * 3, 842 * 3]);

  const pdf = await take('PDF');
  assert.equal(pdf.name, 'Sample plant room.pdf');
  const read = await page.evaluate(async (data) => {
    const pdfjs = await import('./vendor/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
    const task = pdfjs.getDocument({ data: new Uint8Array(data) });
    const doc = await task.promise;
    const content = await (await doc.getPage(1)).getTextContent();
    const out = { pages: doc.numPages, texts: content.items.map((i) => i.str) };
    await task.destroy();
    return out;
  }, [...pdf.bytes]);
  assert.equal(read.pages, 1);
  for (const text of ['Section', 'Pump to Point 1', 'Sample plant room', 'Invented for a test']) assert.ok(read.texts.includes(text), text);
});

test('the checks are counted, and a click on one selects its thing', async () => {
  await button(page, '2 things to check').click();
  await page.getByRole('menuitem', { name: 'Spare run has no floor.' }).click();
  assert.equal((await page.evaluate(() => window.__iso.store.selection)).piece, (await piece(page, 'Spare run')).id);
});

test('the help opens with the page\u2019s own text, and fits', async () => {
  await page.keyboard.press('Escape');
  await button(page, 'Help').click();
  const dialog = page.getByRole('dialog');
  assert.match(await dialog.textContent(), /How to use Isometric gen/);
  const box = await dialog.boundingBox();
  assert.ok(box.y >= 0 && box.y + box.height <= 720, `the dialog is ${box.height} high`);
  await button(page, 'Close').click();
});

test('nothing went wrong on the way', () => {
  assert.deepEqual(t.problems, []);
});

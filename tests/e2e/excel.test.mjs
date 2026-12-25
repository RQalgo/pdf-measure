// The pipe list as an Excel file, from Export and Download to Load list and drop. All names and figures are invented.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { readXlsx, writeXlsx } from '../../js/core/xlsx.js';
import { pipeListSheet } from '../../js/iso/pipe-list.js';
import { FIXTURES, openFixtures } from './helpers.mjs';
import { GROUND, SPARE, button, loadCsv, openIso, stateOf } from './iso-helpers.mjs';
import { driver } from './route-helpers.mjs';

const NAME = 'a1-landscape-1-100';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
let t;
let d;
/** The workbook that Export gave, and the rows and table of the sheet that the button in PDF Measure made. */
let exported;
let handed;
before(async () => {
  t = await openIso();
  await t.page.goto(t.server.url);
  await t.page.waitForFunction(() => window.__app);
  await openFixtures(t, NAME);
  d = driver(t);
  await d.setScale(100);
});
after(async () => { await t?.close(); });

/** The list and the table of the sheet on an Isometric gen page, metres with the two decimals that the file holds. */
const listed = (page) => page.evaluate(async () => {
  const { rowsOf, sheetOf } = await import('./js/iso/model.js');
  const { state } = window.__iso.store;
  const two = (key, value) => (key === 'length' || key === 'distance') && value !== null ? Math.round(value * 100) / 100 : value;
  return JSON.parse(JSON.stringify({ rows: rowsOf(state).rows, table: sheetOf(state).sheet.table }, two));
});

async function freshIso() {
  const page = await t.page.context().newPage();
  page.on('pageerror', (err) => { throw err; });
  await page.goto(`${t.server.url}isometric.html`);
  await page.waitForFunction(() => window.__iso);
  return page;
}

const loaded = (page) => page.waitForFunction(() => window.__iso.store.state.pieces.length > 0);

async function takeExcel(page) {
  await button(page, 'Download').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Excel' }).click()]);
  return { name: download.suggestedFilename(), buffer: await readFile(await download.path()) };
}

test('Export downloads a workbook; the writer is not fetched before that', async () => {
  const { points } = FIXTURES[NAME].pages[0].routes[0];
  await d.viewModes.route(points);
  await d.press('t');
  for (const p of points) await d.click(p);
  await d.press('Enter');
  const fetched = () => t.page.evaluate(() => performance.getEntriesByType('resource').some((r) => r.name.endsWith('/js/core/xlsx.js')));
  assert.equal(await fetched(), false);
  const [download] = await Promise.all([t.page.waitForEvent('download'), button(t.page, 'Export').click()]);
  assert.equal(await fetched(), true);
  assert.equal(download.suggestedFilename(), `${NAME} - pipe lengths.xlsx`);
  exported = { name: download.suggestedFilename(), mimeType: XLSX, buffer: await readFile(await download.path()) };
  const { sheets } = await readXlsx(exported.buffer);
  assert.deepEqual(sheets.map((s) => s.name), ['Pipe list', 'Summary']);
  assert.ok(sheets[1].rows.some((r) => r[0] === 'By route'));

  const [tab] = await Promise.all([t.page.context().waitForEvent('page'), button(t.page, 'Isometric gen').click()]);
  await tab.waitForFunction(() => window.__iso);
  await loaded(tab);
  handed = await listed(tab);
  await tab.close();
  assert.ok(handed.table.sections.length > 0);
});

test('Load list takes the exported file and gives the sheet that the button gave', async () => {
  const page = await freshIso();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(page, 'Load list').click()]);
  await chooser.setFiles(exported);
  await loaded(page);
  assert.deepEqual(await listed(page), handed);
  assert.equal(await button(page, 'Load list').getAttribute('title'), 'Load pipe lists (Excel or CSV)');
  await page.close();
});

test('so does dropping it on the page', async () => {
  const page = await freshIso();
  await page.evaluate(({ name, data, type }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type }));
    for (const event of ['dragover', 'drop']) document.body.dispatchEvent(new DragEvent(event, { dataTransfer: transfer, bubbles: true, cancelable: true }));
  }, { name: exported.name, data: exported.buffer.toString('base64'), type: XLSX });
  await loaded(page);
  assert.deepEqual(await listed(page), handed);
  await page.close();
});

test('a CSV file and an Excel file come in together; Download > Excel loads again as the same list', async () => {
  const page = await freshIso();
  await loadCsv(page, GROUND);
  const first = await takeExcel(page);
  assert.equal(first.name, 'isometric.xlsx');
  await page.close();

  const mixed = await freshIso();
  await loadCsv(mixed, SPARE, { name: 'ground.xlsx', mimeType: XLSX, buffer: first.buffer });
  const names = (await stateOf(mixed)).pieces.map((p) => p.name).sort();
  assert.deepEqual(names, ['Branch', 'Pump line', 'Spare run']);
  const before = (await listed(mixed)).rows;
  const both = await takeExcel(mixed);
  await mixed.close();

  const again = await freshIso();
  await loadCsv(again, { name: 'both.xlsx', mimeType: XLSX, buffer: both.buffer });
  assert.deepEqual((await listed(again)).rows, before);
  await again.close();
});

test('an old .xls file is refused and nothing is loaded; Load says where a workbook goes', async () => {
  const page = await freshIso();
  const old = { name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) };
  await page.setInputFiles('#csv-input', [SPARE, old]);
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  assert.match(await dialog.textContent(), /Nothing was loaded.*old\.xls: This is an old \.xls file or a protected workbook\./s);
  await button(page, 'Close').click();
  assert.equal((await stateOf(page)).pieces.length, 0);
  await page.setInputFiles('#sheet-input', exported);
  await dialog.waitFor();
  assert.match(await dialog.textContent(), /This is an Excel workbook, not a sheet file\. Use Load list for a pipe list\./);
  await page.close();
});

test('a workbook with two lists says at once that only one was read', async () => {
  const page = await freshIso();
  const row = { no: 1, floor: '', route: 'Line', direction: 'E', length: 2, dn: 50, end: '', branch: '', from: 'Start' };
  const sheets = ['Level 1', 'Level 2'].map((name) => ({ ...pipeListSheet([row]), name, header: false }));
  await loadCsv(page, { name: 'levels.xlsx', mimeType: XLSX, buffer: Buffer.from(await writeXlsx(sheets)) });
  await page.locator('#toasts .toast', { hasText: 'Only sheet \u201cLevel 1\u201d was read. \u201cLevel 2\u201d also looks like a pipe list.' }).waitFor();
  await page.close();
});

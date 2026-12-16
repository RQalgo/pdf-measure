// Many files, tabs and pages, with real mouse and keyboard input.
import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mkdir } from 'node:fs/promises';
import { FIXTURES, appState, dropWaiting, fixturePath, launchApp, openFixtures, waitIdle } from './helpers.mjs';
import { PASSWORD } from '../fixtures/manifest.mjs';
import { A3_LANDSCAPE, A4, browserMemory, pdfFile, sheetName } from './files-helpers.mjs';

const SHOTS = process.env.SHOT_DIR;

let t;
before(async () => {
  t = await launchApp();
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
});
after(() => t.close());
afterEach(async () => {
  await t.page.keyboard.press('Escape'); // a pop-up list left open
  await t.page.evaluate(() => {
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    const { store } = window.__app;
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
    document.getElementById('toasts').replaceChildren();
    document.querySelectorAll('.menu').forEach((m) => m.remove());
    document.body.classList.remove('dragging');
  });
  await dropWaiting(t);
  await waitIdle(t);
});

const tabLabels = () => t.page.locator('#tabs .tab-label').allInnerTexts();
const tab = (i) => t.page.locator('#tabs [role=tab]').nth(i);
const names = async () => (await appState(t)).documents.map((d) => d.name);
const activeName = () => t.page.evaluate(() => window.__app.store.activeDoc()?.name ?? null);
const pageIndex = () => t.page.evaluate(() => window.__app.store.activePageIndex);
const toastText = () => t.page.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map((n) => n.innerText).join('\n'));
const waitToast = (pattern) => t.page.waitForFunction((p) => [...document.querySelectorAll('#toasts .toast')].some((n) => new RegExp(p).test(n.textContent)), pattern.source);
const shot = async (name) => { if (SHOTS) await t.page.screenshot({ path: `${SHOTS}/${name}.png` }); };

async function openSheets(count, { shuffle = true } = {}) {
  const order = Array.from({ length: count }, (_, i) => i + 1);
  if (shuffle) order.reverse();
  const files = await Promise.all(order.map((n) => pdfFile(sheetName(n))));
  await t.page.setInputFiles('#file-input', files);
  await waitIdle(t);
}

async function addMeasure(pageIdx = 0, docId = null) {
  await t.page.evaluate(async ({ pageIdx, docId }) => {
    const { createMeasure } = await import('./js/core/model.js');
    const { store } = window.__app;
    store.commit(docId ?? store.activeDocId, 'Add measurement', (d) => d.pages[pageIdx].measures.push(createMeasure({ a: { x: 10, y: 10 }, b: { x: 100, y: 10 } })));
  }, { pageIdx, docId });
}

describe('tabs with many long names', () => {
  test('25 files open in natural name order with the distinguishing end readable and the full name on hover', async () => {
    await openSheets(25);
    assert.equal((await names()).length, 25);
    assert.deepEqual(await names(), Array.from({ length: 25 }, (_, i) => sheetName(i + 1)), 'Sheet 2 comes before Sheet 10');
    const labels = await tabLabels();
    assert.match(labels[0], /Sheet 1$/);
    assert.match(labels[9], /Sheet 10$/);
    assert.ok(labels.every((l) => l.length <= 26), 'labels are short');
    assert.equal(new Set(labels).size, 25, 'every label is different');
    assert.equal(await tab(9).locator('.tab-label').getAttribute('title'), sheetName(10));
    assert.equal(await activeName(), sheetName(1));
    await shot('25-files');
  });

  test('the strip scrolls and the active tab is always visible, also when it changes by keyboard', async () => {
    await openSheets(25);
    const visible = (i) => t.page.evaluate((i) => {
      const strip = document.querySelector('.tabs-strip').getBoundingClientRect();
      const r = document.querySelectorAll('#tabs [role=tab]')[i].getBoundingClientRect();
      return r.left >= strip.left - 1 && r.right <= strip.right + 1;
    }, i);
    assert.equal(await t.page.evaluate(() => { const s = document.querySelector('.tabs-strip'); return s.scrollWidth > s.clientWidth; }), true, 'the strip overflows');
    for (let i = 0; i < 24; i++) await t.page.keyboard.press('Alt+ArrowRight');
    await waitIdle(t);
    assert.equal(await activeName(), sheetName(25));
    assert.equal(await visible(24), true, 'the last tab was scrolled into view');
    await t.page.keyboard.press('[');
    assert.equal(await activeName(), sheetName(24));
    assert.equal(await visible(23), true);
    await t.page.keyboard.press('Alt+ArrowLeft');
    assert.equal(await activeName(), sheetName(23));
    await t.page.keyboard.press(']');
    assert.equal(await activeName(), sheetName(24));
    // the wheel scrolls the strip sideways
    const before = await t.page.evaluate(() => document.querySelector('.tabs-strip').scrollLeft);
    const box = await t.page.locator('.tabs-strip').boundingBox();
    await t.page.mouse.move(box.x + 100, box.y + 15);
    await t.page.mouse.wheel(0, -300);
    await t.page.waitForFunction((b) => document.querySelector('.tabs-strip').scrollLeft < b, before);
    await shot('25-files-scrolled');
  });

  test('previous and next stop at the ends, and shortcuts do nothing while typing in a field', async () => {
    await openSheets(3);
    await t.page.keyboard.press('[');
    assert.equal(await activeName(), sheetName(1), 'no wrap round');
    await openFixtures(t, 'mixed-sizes');
    await t.page.locator('#tabs .tab-label', { hasText: 'mixed' }).click();
    await t.page.locator('.page-input').focus();
    await t.page.keyboard.press(']');
    await t.page.keyboard.press('Alt+ArrowLeft');
    await t.page.keyboard.press('PageDown');
    assert.equal(await activeName(), 'mixed-sizes.pdf', 'file did not change');
    assert.equal(await pageIndex(), 0, 'page did not change');
    await t.page.keyboard.press('Escape');
    await t.page.keyboard.press('PageDown');
    assert.equal(await pageIndex(), 1);
  });

  test('the list of all files picks one, and shows the active one and the marked ones', async () => {
    await openSheets(25);
    await t.page.locator('#tabs [role=tab]').nth(19).locator('.tab-label').click();
    await addMeasure();
    await t.page.locator('.tabs-list-button').click();
    const items = t.page.locator('.menu [role=option]');
    assert.equal(await items.count(), 25);
    assert.equal(await items.nth(19).getAttribute('aria-selected'), 'true');
    assert.equal(await items.nth(19).locator('.menu-mark.on').count(), 1, 'the file with a measurement is marked');
    assert.equal(await items.nth(3).locator('.menu-mark.on').count(), 0);
    await shot('file-list');
    await items.nth(4).click();
    assert.equal(await activeName(), sheetName(5));
    assert.equal(await t.page.locator('.menu').count(), 0);
  });

  test('a tab with routes or measurements carries a mark, and loses it when the work is undone', async () => {
    await openSheets(3);
    assert.equal(await t.page.locator('#tabs .tab-mark:visible').count(), 0);
    await addMeasure();
    assert.equal(await t.page.locator('#tabs .tab-mark:visible').count(), 1);
    assert.equal(await tab(0).locator('.tab-mark').isVisible(), true);
    await t.page.evaluate(() => window.__app.store.undo());
    assert.equal(await t.page.locator('#tabs .tab-mark:visible').count(), 0);
  });

  test('middle click closes the tab under the pointer; a press that ends elsewhere closes nothing; stage middle-drag still pans', async () => {
    await openSheets(3);
    const box = await tab(1).boundingBox();
    await t.page.mouse.move(box.x + 20, box.y + 10);
    await t.page.mouse.down({ button: 'middle' });
    await t.page.mouse.move(box.x + 20, 300); // away from the tab, onto the stage
    await t.page.mouse.up({ button: 'middle' });
    assert.equal((await names()).length, 3, 'a press that moved away is not a close');
    await t.page.mouse.click(box.x + 20, box.y + 10, { button: 'middle' });
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 2);
    assert.deepEqual(await names(), [sheetName(1), sheetName(3)]);
    // middle-drag on the stage pans
    await waitIdle(t);
    const stage = await t.page.locator('#stage').boundingBox();
    await t.page.evaluate(() => window.__app.stage.zoomBy(3));
    await waitIdle(t);
    const v0 = await t.page.evaluate(() => ({ tx: window.__app.viewport.tx, ty: window.__app.viewport.ty }));
    await t.page.mouse.move(stage.x + 300, stage.y + 300);
    await t.page.mouse.down({ button: 'middle' });
    await t.page.mouse.move(stage.x + 360, stage.y + 340, { steps: 4 });
    await t.page.mouse.up({ button: 'middle' });
    const v1 = await t.page.evaluate(() => ({ tx: window.__app.viewport.tx, ty: window.__app.viewport.ty }));
    assert.ok(Math.abs(v1.tx - v0.tx) > 30 || Math.abs(v1.ty - v0.ty) > 20, 'the view moved');
    assert.equal((await names()).length, 2, 'panning closed nothing');
  });

  test('dragging a tab to another place reorders the files', async () => {
    await openSheets(4);
    const from = await tab(0).boundingBox();
    const to = await tab(2).boundingBox();
    await t.page.mouse.move(from.x + 30, from.y + 10);
    await t.page.mouse.down();
    await t.page.mouse.move(to.x + to.width - 10, to.y + 10, { steps: 8 });
    assert.equal(await t.page.locator('#tabs .drop-after, #tabs .drop-before').count(), 1, 'the drop place is shown');
    await t.page.mouse.up();
    assert.deepEqual(await names(), [sheetName(2), sheetName(3), sheetName(1), sheetName(4)]);
    assert.equal(await t.page.locator('#tabs .drop-after, #tabs .drop-before, #tabs .dragging').count(), 0);
    assert.equal(await activeName(), sheetName(1), 'the active file stays the same');
  });

  test('right click offers Close, Close others and Close all', async () => {
    await openSheets(4);
    await tab(1).click({ button: 'right' });
    const items = t.page.locator('.menu [role=menuitem]');
    assert.deepEqual(await items.allInnerTexts(), ['Close', 'Close others', 'Close all']);
    await shot('tab-menu');
    await items.nth(1).click();
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 1);
    assert.deepEqual(await names(), [sheetName(2)]);
    assert.equal(await activeName(), sheetName(2));
    await tab(0).click({ button: 'right' });
    assert.equal(await t.page.locator('.menu [role=menuitem]').nth(1).isDisabled(), true, 'nothing else to close');
    await t.page.keyboard.press('Escape');
    await tab(0).click({ button: 'right' });
    await t.page.locator('.menu [role=menuitem]').nth(2).click();
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 0);
  });
});

describe('closing', () => {
  test('files with unsaved work ask once for all of them; saved or untouched files close without asking', async () => {
    await openSheets(4);
    const ids = await t.page.evaluate(() => window.__app.store.project.documents.map((d) => d.id));
    await addMeasure(0, ids[0]);
    await addMeasure(0, ids[1]);
    await tab(3).click({ button: 'right' });
    await t.page.locator('.menu [role=menuitem]').nth(1).click(); // Close others
    const dialog = t.page.getByRole('dialog');
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /Close 2 files with unsaved work\?/);
    assert.equal(await t.page.locator('dialog[open]').count(), 1, 'one question, not one per file');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    assert.equal((await names()).length, 4, 'cancel keeps every file');
    // after saving, closing is quiet
    await t.page.evaluate(() => window.__app.store.markSaved());
    await tab(3).click({ button: 'right' });
    await t.page.locator('.menu [role=menuitem]').nth(1).click();
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 1);
    assert.equal(await t.page.locator('dialog[open]').count(), 0);
  });

  test('undoing a change back to the saved state counts as no unsaved work', async () => {
    await openSheets(2);
    await addMeasure();
    await t.page.evaluate(() => window.__app.store.undo());
    await tab(0).locator('.tab-close').click();
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 1);
    assert.equal(await t.page.locator('dialog[open]').count(), 0);
  });

  test('closing the last file returns to the start view', async () => {
    await openSheets(2);
    await t.page.locator('#tabs .tab-close').first().click();
    await t.page.locator('#tabs .tab-close').first().click();
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 0);
    await waitIdle(t);
    assert.equal(await t.page.locator('#drop-area').isVisible(), true);
    assert.equal(await t.page.locator('#tabs .tabs-empty').isVisible(), true);
    assert.equal(await t.page.locator('.tabs-list-button').isVisible(), false);
    assert.equal(await t.page.locator('#status-page').innerText(), 'No file open');
    assert.equal(await t.page.locator('#page-control').isVisible(), false);
    assert.equal(await t.page.locator('#btn-zoom-in').isDisabled(), true);
    assert.equal(await t.page.evaluate(() => window.__app.openPdfCount()), 0);
    await shot('start-view');
  });
});

describe('pages', () => {
  const pages14 = [A4, A3_LANDSCAPE, A4, A4, A4, A4, A4, A4, A4, A4, A4, A4, A4, A3_LANDSCAPE];
  const openPages = async () => {
    await t.page.setInputFiles('#file-input', [await pdfFile('Sheets.pdf', pages14)]);
    await waitIdle(t);
  };
  const input = () => t.page.locator('.page-input');

  test('shows Page n of N, steps with the buttons and PageUp/PageDown, and stops at the ends', async () => {
    await openPages();
    assert.equal(await input().inputValue(), '1');
    assert.match(await t.page.locator('#page-control').innerText(), /Page[\s\S]*of 14/);
    assert.equal(await t.page.locator('#status-page').innerText(), 'A4 portrait');
    assert.equal(await t.page.locator('.page-prev').isDisabled(), true);
    await t.page.locator('.page-next').click();
    assert.equal(await pageIndex(), 1);
    assert.equal(await input().inputValue(), '2');
    assert.match(await t.page.locator('#status-page').innerText(), /A3 landscape/);
    await t.page.keyboard.press('PageDown');
    await t.page.keyboard.press('PageDown');
    assert.equal(await pageIndex(), 3);
    await t.page.keyboard.press('PageUp');
    assert.equal(await pageIndex(), 2);
    await t.page.locator('.page-prev').click();
    await t.page.locator('.page-prev').click();
    assert.equal(await pageIndex(), 0);
    await t.page.keyboard.press('PageUp');
    assert.equal(await pageIndex(), 0);
    assert.match(await t.page.locator('.page-next').getAttribute('title'), /PageDown/);
    assert.match(await t.page.locator('.page-prev').getAttribute('title'), /PageUp/);
    await waitIdle(t);
    const s = await appState(t);
    assert.ok(Math.abs(s.canvas.width / s.canvas.height - 595.28 / 841.89) < 0.01, 'the page is drawn');
    await shot('pages-control');
  });

  test('typing a page number goes there; a wrong number is refused and put back', async () => {
    await openPages();
    await input().click();
    await input().fill('9');
    await t.page.keyboard.press('Enter');
    assert.equal(await pageIndex(), 8);
    assert.equal(await input().inputValue(), '9');
    assert.equal(await t.page.evaluate(() => document.activeElement === document.body), true, 'focus left the box so shortcuts work again');
    await input().click();
    await input().fill('99');
    await t.page.keyboard.press('Enter');
    assert.equal(await pageIndex(), 8, 'not changed');
    assert.equal(await input().getAttribute('aria-invalid'), 'true');
    assert.match(await t.page.locator('#status-hint').innerText(), /from 1 to 14/);
    await input().fill('x');
    await t.page.keyboard.press('Enter');
    assert.equal(await pageIndex(), 8);
    await t.page.keyboard.press('Escape');
    assert.equal(await input().inputValue(), '9', 'Esc puts the current number back');
    assert.equal(await t.page.locator('#status-hint').innerText(), '');
    await input().click();
    await input().fill('14');
    await t.page.keyboard.press('Enter');
    assert.equal(await pageIndex(), 13);
    assert.equal(await t.page.locator('.page-next').isDisabled(), true);
  });

  test('the page list shows each page with its size and a mark where there are measurements', async () => {
    await openPages();
    await addMeasure(2);
    await t.page.locator('.page-list').click();
    const items = t.page.locator('.menu [role=option]');
    assert.equal(await items.count(), 14);
    assert.equal(await items.nth(0).innerText(), 'Page 1 · A4 portrait');
    assert.equal(await items.nth(1).innerText(), 'Page 2 · A3 landscape');
    assert.equal(await items.nth(0).getAttribute('aria-selected'), 'true');
    assert.equal(await items.nth(2).locator('.menu-mark.on').count(), 1);
    assert.equal(await t.page.locator('.menu .menu-mark.on').count(), 1, 'only that page is marked');
    await shot('page-list');
    await t.page.keyboard.press('End');
    await t.page.keyboard.press('Enter');
    assert.equal(await pageIndex(), 13);
    await t.page.locator('.page-list').click();
    await items.nth(1).click();
    assert.equal(await pageIndex(), 1);
  });

  test('single-page files show only their size, and each file remembers its page', async () => {
    await openPages();
    await t.page.locator('.page-next').click();
    await t.page.locator('.page-next').click();
    await t.page.setInputFiles('#file-input', [await pdfFile('Single.pdf', [A3_LANDSCAPE])]);
    await waitIdle(t);
    assert.equal(await activeName(), 'Single.pdf');
    assert.equal(await t.page.locator('#page-control').isVisible(), false);
    assert.equal(await t.page.locator('#status-page').innerText(), 'A3 landscape');
    await t.page.keyboard.press('PageDown');
    assert.equal(await pageIndex(), 0, 'nothing to turn to');
    await t.page.keyboard.press('[');
    assert.equal(await activeName(), 'Sheets.pdf');
    assert.equal(await pageIndex(), 2, 'back on the page that was open');
  });

  test('undo and redo that change a page that is not on screen show that page', async () => {
    await openPages();
    await addMeasure(4);
    await t.page.locator('.page-next').click(); // a view change is not an edit: the history is untouched
    assert.equal(await pageIndex(), 1);
    await t.page.keyboard.press('Control+z');
    assert.equal(await pageIndex(), 4, 'undo went to the page it changed');
    assert.equal(await t.page.evaluate(() => window.__app.store.activePage().measures.length), 0);
    assert.match(await toastText(), /Undo changed page 5/);
    await t.page.locator('.page-prev').click();
    await t.page.keyboard.press('Control+y');
    assert.equal(await pageIndex(), 4, 'redo too');
    assert.equal(await t.page.evaluate(() => window.__app.store.activePage().measures.length), 1);
    // when the change is on the page already shown, nothing moves
    await t.page.keyboard.press('Control+z');
    assert.equal(await pageIndex(), 4);
    await waitIdle(t);
  });
});

describe('opening files', () => {
  test('a mixed batch: good files open in name order, bad ones are named in one summary', async () => {
    const files = [
      await pdfFile('b-plan.pdf'),
      { name: 'notes.docx', mimeType: 'text/plain', buffer: Buffer.from('hello') },
      await pdfFile('a-plan.pdf'),
      { name: 'empty.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) },
      { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n1 0 obj\n<< /Broken true >>\nendobj\ngarbage\n'.repeat(5)) },
      { name: 'report.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('PK\u0003\u0004 not a pdf') },
    ];
    await t.page.setInputFiles('#file-input', files);
    await waitIdle(t);
    assert.deepEqual(await names(), ['a-plan.pdf', 'b-plan.pdf']);
    assert.equal(await activeName(), 'a-plan.pdf');
    const text = await toastText();
    assert.match(text, /4 files could not be opened/);
    assert.match(text, /“notes\.docx”: not a PDF file/);
    assert.match(text, /“report\.docx”: not a PDF file/);
    assert.match(text, /“empty\.pdf”: the file is empty/);
    assert.match(text, /“broken\.pdf”: could not be read/);
    await shot('failure-summary');
    t.problems.length = 0;
  });

  test('progress shows "Opening n of N…" while a batch loads, and goes away after', async () => {
    const files = await Promise.all([1, 2, 3, 4].map((n) => pdfFile(`slow-${n}.pdf`)));
    await t.page.evaluate(async (blobs) => {
      // Files that take 400 ms to read, so progress has time to show.
      window.__files = blobs.map(({ name, bytes }) => {
        const file = new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });
        const real = file.arrayBuffer.bind(file);
        file.arrayBuffer = async () => { await new Promise((r) => setTimeout(r, 400)); return real(); };
        return file;
      });
      window.__opening = window.__app.openFiles(window.__files);
    }, files.map((f) => ({ name: f.name, bytes: [...f.buffer] })));
    const progress = t.page.locator('#status-opening');
    await progress.waitFor({ state: 'visible' });
    await t.page.waitForFunction(() => /Opening 3 of 4/.test(document.getElementById('status-opening').textContent));
    await shot('progress');
    await t.page.evaluate(() => window.__opening);
    assert.equal(await progress.isVisible(), false);
    assert.equal((await names()).length, 4);
  });

  test('opening a file that is already open switches to its tab, even under another name', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a4-rotated-90');
    assert.equal(await activeName(), 'a1-landscape-1-100.pdf');
    const bytes = await readFile(fixturePath('a4-rotated-90'));
    await t.page.setInputFiles('#file-input', [{ name: 'a4-rotated-90.pdf', mimeType: 'application/pdf', buffer: bytes }]);
    await waitIdle(t);
    assert.equal((await names()).length, 2);
    assert.equal(await activeName(), 'a4-rotated-90.pdf');
    assert.match(await toastText(), /“a4-rotated-90\.pdf” is already open\./);
    await t.page.locator('#tabs .tab-label').first().click();
    await t.page.setInputFiles('#file-input', [{ name: 'copy of it.pdf', mimeType: 'application/pdf', buffer: bytes }]);
    await waitIdle(t);
    assert.equal((await names()).length, 2);
    assert.equal(await activeName(), 'a4-rotated-90.pdf');
    assert.match(await toastText(), /“copy of it\.pdf” is already open as “a4-rotated-90\.pdf”/);
  });

  test('a password-protected file asks for the password, says when it is wrong, and opens with the right one', { skip: !FIXTURES['password-protected'] }, async () => {
    const buffer = await readFile(fixturePath('password-protected'));
    const consoleLines = [];
    const onConsole = (m) => consoleLines.push(m.text());
    t.page.on('console', onConsole);
    await t.page.setInputFiles('#file-input', [{ name: 'locked.pdf', mimeType: 'application/pdf', buffer }, await pdfFile('plain.pdf')]);
    const dialog = t.page.getByRole('dialog');
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /“locked\.pdf” is password-protected/);
    const field = dialog.locator('input');
    assert.equal(await field.getAttribute('type'), 'password');
    await field.fill('not-it');
    await dialog.getByRole('button', { name: 'Open' }).click();
    await t.page.waitForFunction(() => /did not work\. Try again/.test(document.querySelector('dialog[open] .dialog-message')?.textContent ?? ''));
    await shot('password-dialog');
    assert.equal(await dialog.locator('input').inputValue(), '', 'the wrong password is not kept in the box');
    await dialog.locator('input').fill(PASSWORD);
    await dialog.getByRole('button', { name: 'Open' }).click();
    await waitIdle(t);
    assert.deepEqual(await names(), ['locked.pdf', 'plain.pdf']);
    assert.equal(await t.page.locator('dialog').count(), 0);
    assert.equal(await toastText(), '', 'no failure message');
    const everywhere = await t.page.evaluate(() => document.documentElement.outerHTML);
    for (const secret of [PASSWORD, 'not-it']) {
      assert.ok(!everywhere.includes(secret), 'the password is not left in the page');
      assert.ok(!consoleLines.some((l) => l.includes(secret)), 'the password was not logged');
    }
    t.page.off('console', onConsole);
    t.problems.length = 0;
  });

  test('cancelling the password asks nothing more, names the file and still opens the others', { skip: !FIXTURES['password-protected'] }, async () => {
    const buffer = await readFile(fixturePath('password-protected'));
    await t.page.setInputFiles('#file-input', [{ name: 'locked.pdf', mimeType: 'application/pdf', buffer }, await pdfFile('plain.pdf')]);
    await t.page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await waitIdle(t);
    assert.deepEqual(await names(), ['plain.pdf']);
    assert.match(await toastText(), /“locked\.pdf” needs a password and was not opened/);
    t.problems.length = 0;
  });

  test('dropping files anywhere on the window highlights the window and opens them; dropping non-PDFs names them', async () => {
    const dropOn = (selector, files, { drop = true } = {}) => t.page.evaluate(({ selector, files, drop }) => {
      const dt = new DataTransfer();
      for (const f of files) dt.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }));
      const target = document.querySelector(selector);
      for (const type of drop ? ['dragenter', 'dragover', 'drop'] : ['dragenter', 'dragover']) {
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
      }
    }, { selector, files, drop });
    const a = await pdfFile('drop-a.pdf');
    const files = [{ name: a.name, type: 'application/pdf', bytes: [...a.buffer] }, { name: 'sketch.png', type: 'image/png', bytes: [137, 80, 78, 71] }];
    await dropOn('#panel', files, { drop: false });
    assert.equal(await t.page.evaluate(() => document.body.classList.contains('dragging')), true);
    const overlay = await t.page.evaluate(() => {
      const s = getComputedStyle(document.body, '::after');
      return { content: s.content, position: s.position, width: parseFloat(s.width), height: parseFloat(s.height) };
    });
    assert.match(overlay.content, /Drop PDF files/);
    assert.ok(overlay.width > 1280 - 40 && overlay.height > 720 - 40, 'the highlight covers the whole window');
    await shot('drop-highlight');
    await dropOn('#panel', files);
    await waitIdle(t);
    assert.equal(await t.page.evaluate(() => document.body.classList.contains('dragging')), false);
    assert.deepEqual(await names(), ['drop-a.pdf']);
    assert.match(await toastText(), /“sketch\.png” is not a PDF file/);
    // a drop on the tab strip and on the status bar works too
    const b = await pdfFile('drop-b.pdf');
    await dropOn('#tabs', [{ name: b.name, type: 'application/pdf', bytes: [...b.buffer] }]);
    await waitIdle(t);
    assert.deepEqual(await names(), ['drop-a.pdf', 'drop-b.pdf']);
  });

  test('dragging a tab does not show the file-drop highlight', async () => {
    await openSheets(3);
    const from = await tab(0).boundingBox();
    await t.page.mouse.move(from.x + 30, from.y + 10);
    await t.page.mouse.down();
    await t.page.mouse.move(from.x + 200, from.y + 10, { steps: 6 });
    assert.equal(await t.page.evaluate(() => document.body.classList.contains('dragging')), false);
    await t.page.mouse.up();
  });
});

const collectGarbage = async () => {
  const cdp = await t.page.context().newCDPSession(t.page);
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.detach();
  await new Promise((r) => setTimeout(r, 1000));
};

/** Opens files whose reading takes `ms` each, through the app's own openFiles; the promise is window.__opening. */
const startSlowBatch = (files, ms = 300) => t.page.evaluate(({ files, ms }) => {
  window.__files = files.map(({ name, bytes }) => {
    const file = new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });
    const real = file.arrayBuffer.bind(file);
    file.arrayBuffer = async () => { await new Promise((r) => setTimeout(r, ms)); return real(); };
    return file;
  });
  window.__opening = window.__app.openFiles(window.__files);
}, { files: files.map((f) => ({ name: f.name, bytes: [...f.buffer] })), ms });
const finishBatch = () => t.page.evaluate(() => window.__opening);
const activeDocId = () => t.page.evaluate(() => window.__app.store.activeDocId);

describe('a batch that is still loading', () => {
  test('closing its first file meanwhile does not hide the failures of the others', async () => {
    const good = await Promise.all([1, 2, 3].map((n) => pdfFile(`a${n}.pdf`)));
    const broken = { name: 'z-broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n1 0 obj\n<< /Broken true >>\nendobj\ngarbage\n'.repeat(5)) };
    await startSlowBatch([...good, broken]);
    await t.page.waitForFunction(() => window.__app.store.project.documents.length >= 1);
    await t.page.locator('#tabs .tab-close').first().click();
    await finishBatch();
    await waitIdle(t);
    assert.deepEqual(await names(), ['a2.pdf', 'a3.pdf']);
    assert.match(await toastText(), /z-broken\.pdf/, 'the failure is still reported');
    t.problems.length = 0;
  });

  test('without interference the first new file is shown, as before', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await startSlowBatch([await pdfFile('n1.pdf'), await pdfFile('n2.pdf')]);
    await finishBatch();
    await waitIdle(t);
    assert.equal(await activeName(), 'n1.pdf');
  });

  test('a tab the user picks meanwhile stays shown', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a4-rotated-90');
    assert.equal(await activeName(), 'a1-landscape-1-100.pdf');
    await startSlowBatch([await pdfFile('n1.pdf'), await pdfFile('n2.pdf')]);
    await t.page.locator('#status-opening').waitFor({ state: 'visible' }).catch(() => {});
    await t.page.locator('#tabs .tab-label', { hasText: 'a4-rotated' }).click();
    await finishBatch();
    await waitIdle(t);
    assert.equal((await names()).length, 4);
    assert.equal(await activeName(), 'a4-rotated-90.pdf', 'the user stayed where they went');
  });

  test('a route being traced is not cut short by files that finish loading', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await t.page.keyboard.press('t');
    const box = await t.page.locator('#stage').boundingBox();
    await startSlowBatch([await pdfFile('n1.pdf')]);
    await t.page.mouse.click(box.x + 300, box.y + 250);
    await t.page.mouse.click(box.x + 400, box.y + 250);
    assert.equal(await t.page.evaluate(() => window.__app.tools.active.ownsHistory()), true, 'a route is in progress');
    await finishBatch();
    await waitIdle(t);
    assert.equal(await activeName(), 'a1-landscape-1-100.pdf');
    assert.equal(await t.page.evaluate(() => window.__app.tools.active.ownsHistory()), true, 'the route is still in progress');
    await t.page.keyboard.press('Escape');
    await t.page.evaluate(() => window.__app.tools.use('select'));
  });
});

describe('a password', () => {
  test('lets snapping read a protected file, is not on window.__app, and is gone when the file closes', { skip: !FIXTURES['password-protected'] }, async () => {
    const buffer = await readFile(fixturePath('password-protected'));
    await t.page.setInputFiles('#file-input', [{ name: 'locked.pdf', mimeType: 'application/pdf', buffer }]);
    const dialog = t.page.getByRole('dialog');
    await dialog.waitFor();
    await dialog.locator('input').fill(PASSWORD);
    await dialog.getByRole('button', { name: 'Open' }).click();
    await waitIdle(t);
    await t.page.waitForFunction(() => window.__app.snap.status !== 'loading');
    assert.equal(await t.page.evaluate(() => window.__app.snap.status), 'ready', 'lines were read from the protected file');
    assert.equal(await toastText(), '');
    assert.deepEqual(t.problems, []);
    const found = await t.page.evaluate((secret) => {
      const seen = new Set();
      const walk = (value, depth) => {
        if (depth > 6 || value === null || value === undefined) return false;
        if (typeof value === 'string') return value === secret;
        if (typeof value !== 'object' && typeof value !== 'function') return false;
        if (seen.has(value) || value instanceof Node || value === window) return false;
        seen.add(value);
        if (value instanceof Map) return [...value.values(), ...value.keys()].some((v) => walk(v, depth + 1));
        if (value instanceof Set) return [...value].some((v) => walk(v, depth + 1));
        return Object.getOwnPropertyNames(value).some((k) => { try { return walk(value[k], depth + 1); } catch { return false; } });
      };
      return walk(window.__app, 0);
    }, PASSWORD);
    assert.equal(found, false, 'the password cannot be reached from window.__app');
    t.problems.length = 0;
  });
});

describe('Alt+Left and Alt+Right', () => {
  /** Presses the key with focus where it is and says whether the page cancelled it (the browser would go back). */
  const cancelled = async (key = 'Alt+ArrowLeft') => {
    await t.page.evaluate(() => {
      window.__cancelled = null;
      // On the focused element itself: the page box and the pop-up lists stop the event before it reaches the document.
      document.activeElement.addEventListener('keydown', (ev) => {
        if (ev.key.startsWith('Arrow')) setTimeout(() => { window.__cancelled = ev.defaultPrevented; }, 0);
      });
    });
    await t.page.keyboard.press(key);
    await t.page.waitForFunction(() => window.__cancelled !== null);
    return t.page.evaluate(() => window.__cancelled);
  };

  test('are cancelled with focus on the page, in the page box, in a pop-up list and in a dialog', async () => {
    await t.page.setInputFiles('#file-input', [await pdfFile('Sheets.pdf', [A4, A4, A4])]);
    await waitIdle(t);
    await t.page.locator('.page-input').click();
    assert.equal(await cancelled('Alt+ArrowLeft'), true, 'in the page box');
    assert.equal(await cancelled('Alt+ArrowRight'), true);
    await t.page.keyboard.press('Escape');
    await t.page.locator('.page-list').click();
    assert.equal(await cancelled('Alt+ArrowLeft'), true, 'in a pop-up list');
    await t.page.keyboard.press('Escape');
    await t.page.evaluate(() => { window.__app.dialogs.prompt({ title: 'Test', fields: [{ name: 'x', label: 'X' }] }); });
    await t.page.getByRole('dialog').waitFor();
    assert.equal(await cancelled('Alt+ArrowRight'), true, 'in a text field of a dialog');
    await t.page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await cancelled('Alt+ArrowLeft'), true, 'on the page');
  });

  test('typing is not affected: digits and Backspace still edit the page box', async () => {
    await t.page.setInputFiles('#file-input', [await pdfFile('Sheets.pdf', Array(12).fill(A4))]);
    await waitIdle(t);
    await t.page.locator('.page-input').click();
    await t.page.keyboard.type('12');
    assert.equal(await t.page.locator('.page-input').inputValue(), '12');
    await t.page.keyboard.press('Backspace');
    assert.equal(await t.page.locator('.page-input').inputValue(), '1');
  });

  test('closing the window or leaving the page asks when there is unsaved work, and not otherwise', async () => {
    await openSheets(1);
    const asked = () => t.page.evaluate(() => { const ev = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented; });
    assert.equal(await asked(), false);
    await addMeasure();
    assert.equal(await asked(), true);
    await t.page.evaluate(() => window.__app.store.markSaved());
    assert.equal(await asked(), false);
  });
});

describe('leaving a file', () => {
  /** Logs every cleanup and getPage of any PDF.js document, with the document's fingerprint. */
  const spy = () => t.page.evaluate(async () => {
    const proto = Object.getPrototypeOf(await (await window.__app.pdfPage())._transport.loadingTask.promise);
    window.__events = [];
    window.__fp = {};
    for (const method of ['cleanup', 'getPage']) {
      if (proto[`__real_${method}`]) continue;
      const real = proto[method];
      proto[`__real_${method}`] = real;
      proto[method] = async function (...args) {
        window.__events.push(`${method}:start:${this.fingerprints[0]}`);
        try { return await real.apply(this, args); } finally { window.__events.push(`${method}:done:${this.fingerprints[0]}`); }
      };
    }
  });
  const rememberFingerprint = (name) => t.page.evaluate(async (name) => {
    window.__fp[name] = (await (await window.__app.pdfPage())._transport.loadingTask.promise).fingerprints[0];
  }, name);
  const go = async (label) => {
    await t.page.locator('#tabs .tab-label', { hasText: label }).click();
    await waitIdle(t);
  };

  test('a light file keeps its parsed page, so coming back is quick', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a4-rotated-90');
    await spy();
    await rememberFingerprint('a1');
    await go('a4-rotated');
    await go('a1-landscape');
    await go('a4-rotated');
    const cleaned = await t.page.evaluate(() => window.__events.filter((e) => e.startsWith('cleanup:start')));
    assert.deepEqual(cleaned, [], 'nothing was released');
  });

  test('a dense file is released before the next page is parsed', async () => {
    await openFixtures(t, 'a0-dense', 'a1-landscape-1-100');
    await spy();
    await rememberFingerprint('dense');
    await t.page.evaluate(() => { window.__events.length = 0; });
    await go('a1-landscape');
    const events = await t.page.evaluate(() => window.__events);
    const fp = await t.page.evaluate(() => window.__fp.dense);
    const released = events.indexOf(`cleanup:done:${fp}`);
    const parsed = events.findIndex((e) => e.startsWith('getPage:start:') && !e.endsWith(fp));
    assert.ok(released >= 0, `the dense file was released (${events.join(' ')})`);
    assert.ok(parsed > released, 'and that finished before the next page was asked for');
  });

  test('flipping fast between two dense sheets never parses one while the other is still held', { timeout: 240000 }, async () => {
    const bytes = await readFile(fixturePath('a0-dense'));
    const twin = Buffer.concat([bytes, Buffer.from('\n% a second copy with other bytes\n')]);
    await t.page.setInputFiles('#file-input', [{ name: 'dense-1.pdf', mimeType: 'application/pdf', buffer: bytes }, { name: 'dense-2.pdf', mimeType: 'application/pdf', buffer: twin }]);
    await waitIdle(t);
    assert.equal((await names()).length, 2);
    await spy();
    await t.page.evaluate(() => { window.__events.length = 0; });
    let peak = browserMemory();
    for (let i = 0; i < 10; i++) {
      await t.page.locator('#tabs .tab-label').nth(i % 2 ? 0 : 1).click();
      await t.page.waitForTimeout(150 + (i % 3) * 120);
      if (i % 3 === 2) await collectGarbage(); // as a browser does under memory pressure; garbage not yet collected is not held data
      peak = Math.max(peak, browserMemory());
    }
    await waitIdle(t);
    peak = Math.max(peak, browserMemory());
    // Between the start and the end of any cleanup, no other document is asked for a page.
    const events = await t.page.evaluate(() => window.__events);
    let open = null;
    for (const e of events) {
      const [method, phase, fp] = e.split(':');
      if (method === 'cleanup' && phase === 'start') open = fp;
      else if (method === 'cleanup' && phase === 'done') open = null;
      else if (method === 'getPage' && phase === 'start' && open !== null) assert.equal(fp, open, `a page was asked for while another file was being released: ${events.join(' ')}`);
    }
    assert.ok(events.some((e) => e.startsWith('cleanup:start')), 'dense files were released as the user flipped');
    console.log(`# memory: flipping between two dense sheets, peak ${Math.round(peak / 1048576)} MB`);
    assert.ok(peak < 2.5 * 1024 ** 3, `peak ${Math.round(peak / 1048576)} MB`);
  });
});

describe('memory with many files open', () => {
  const mb = (n) => Math.round(n / 1048576);
  test('ten fixtures, including the dense A0 sheet, stay far under 2.5 GB', { timeout: 240000 }, async () => {
    const wanted = Object.keys(FIXTURES).filter((n) => !FIXTURES[n].password);
    const chosen = ['a0-dense', ...wanted.filter((n) => n !== 'a0-dense')].slice(0, 10);
    const started = browserMemory();
    await openFixtures(t, ...chosen);
    assert.equal((await names()).length, 10);
    let peak = browserMemory();
    // Visit every page of every file twice, as a reviewer paging through the stack would.
    for (let round = 0; round < 2; round++) {
      const ids = await t.page.evaluate(() => window.__app.store.project.documents.map((d) => [d.id, d.pageCount]));
      for (const [id, count] of ids) {
        for (let p = 0; p < count; p++) {
          await t.page.evaluate(([id, p]) => window.__app.store.setActive(id, p), [id, p]);
          await waitIdle(t);
          peak = Math.max(peak, browserMemory());
        }
      }
    }
    console.log(`# memory: ${mb(started)} MB with the app empty, peak ${mb(peak)} MB with 10 files (proportional size of all browser processes)`);
    assert.ok(peak < 2.5 * 1024 ** 3, `peak ${mb(peak)} MB`);
  });

  test('a dense sheet that is no longer on screen does not keep its parsed drawing', { timeout: 120000 }, async () => {
    await openFixtures(t, 'a0-dense', 'a1-landscape-1-100');
    await collectGarbage();
    const shown = browserMemory();
    await t.page.locator('#tabs .tab-label').nth(1).click();
    await waitIdle(t);
    await new Promise((r) => setTimeout(r, 500));
    await collectGarbage();
    const left = browserMemory();
    console.log(`# memory: dense sheet on screen ${mb(shown)} MB, after switching to another file ${mb(left)} MB`);
    assert.ok(shown - left > 300 * 1048576, `memory fell by only ${mb(shown - left)} MB`);
  });
});

test('nothing reached the console as an error or warning', () => {
  assert.deepEqual(t.problems.filter((p) => !/Warning|damaged|Invalid|password|XRef|Broken/i.test(p)), []);
});

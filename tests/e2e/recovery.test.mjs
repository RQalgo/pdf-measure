// The recovery copy, in a real browser: a page is closed without its leave dialog, as a crash does, and opened again.
// All names and figures here are invented.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { FIXTURES, launchApp, openFixtures } from './helpers.mjs';
import { FIRST, GROUND, button, loadCsv, openIso, stateOf } from './iso-helpers.mjs';
import { driver } from './route-helpers.mjs';

const A = 'a1-landscape-1-100';
const B = 'mixed-sizes';

/** The copies in the database, as a page of the app sees them. */
const copies = (page) => page.evaluate(async () => {
  const { databaseName } = await import('./js/ui/recovery-rules.js');
  const done = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const open = indexedDB.open(databaseName(location.href), 1);
  open.onupgradeneeded = () => open.result.createObjectStore('copies', { keyPath: 'id' });
  const db = await done(open);
  const all = await done(db.transaction('copies').objectStore('copies').getAll());
  db.close();
  return all;
});

/** Waits until the copies pass `check`; a copy is written 2 s after the last change. */
async function copiesWhen(page, check, what) {
  const until = Date.now() + 8000;
  for (;;) {
    const all = await copies(page);
    if (check(all)) return all;
    if (Date.now() > until) assert.fail(`${what}: ${JSON.stringify(all.map((c) => [c.kind, c.label, c.routes]))}`);
    await page.waitForTimeout(100);
  }
}

/** A new tab of the same browser. Its dialog about copies, if any, comes just after the page is ready. */
async function openTab(t, path) {
  const page = await t.page.context().newPage();
  page.on('pageerror', (err) => t.problems.push(`pageerror: ${err.message}`));
  await page.goto(`${t.server.url}${path}`);
  await page.waitForFunction((iso) => (iso ? window.__iso : window.__app), path !== '');
  return page;
}

const dialogOf = (page) => page.getByRole('dialog');
const found = async (page) => {
  await dialogOf(page).getByRole('heading', { name: 'Unsaved work found' }).waitFor();
  return dialogOf(page);
};
const noDialog = async (page) => {
  await page.waitForTimeout(500);
  assert.equal(await dialogOf(page).count(), 0);
};
const lines = (page) => page.locator('.recovery-list li');

describe('Isometric gen', () => {
  let t;
  let page;
  before(async () => {
    t = await openIso(undefined, { recovery: true });
    page = t.page;
  });
  after(async () => { await t?.close(); });

  /** Closes the tab as a crash would and opens the page again. */
  async function crash() {
    await page.close();
    page = await openTab(t, 'isometric.html');
    t.page = page;
  }
  const unsavedDot = () => button(page, 'Save').getAttribute('data-dirty');

  test('work is offered after a crash; Not now keeps it, Restore brings the whole sheet back', async () => {
    await noDialog(page);
    await loadCsv(page, GROUND, FIRST);
    await page.getByRole('textbox', { name: 'Title' }).fill('Sample pump set');
    await page.getByRole('textbox', { name: 'Title' }).press('Enter');
    await copiesWhen(page, (all) => all.length === 1 && all[0].label === 'Sample pump set', 'a copy is written');
    const before = await stateOf(page);
    await crash();
    let dialog = await found(page);
    assert.equal(await lines(page).count(), 1);
    assert.match(await lines(page).textContent(), /Sample pump set\d+ \w+ \d{4}, \d\d:\d\d, 3 routes/);
    await dialog.getByRole('button', { name: 'Not now' }).click();
    assert.equal((await stateOf(page)).pieces.length, 0);

    await crash();
    dialog = await found(page);
    await dialog.getByRole('button', { name: 'Restore' }).click();
    await page.waitForFunction(() => window.__iso.store.state.pieces.length === 3);
    assert.deepEqual(await stateOf(page), before);
    assert.equal(await unsavedDot(), 'true');
    assert.equal(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), true);
    // Its own copy takes the place of the old one at once.
    const [copy] = await copiesWhen(page, (all) => all.length === 1, 'one copy, its own');
    await page.waitForTimeout(300);
    assert.equal((await copies(page))[0].id, copy.id);
  });

  test('restore, then crash at once: the work is still offered', async () => {
    await crash();
    const dialog = await found(page);
    assert.equal(await lines(page).count(), 1);
    await dialog.getByRole('button', { name: 'Restore' }).click();
    await page.waitForFunction(() => window.__iso.store.state.pieces.length === 3);
    await crash();
    await found(page);
    assert.equal(await lines(page).count(), 1);
    await dialogOf(page).getByRole('button', { name: 'Restore' }).click();
    await page.waitForFunction(() => window.__iso.store.state.pieces.length === 3);
  });

  test('another open tab is not offered this one\u2019s copy; Save deletes it, and so does undo back', async () => {
    await copiesWhen(page, (all) => all.length === 1, 'the restored sheet');
    const other = await openTab(t, 'isometric.html');
    await noDialog(other);
    await loadCsv(other, FIRST);
    await copiesWhen(other, (all) => all.length === 2, 'each tab has a copy');
    const third = await openTab(t, 'isometric.html');
    await noDialog(third);
    await third.close();
    // Without the file picker, Save is a download.
    await other.evaluate(() => { delete window.showSaveFilePicker; });
    await Promise.all([other.waitForEvent('download'), button(other, 'Save').click()]);
    await copiesWhen(other, (all) => all.length === 1, 'saved work has no copy');
    await other.getByRole('textbox', { name: 'Title' }).fill('Another');
    await other.getByRole('textbox', { name: 'Title' }).press('Enter');
    await copiesWhen(other, (all) => all.length === 2, 'changed again');
    await other.keyboard.press('Control+z');
    await copiesWhen(other, (all) => all.length === 1, 'undone back to the saved state');
    await other.close();
  });

  test('Delete needs a second click', async () => {
    await crash();
    await found(page);
    await button(page, 'Delete').click();
    assert.equal((await copies(page)).length, 1);
    await button(page, 'Click again to delete').click();
    await dialogOf(page).waitFor({ state: 'detached' });
    assert.equal((await copies(page)).length, 0);
    await crash();
    await noDialog(page);
  });

  test('a copy that can\u2019t be read says why and stays', async () => {
    await page.evaluate(async () => {
      const { databaseName } = await import('./js/ui/recovery-rules.js');
      const open = indexedDB.open(databaseName(location.href), 1);
      open.onupgradeneeded = () => open.result.createObjectStore('copies', { keyPath: 'id' });
      await new Promise((resolve) => { open.onsuccess = resolve; });
      const transaction = open.result.transaction('copies', 'readwrite');
      transaction.objectStore('copies').put({ id: 'bad', kind: 'sheet', at: Date.now(), text: 'not a sheet', label: 'Broken', routes: 1 });
      await new Promise((resolve) => { transaction.oncomplete = resolve; });
      open.result.close();
    });
    await crash();
    const dialog = await found(page);
    await dialog.getByRole('button', { name: 'Restore' }).click();
    assert.match(await lines(page).textContent(), /This copy can\u2019t be restored\. This is not a sheet of Isometric gen/);
    await dialog.getByRole('button', { name: 'Not now' }).click();
    assert.equal((await copies(page)).length, 1);
  });

  /** Makes one call on the database fail, as a full disk would, and counts the calls. */
  const failing = (method) => page.evaluate((name) => {
    window.__calls = 0;
    window.__real = IDBObjectStore.prototype[name];
    IDBObjectStore.prototype[name] = () => {
      window.__calls += 1;
      throw new DOMException('invented', 'QuotaExceededError');
    };
  }, method);
  const working = (method) => page.evaluate((name) => { IDBObjectStore.prototype[name] = window.__real; }, method);
  const retitle = async (title) => {
    await page.getByRole('textbox', { name: 'Title' }).fill(title);
    await page.getByRole('textbox', { name: 'Title' }).press('Enter');
  };
  const titled = (title) => (all) => all.length === 1 && all[0].label === title;
  const cantKeep = () => page.locator('#toasts .toast', { hasText: 'This browser can\u2019t keep a recovery copy' });

  /** An empty database and a page with one unsaved sheet in it. */
  async function fresh() {
    await page.evaluate(() => { indexedDB.deleteDatabase(`pdf-measure recovery ${new URL('.', location.href).pathname}`); });
    await crash();
    await noDialog(page);
    await loadCsv(page, FIRST);
    await copiesWhen(page, (all) => all.length === 1, 'one sheet');
  }

  test('a reload just after a change still has that change', async () => {
    await fresh();
    for (const title of ['First change', 'Second change']) {
      await retitle(title);
      page.once('dialog', (dialog) => dialog.accept());
      await page.reload();
      await page.waitForFunction(() => window.__iso);
      await found(page);
      assert.match(await lines(page).first().textContent(), new RegExp(title));
      await button(page, 'Restore').first().click();
      await page.waitForFunction(() => window.__iso.store.state.pieces.length === 1);
    }
  });

  test('a copy is made again after the browser has cleared the database under the page', async () => {
    await fresh();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Storage.clearDataForOrigin', { origin: new URL(t.server.url).origin, storageTypes: 'indexeddb' });
    await page.waitForTimeout(300);
    await retitle('After clearing');
    await copiesWhen(page, titled('After clearing'), 'a copy again');
  });

  test('a failed write is tried again without another change, and says so once', async () => {
    await fresh();
    await failing('put');
    await retitle('While full');
    await cantKeep().waitFor();
    await page.waitForTimeout(10_500);
    assert.ok(await page.evaluate(() => window.__calls) >= 2, 'tried again');
    // The first message has gone by now; the second try showed none.
    assert.equal(await cantKeep().count(), 0);
    await working('put');
    await page.waitForTimeout(10_500);
    assert.ok(titled('While full')(await copies(page)), 'written without a change');
  });

  test('a copy that could not be deleted on Save is deleted later, without a message', async () => {
    await fresh();
    await failing('delete');
    await page.evaluate(() => { delete window.showSaveFilePicker; });
    await Promise.all([page.waitForEvent('download'), button(page, 'Save').click()]);
    await page.waitForTimeout(500);
    assert.equal((await copies(page)).length, 1);
    await working('delete');
    await page.waitForTimeout(10_500);
    assert.equal((await copies(page)).length, 0);
    assert.equal(await cantKeep().count(), 0);
  });

  test('no copy is made while a mouse button is down; it is made at the release', async () => {
    await fresh();
    await page.mouse.move(5, 300);
    await page.mouse.down();
    await page.evaluate(() => {
      const { store } = window.__iso;
      store.commit({ ...store.state, settings: { ...store.state.settings, title: 'Held' } }, null);
    });
    await page.waitForTimeout(2600);
    assert.notEqual((await copies(page))[0].label, 'Held');
    await page.mouse.up();
    await page.waitForTimeout(300);
    assert.equal((await copies(page))[0].label, 'Held');
  });

  test('a browser that can\u2019t keep a copy says so once, and nothing else changes', async () => {
    const bare = await t.page.context().newPage();
    await bare.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    await bare.goto(`${t.server.url}isometric.html`);
    await bare.waitForFunction(() => window.__iso);
    await noDialog(bare);
    await loadCsv(bare, GROUND);
    await loadCsv(bare, FIRST);
    const said = bare.locator('#toasts .toast', { hasText: 'This browser can\u2019t keep a recovery copy. Save often.' });
    await said.waitFor();
    assert.equal(await said.count(), 1);
    await bare.close();
  });
});

describe('PDF Measure', () => {
  let t;
  let d;
  before(async () => {
    t = await launchApp({ viewport: { width: 1440, height: 900 }, recovery: true });
    d = driver(t);
  });
  after(async () => { await t?.close(); });

  async function crash() {
    await t.page.close();
    t.page = await openTab(t, '');
  }
  async function trace(name) {
    const { points } = FIXTURES[name].pages[0].routes[0];
    await d.viewModes.route(points);
    await d.press('t');
    for (const p of points) await d.click(p);
    await d.press('Enter');
  }
  /** The measurements of every open PDF, without what a new opening gives anew. */
  const measured = () => t.page.evaluate(() => Object.fromEntries(window.__app.store.project.documents
    .map((doc) => [doc.name, Object.values(doc.pages).map((p) => [p.scales, p.activeScaleId, p.routes, p.measures])])));
  const dirty = () => t.page.evaluate(() => window.__app.saveLoad.isDirty());

  test('restore, then open the PDFs: routes attach as they were, also from a PDF that was closed', async () => {
    await openFixtures(t, A, B);
    await t.page.evaluate(() => { const { store } = window.__app; store.setActive(store.project.documents[0].id, 0); });
    await d.setScale(100);
    await trace(A);
    await t.page.evaluate(() => { const { store } = window.__app; store.setActive(store.project.documents[1].id, 0); });
    await d.setScale(50);
    await trace(B);
    const before = await measured();
    assert.equal(Object.values(before).length, 2);
    await t.page.locator('.tab').filter({ hasText: B }).getByRole('button', { name: /close/i }).click();
    await dialogOf(t.page).getByRole('button', { name: 'Close file' }).click();
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 1);
    await copiesWhen(t.page, (all) => all.length === 1 && all[0].routes === 2 && all[0].label.includes(B), 'a copy with both');
    // The route being traced is not in the copy.
    await d.press('t');
    await d.click({ x: 300, y: 300 });
    await d.click({ x: 500, y: 300 });
    await t.page.waitForTimeout(2300);
    const [copy] = await copies(t.page);
    assert.equal(copy.routes, 2);
    assert.ok(!copy.text.includes('%PDF'));

    await crash();
    const dialog = await found(t.page);
    assert.match(await lines(t.page).textContent(), new RegExp(`${A}\\.pdf, ${B}\\.pdf.*2 routes`));
    await dialog.getByRole('button', { name: 'Restore' }).click();
    await dialogOf(t.page).getByRole('heading', { name: 'Unsaved work restored' }).waitFor();
    const report = await dialogOf(t.page).textContent();
    assert.match(report, /Recovered work from .*It is not saved in a file yet\..*Open these PDFs/s);
    assert.doesNotMatch(report, /Save file loaded/);
    await dialogOf(t.page).getByRole('button', { name: 'Close' }).click();
    assert.equal(await dirty(), true);
    assert.equal(await t.page.evaluate(() => window.__app.saveLoad.fileName()), null);

    await openFixtures(t, A, B);
    await t.page.evaluate(() => window.__app.saveLoad.idle());
    assert.deepEqual(await measured(), before);
    assert.equal(await dirty(), true, 'attached work is still not saved');
    await copiesWhen(t.page, (all) => all.length === 1 && all[0].id !== copy.id && all[0].routes === 2, 'its own copy');
  });

  test('Save deletes the copy, undo back to saved does too, and a crash after that offers nothing', async () => {
    await t.page.evaluate(() => { delete window.showSaveFilePicker; });
    await Promise.all([t.page.waitForEvent('download'), button(t.page, 'Save').click()]);
    await copiesWhen(t.page, (all) => !all.length, 'saved');
    await t.page.evaluate(() => { const { store } = window.__app; store.commit(store.activeDocId, 'Rename', (doc) => { doc.pages[0].routes[0].name = 'Renamed'; }); });
    await copiesWhen(t.page, (all) => all.length === 1, 'changed');
    await t.page.evaluate(() => window.__app.store.undo());
    await copiesWhen(t.page, (all) => !all.length, 'undone');
    await crash();
    await noDialog(t.page);
  });

  test('keeping what is open when restoring leaves the recovered copy, and says so', async () => {
    await openFixtures(t, A);
    await d.setScale(100);
    await trace(A);
    const [old] = await copiesWhen(t.page, (all) => all.length === 1, 'a copy');
    await crash();
    await found(t.page);
    await openFixtures(t, A);
    await t.page.evaluate(() => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Measure', (doc) => { doc.pages[0].measures.push({ id: 'm1', name: 'M', a: { x: 1, y: 1 }, b: { x: 9, y: 9 }, scaleId: null }); });
    });
    await t.page.getByRole('button', { name: 'Restore', exact: true }).click();
    const dialog = dialogOf(t.page);
    await dialog.getByRole('heading', { name: 'Some PDFs already have measurements' }).waitFor();
    const asked = await dialog.textContent();
    assert.match(asked, /Recovered work from .*differ from the recovered work/s);
    assert.doesNotMatch(asked, /the file|Load|was saved/);
    await dialog.locator('select').selectOption('keep');
    await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
    await dialog.getByRole('heading', { name: 'Unsaved work restored' }).waitFor();
    const report = await dialog.textContent();
    assert.match(report, /The recovered copy is kept\./);
    assert.doesNotMatch(report, /the file|this file|Load|was saved/);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await t.page.waitForTimeout(2500);
    assert.ok((await copies(t.page)).some((c) => c.id === old.id && c.text === old.text));
    // Leave nothing behind for the next test.
    await t.page.evaluate(() => { indexedDB.deleteDatabase(`pdf-measure recovery ${new URL('.', location.href).pathname}`); });
    await crash();
  });

  test('the hand-over waits while a copy is asked about, and then follows the usual rule', async () => {
    await openFixtures(t, A);
    await d.setScale(100);
    await trace(A);
    // An unsaved sheet left behind by Isometric gen.
    let iso = await openTab(t, 'isometric.html');
    await loadCsv(iso, FIRST);
    await copiesWhen(iso, (all) => all.some((c) => c.kind === 'sheet'), 'a sheet copy');
    await iso.close();

    const [tab] = await Promise.all([t.page.context().waitForEvent('page'), button(t.page, 'Isometric gen').click()]);
    await tab.waitForFunction(() => window.__iso);
    const dialog = await found(tab);
    await tab.waitForTimeout(800);
    assert.equal((await stateOf(tab)).pieces.length, 0, 'the routes wait');
    await dialog.getByRole('button', { name: 'Restore' }).click();
    await dialogOf(tab).getByRole('heading', { name: 'Routes from PDF Measure' }).waitFor();
    await dialogOf(tab).getByRole('button', { name: 'Add' }).click();
    await tab.waitForFunction(() => window.__iso.store.state.pieces.length === 2);
    assert.deepEqual((await stateOf(tab)).pieces.map((p) => p.name).sort(), ['Route 1', 'Upper loop']);
    iso = tab;
    await iso.close();
    assert.deepEqual(t.problems, []);
  });

  // Last: what it adds to the context stays.
  test('the hand-over goes on when the browser does not answer about copies', async () => {
    await t.page.context().addInitScript(() => {
      if (location.pathname.endsWith('isometric.html')) IDBFactory.prototype.open = () => ({});
    });
    const [tab] = await Promise.all([t.page.context().waitForEvent('page'), button(t.page, 'Isometric gen').click()]);
    await tab.waitForFunction(() => window.__iso);
    await tab.waitForFunction(() => window.__iso.store.state.pieces.length === 1, null, { timeout: 7000 });
    assert.equal(await dialogOf(tab).count(), 0);
    await tab.close();
  });
});

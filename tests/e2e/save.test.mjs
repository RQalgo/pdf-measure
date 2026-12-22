// End-to-end tests for Task 10: saving and loading the measurements of all open PDFs.

import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchApp } from './helpers.mjs';
import { A3_LANDSCAPE, A4, pdfFile, sheetName } from './files-helpers.mjs';
import { parse } from '../../js/core/project.js';

const SHOTS = '/tmp/pdfm-shots';
const t = {};
before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1280, height: 720 } }));
});
after(async () => {
  assert.deepEqual(t.problems, [], 'no console errors or failed requests');
  await t.close();
});
beforeEach(async () => {
  await t.page.goto(t.server.url);
  await t.page.waitForFunction(() => window.__app);
});

const files = {};
before(async () => {
  files.a = await pdfFile(sheetName(1), [A4, A3_LANDSCAPE, A4]);
  files.b = await pdfFile(sheetName(2), [A3_LANDSCAPE, A4]);
});

const open = async (...list) => {
  await t.page.setInputFiles('#file-input', list);
  await t.page.waitForFunction((n) => window.__app.store.project.documents.length >= n, list.length);
  await t.page.evaluate(() => window.__app.whenIdle());
  await t.page.evaluate(() => window.__app.saveLoad.idle());
};
const ev = (fn, arg) => t.page.evaluate(fn, arg);
const dialog = () => t.page.locator('dialog[open]');
const dialogText = () => dialog().innerText();
const toasts = () => ev(() => [...document.querySelectorAll('#toasts .toast')].map((n) => n.textContent));
const shot = (name) => t.page.screenshot({ path: `${SHOTS}/${name}.png` });
const dirty = () => ev(() => window.__app.saveLoad.isDirty());
/** Clicks a button of the open dialog and waits for that dialog (not a following one) to go. */
const clickDialog = async (name) => {
  const node = await dialog().elementHandle();
  await dialog().getByRole('button', { name, exact: true }).click();
  await t.page.waitForFunction((n) => !n.isConnected, node, { timeout: 8000 });
};

/** Draws everything the format has to keep, straight into the store, on the open files by name. */
function populate(nameA, nameB) {
  return ev(async ({ nameA, nameB }) => {
    const m = await import('./js/core/model.js');
    const { store } = window.__app;
    const pt = (id, x, y) => m.createRoutePt({ id, x, y });
    const a = store.project.documents.find((d) => d.name === nameA);
    store.commit(a.id, 'Draw', (d) => {
      const p = d.pages[0];
      const s1 = m.createScale({ id: 'sa1', name: 'Plan', n: 100, method: 'reference', ref: { a: { x: 10, y: 10 }, b: { x: 210, y: 10 }, lengthMm: 7056 } });
      const s2 = m.createScale({ id: 'sa2', name: 'Detail', n: 50, method: 'ratio' });
      p.scales.push(s1, s2);
      p.activeScaleId = 'sa2';
      p.routes.push(m.createRoute({
        id: 'ra1', name: 'Cold water', color: '#0b62b5', scaleId: 'sa1',
        points: [pt('a0', 50, 50), pt('a1', 250, 50), pt('a2', 250, 200), pt('a3', 400, 200)],
        bends: { a1: '45' },
        markers: [m.createMarker({ id: 'ma1', kind: 'tee', pointId: 'a0', t: 0.3 }), m.createMarker({ id: 'ma2', kind: 'valve', pointId: 'a2', t: 0.7 })],
      }));
      p.routes.push(m.createRoute({ id: 'ra2', name: 'Detail 1', color: '#c2410c', scaleId: 'sa2', points: [pt('b0', 60, 300), pt('b1', 160, 330)] }));
      p.measures.push(m.createMeasure({ id: 'qa1', scaleId: 'sa2', a: { x: 20, y: 20 }, b: { x: 120, y: 20 } }));
      const q = d.pages[1];
      q.routes.push(m.createRoute({ id: 'ra3', name: 'Unscaled', color: '#15803d', scaleId: null, points: [pt('c0', 30, 30), pt('c1', 330, 30), pt('c2', 330, 130)], bends: { c1: 'none' } }));
      q.measures.push(m.createMeasure({ id: 'qa2', scaleId: null, a: { x: 5, y: 5 }, b: { x: 55, y: 5 } }));
      d.pages[2].measures.push(m.createMeasure({ id: 'qa3', scaleId: null, a: { x: 5, y: 9 }, b: { x: 55, y: 9 } }));
    });
    const b = store.project.documents.find((d) => d.name === nameB);
    store.commit(b.id, 'Draw', (d) => {
      const p = d.pages[1];
      const s = m.createScale({ id: 'sb1', name: 'Scale 1', n: 200, method: 'ratio' });
      p.scales.push(s);
      p.activeScaleId = 'sb1';
      p.routes.push(m.createRoute({ id: 'rb1', name: 'Drain', color: '#7c3aed', scaleId: 'sb1', points: [pt('d0', 40, 40), pt('d1', 140, 40), pt('d2', 140, 340)], markers: [m.createMarker({ id: 'mb1', kind: 'valve', pointId: 'd1', t: 0.5 })] }));
      p.measures.push(m.createMeasure({ id: 'qb1', scaleId: 'sb1', a: { x: 10, y: 10 }, b: { x: 10, y: 110 } }));
    });
  }, { nameA, nameB });
}

/** Everything measured, by fingerprint, with the lengths and counts the app computes from it. */
const snapshot = () => ev(async () => {
  const { routeSummary, measureSummary } = await import('./js/core/totals.js');
  const out = {};
  for (const d of window.__app.store.project.documents) {
    out[d.fingerprint] = Object.fromEntries(Object.entries(d.pages).map(([i, p]) => [i, {
      data: JSON.parse(JSON.stringify({ ...p, width: 0, height: 0 })),
      routes: p.routes.map((r) => routeSummary(p, r)),
      measures: p.measures.map((x) => measureSummary(p, x)),
    }]));
  }
  return out;
});

/** Replaces the file pickers with stand-ins that keep what is written in memory. */
const stubPickers = () => ev(() => {
  const state = { saveCalls: 0, suggested: [], writes: [], files: {}, mode: 'ok', perm: 'granted', failWrite: false, pickName: null };
  window.__picker = state;
  window.showOpenFilePicker = undefined;
  const handleFor = (name) => ({
    name,
    kind: 'file',
    queryPermission: async () => state.perm,
    requestPermission: async () => state.perm,
    async createWritable() {
      let buffer = '';
      return {
        write: async (text) => { if (state.failWrite) throw new Error('disk full'); buffer += text; },
        close: async () => { state.files[name] = buffer; state.writes.push(name); },
        abort: async () => {},
      };
    },
  });
  window.showSaveFilePicker = async ({ suggestedName }) => {
    state.saveCalls += 1;
    state.suggested.push(suggestedName);
    if (state.mode === 'cancel') throw new DOMException('The user aborted a request.', 'AbortError');
    return handleFor(state.pickName ?? suggestedName);
  };
});
const picker = () => ev(() => JSON.parse(JSON.stringify(window.__picker)));
const noPickers = () => ev(() => { window.showSaveFilePicker = undefined; window.showOpenFilePicker = undefined; });

/** Saves through the download path and returns the text. */
async function saveDownload() {
  await noPickers();
  const [download] = await Promise.all([t.page.waitForEvent('download'), t.page.locator('#btn-save').click()]);
  return { text: await readFile(await download.path(), 'utf8'), name: download.suggestedFilename() };
}
const saveFilePayload = (text, name = 'x.pdf-measure.txt') => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
const loadViaInput = (text, name) => t.page.setInputFiles('#save-input', saveFilePayload(text, name));

describe('saving', () => {
  test('save and load round trip: new session, load first, PDFs opened in another order, one renamed', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    const before = await snapshot();
    assert.equal(await dirty(), true);
    assert.equal(await t.page.locator('#btn-save').getAttribute('data-dirty'), 'true');
    assert.match(await t.page.title(), /^● /);
    await shot('save-dirty-button');

    const saved = await saveDownload();
    assert.equal(saved.name, `${files.a.name.replace(/\.pdf$/, '')} measurements.pdf-measure.txt`);
    assert.equal(await dirty(), false);
    assert.equal(await t.page.locator('#btn-save').getAttribute('data-dirty'), 'false');
    assert.doesNotMatch(await t.page.title(), /●/);
    assert.match((await toasts()).join('|'), /Saved as the download/);
    assert.match(saved.text, /^PDF MEASURE SAVE FILE/);
    assert.match(saved.text, /Route "Cold water": 17\.64 m, own scale 1:100 \(from a dimension on the drawing\), 1 × 90°, 1 × 45°, 1 tee \(straight\)/);
    assert.doesNotMatch(saved.text, /valve\n|, 1 valve/, 'valves are not in the summary');
    assert.match(saved.text, /"valve"/, 'but they are kept in the data');

    // a fresh session: nothing open yet
    await t.page.goto(t.server.url);
    await t.page.waitForFunction(() => window.__app);
    await loadViaInput(saved.text, saved.name);
    await dialog().waitFor();
    const report = await dialogText();
    assert.match(report, /Save file loaded/);
    assert.match(report, /Open these PDFs/);
    assert.match(report, new RegExp(sheetName(1)));
    assert.match(report, /3 routes, 3 quick measures, 3 pages/);
    assert.match(report, /2 valves in this file are kept but not shown. Valves are switched off for now\./);
    assert.doesNotMatch(report, /Attached/);
    await shot('load-report-missing');
    await clickDialog('Close');
    assert.equal(await t.page.locator('#status-waiting').innerText(), 'Waiting for 2 PDFs');
    assert.equal(await dirty(), false);

    // the PDFs come later, in the other order, one under a new name
    const renamed = { ...files.a, name: 'Level 2 plumbing - renamed.pdf' };
    await open(files.b, renamed);
    await t.page.waitForFunction(() => document.querySelector('#status-waiting').hidden);
    const after = await snapshot();
    assert.deepEqual(after, before);
    assert.equal(await ev(() => window.__app.store.activePage().routes.flatMap((r) => r.markers).filter((m) => m.kind === 'valve').length), 1, 'the valve of this page is still in the data');
    assert.equal(await dirty(), false);
    assert.equal(await ev(() => window.__app.store.canUndo()), false);
    assert.match((await toasts()).join('|'), /were attached/);
    assert.deepEqual(await ev(() => window.__app.saveLoad.waiting()), []);
  });

  test('loading with the PDFs already open matches them by content, shows what was found and loads the same data', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    const before = await snapshot();
    const saved = await saveDownload();
    await t.page.goto(t.server.url);
    await t.page.waitForFunction(() => window.__app);
    const renamed = { ...files.b, name: 'drain sheet copy.pdf' };
    await open(renamed, files.a);
    assert.equal(await dirty(), false);
    await loadViaInput(saved.text, saved.name);
    await dialog().waitFor();
    const report = await dialogText();
    assert.match(report, /Attached/);
    assert.match(report, /saved as .*Sheet 2\.pdf/);
    assert.doesNotMatch(report, /Open these PDFs/);
    await shot('load-report-found');
    await clickDialog('Close');
    assert.deepEqual(await snapshot(), before);
    assert.equal(await dirty(), false);
    assert.equal(await ev(() => window.__app.store.canUndo()), false);
    assert.equal(await t.page.locator('#status-waiting').isVisible(), false);
    assert.match(await t.page.title(), new RegExp(`^${saved.name.replace(/[.]/g, '\\.')}`));
  });

  test('the Load button picks a file; a save file picked with the PDFs in Open works; so does a drop', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    const before = await snapshot();
    const saved = await saveDownload();

    await t.page.goto(t.server.url);
    await t.page.waitForFunction(() => window.__app);
    await noPickers();
    const [chooser] = await Promise.all([t.page.waitForEvent('filechooser'), t.page.locator('#btn-load').click()]);
    await chooser.setFiles(saveFilePayload(saved.text, saved.name));
    await dialog().waitFor();
    await clickDialog('Close');
    assert.equal(await t.page.locator('#status-waiting').innerText(), 'Waiting for 2 PDFs');

    // Open takes the PDFs and the save file together: PDFs first, then the file
    await t.page.goto(t.server.url);
    await t.page.waitForFunction(() => window.__app);
    await t.page.setInputFiles('#file-input', [files.b, files.a, saveFilePayload(saved.text, saved.name)]);
    await dialog().waitFor();
    assert.match(await dialogText(), /Attached/);
    await clickDialog('Close');
    assert.deepEqual(await snapshot(), before);

    // a drop of the save file on the window
    await t.page.goto(t.server.url);
    await t.page.waitForFunction(() => window.__app);
    await ev(async (payload) => {
      const dt = new DataTransfer();
      dt.items.add(new File([payload.text], payload.name, { type: 'text/plain' }));
      document.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
      document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, { text: saved.text, name: saved.name });
    await dialog().waitFor();
    assert.match(await dialogText(), /Open these PDFs/);
    await clickDialog('Close');
  });

  test('Ctrl+S saves, then saving again overwrites the same file without asking; Save as asks', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    await stubPickers();
    await t.page.locator('#stage').click({ position: { x: 5, y: 5 } }).catch(() => {});
    await t.page.keyboard.press('Control+s');
    await t.page.waitForFunction(() => window.__picker.writes.length === 1);
    let p = await picker();
    assert.equal(p.saveCalls, 1);
    assert.equal(p.suggested[0], `${files.a.name.replace(/\.pdf$/, '')} measurements.pdf-measure.txt`);
    const name = p.writes[0];
    assert.equal(await dirty(), false);
    assert.match((await toasts()).join('|'), new RegExp(`Saved “${name.replace(/[.]/g, '.')}”`));
    assert.match(await t.page.title(), new RegExp(`^${name}`));
    assert.equal(parse(p.files[name]).documents.length, 2);

    // one more route, then save again: same file, no picker
    await ev(async () => {
      const m = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'More', (d) => d.pages[2].routes.push(m.createRoute({ id: 'extra', name: 'Extra', color: '#000', points: [{ id: 'e0', x: 0, y: 0 }, { id: 'e1', x: 100, y: 0 }] })));
    });
    assert.equal(await dirty(), true);
    await t.page.keyboard.press('Control+s');
    await t.page.waitForFunction(() => window.__picker.writes.length === 2);
    p = await picker();
    assert.equal(p.saveCalls, 1, 'the picker is not shown again');
    assert.deepEqual(p.writes, [name, name]);
    assert.equal(await dirty(), false);
    assert.match(p.files[name], /Route "Extra"/);

    // Save as shows the picker again
    await ev(() => { window.__picker.pickName = 'second copy.pdf-measure.txt'; });
    await t.page.keyboard.press('Control+Shift+s');
    await t.page.waitForFunction(() => window.__picker.writes.length === 3);
    p = await picker();
    assert.equal(p.saveCalls, 2);
    assert.equal(p.writes[2], 'second copy.pdf-measure.txt');
    assert.deepEqual(parse(p.files[name]).documents.map((d) => d.name).sort(), parse(p.files['second copy.pdf-measure.txt']).documents.map((d) => d.name).sort());
    assert.match(await t.page.title(), /^second copy/);
  });

  test('a cancelled picker, a refused permission and a failed write all keep the unsaved state and the old file', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    await stubPickers();
    await ev(() => { window.__picker.mode = 'cancel'; });
    await t.page.locator('#btn-save').click();
    await t.page.waitForFunction(() => window.__picker.saveCalls === 1);
    await t.page.waitForFunction(() => /Save cancelled/.test(document.getElementById('toasts').textContent));
    assert.equal(await dirty(), true);
    assert.equal((await picker()).writes.length, 0);

    // a good save first, then trouble
    await ev(() => { window.__picker.mode = 'ok'; });
    await t.page.locator('#btn-save').click();
    await t.page.waitForFunction(() => window.__picker.writes.length === 1);
    const name = (await picker()).writes[0];
    const good = (await picker()).files[name];
    await ev(async () => {
      const m = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'More', (d) => d.pages[2].routes.push(m.createRoute({ id: 'extra', name: 'Extra', color: '#000', points: [{ id: 'e0', x: 0, y: 0 }, { id: 'e1', x: 100, y: 0 }] })));
    });
    await ev(() => { window.__picker.failWrite = true; });
    await t.page.locator('#btn-save').click();
    await t.page.waitForFunction(() => /Could not save/.test(document.getElementById('toasts').textContent));
    let p = await picker();
    assert.equal(p.files[name], good, 'the file on disk is as it was');
    assert.equal(await dirty(), true);
    await shot('save-failed-toast');

    await ev(() => { window.__picker.failWrite = false; window.__picker.perm = 'denied'; document.getElementById('toasts').replaceChildren(); });
    await t.page.locator('#btn-save').click();
    await t.page.waitForFunction(() => /not allowed to write/.test(document.getElementById('toasts').textContent));
    assert.equal(await dirty(), true);
    assert.equal((await picker()).files[name], good);

    // the toast's button offers Save as, which works
    await ev(() => { window.__picker.perm = 'granted'; });
    await t.page.locator('#toasts .toast-action').click();
    await t.page.waitForFunction(() => window.__picker.writes.length === 2);
    assert.equal(await dirty(), false);
    // the failed write was logged on purpose
    const logged = t.problems.findIndex((x) => /disk full/.test(x));
    assert.notEqual(logged, -1);
    t.problems.splice(logged, 1);
  });

  test('an edit made while a save is in progress stays unsaved', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    await stubPickers();
    await ev(() => {
      const original = window.showSaveFilePicker;
      window.showSaveFilePicker = async (o) => {
        const h = await original(o);
        // the user keeps working while the picker is open
        const { store } = window.__app;
        store.commit(store.activeDocId, 'Late edit', (d) => { d.pages[2].measures.push({ id: 'late', scaleId: null, a: { x: 0, y: 0 }, b: { x: 9, y: 9 } }); });
        return h;
      };
    });
    await t.page.locator('#btn-save').click();
    await t.page.waitForFunction(() => window.__picker.writes.length === 1);
    assert.equal(await dirty(), true, 'the late edit is not in the file');
    const p = await picker();
    assert.doesNotMatch(Object.values(p.files)[0], /"late"/);
  });

  test('undoing back to the saved state is clean again, and a new edit shows the dot', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    await saveDownload();
    assert.equal(await dirty(), false);
    await ev(async () => {
      const m = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'More', (d) => d.pages[2].measures.push(m.createMeasure({ a: { x: 0, y: 0 }, b: { x: 9, y: 9 } })));
    });
    assert.equal(await t.page.locator('#btn-save').evaluate((n) => getComputedStyle(n, '::after').content), '""');
    assert.equal(await dirty(), true);
    await ev(() => window.__app.store.undo());
    assert.equal(await dirty(), false);
  });

  test('nothing open: Save says so', async () => {
    await t.page.locator('#btn-save').click();
    assert.match((await toasts()).join('|'), /nothing to save/);
  });
});

describe('loading', () => {
  test('a changed drawing: explained, attach anyway keeps the lengths, skip keeps them waiting', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    const before = await snapshot();
    const saved = await saveDownload();
    const aFp = Object.keys(before).find((fp) => before[fp][0].routes.length === 2);
    await t.page.goto(t.server.url);
    await t.page.waitForFunction(() => window.__app);
    await loadViaInput(saved.text, saved.name);
    await dialog().waitFor();
    await clickDialog('Close');

    // same name, different content, and the second page is a different size now
    const alt = await pdfFile(`${files.a.name} changed`, [A4, A4]);
    await t.page.setInputFiles('#file-input', [{ ...alt, name: files.a.name }]);
    await dialog().waitFor();
    const text = await dialogText();
    assert.match(text, /looks different/);
    assert.match(text, /It may be a newer version of the drawing, or a different drawing\. Lengths are kept, but check that routes still line up\./);
    assert.match(text, /2 pages now; it had 3 when saved/);
    assert.match(text, /Page 2 is a different size now \(A3 before, A4 now\)/);
    await shot('changed-drawing');
    await clickDialog('Skip');
    await t.page.evaluate(() => window.__app.whenIdle());
    assert.equal(await ev(() => window.__app.store.activePage().routes.length), 0);
    assert.equal(await t.page.locator('#status-waiting').innerText(), 'Waiting for 2 PDFs');

    // opening it again from the tab list is not possible (same file), so close it and open once more, this time attaching
    await t.page.locator('#tabs [role=tab]').first().locator('.tab-close').click();
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 0);
    await t.page.setInputFiles('#file-input', [{ ...alt, name: files.a.name }]);
    await dialog().waitFor();
    await clickDialog('Attach anyway');
    await t.page.waitForFunction(() => window.__app.store.activePage()?.routes.length === 2);
    const now = await snapshot();
    const fp = Object.keys(now)[0];
    assert.equal(now[fp][0].routes[0].metres, before[aFp][0].routes[0].metres);
    assert.equal(now[fp][0].routes[0].count45, 1);
    assert.equal(now[fp][1].routes.length, 1);
    assert.equal(now[fp][2], undefined, 'the changed PDF has no third page');
    assert.equal(await dirty(), true, 'the file still holds the old fingerprint');
    // the measurement on the page that no longer exists is not lost
    const again = await saveDownload();
    const back = parse(again.text);
    assert.equal(back.documents.length, 3, 'the changed PDF, its old version and the PDF that is still not open');
    assert.ok(back.documents.some((d) => d.pageCount === 2 && d.pages[0].routes.length === 2));
    assert.ok(back.documents.some((d) => d.pageCount === 3 && d.pages[0].routes.length === 2), 'the old version stays as waiting data');
    assert.equal(await dirty(), false);
  });

  test('a PDF that never gets opened stays in the next save, and says so in the header', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    const before = await snapshot();
    const saved = await saveDownload();
    await t.page.goto(t.server.url);
    await t.page.waitForFunction(() => window.__app);
    await loadViaInput(saved.text, saved.name);
    await dialog().waitFor();
    await clickDialog('Close');

    await open(files.a); // only one of the two
    await t.page.waitForFunction(() => window.__app.saveLoad.waiting().length === 1);
    assert.equal(await t.page.locator('#status-waiting').innerText(), 'Waiting for 1 PDF');
    assert.equal(await dirty(), false);
    // edit and save: the waiting one is written back out
    await ev(async () => {
      const m = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'More', (d) => d.pages[2].measures.push(m.createMeasure({ a: { x: 0, y: 0 }, b: { x: 9, y: 9 } })));
    });
    const second = await saveDownload();
    assert.match(second.text, /PDFs: 1 open, 1 not open/);
    assert.match(second.text, /One PDF was not open when this was saved/);
    const parsed = parse(second.text);
    assert.equal(parsed.documents.length, 2);
    const heldFp = Object.keys(before).find((fp) => before[fp][1].routes.length === 1 && Object.keys(before[fp]).length === 2);
    assert.equal(parsed.documents.find((d) => d.fingerprint === heldFp).pages[1].routes[0].name, 'Drain');
    assert.equal(await dirty(), false);

    // later in the session the second PDF opens and its measurements attach
    await open(files.b);
    await t.page.waitForFunction(() => document.querySelector('#status-waiting').hidden);
    const now = await snapshot();
    assert.deepEqual(now[heldFp], before[heldFp]);
  });

  test('the waiting list can be opened from the status bar, and Forget needs a second click', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    const saved = await saveDownload();
    await t.page.goto(t.server.url);
    await t.page.waitForFunction(() => window.__app);
    await loadViaInput(saved.text, saved.name);
    await dialog().waitFor();
    await clickDialog('Close');
    await t.page.locator('#status-waiting').click();
    await dialog().waitFor();
    assert.match(await dialogText(), /Measurements waiting for PDFs/);
    await shot('waiting-list');
    const forget = dialog().getByRole('button', { name: 'Forget' }).first();
    await forget.click();
    assert.equal(await ev(() => window.__app.saveLoad.waiting().length), 2, 'one click only arms the button');
    await dialog().getByRole('button', { name: 'Click again to forget' }).click();
    assert.equal(await ev(() => window.__app.saveLoad.waiting().length), 1);
    assert.equal(await dirty(), true);
    await shot('waiting-list-armed');
    await clickDialog('Close');
    assert.equal(await t.page.locator('#status-waiting').innerText(), 'Waiting for 1 PDF');
  });

  test('measurements already on an open PDF are never replaced or merged silently', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    const saved = await saveDownload();
    const original = await snapshot();
    // a different state in this session: remove one route of A and add another
    await ev(async (name) => {
      const m = await import('./js/core/model.js');
      const { store } = window.__app;
      const a = store.project.documents.find((d) => d.name === name);
      store.commit(a.id, 'Change', (d) => {
        d.pages[0].routes.splice(1, 1);
        d.pages[0].routes.push(m.createRoute({ id: 'new', name: 'New route', color: '#000', points: [{ id: 'n0', x: 0, y: 0 }, { id: 'n1', x: 50, y: 0 }] }));
      });
    }, files.a.name);
    const changed = await snapshot();
    assert.notDeepEqual(changed, original);

    // cancel: nothing changes
    await loadViaInput(saved.text, saved.name);
    await dialog().waitFor();
    const text = await dialogText();
    assert.match(text, /Some PDFs already have measurements/);
    assert.match(text, /Nothing is merged/);
    assert.match(text, /already has measurements here \(3 routes, 3 quick measures\), and they differ from the file \(3 routes, 3 quick measures\)/);
    await shot('replace-prompt');
    assert.equal(await dialog().locator('select').count(), 1, 'only the PDF that differs is asked about');
    await clickDialog('Cancel');
    assert.deepEqual(await snapshot(), changed);
    assert.equal(await dirty(), true);

    // keep current: still unchanged, and the session is marked as differing from the file
    await t.page.evaluate(() => window.__app.store.markSaved());
    assert.equal(await dirty(), false);
    await loadViaInput(saved.text, saved.name);
    await dialog().waitFor();
    assert.equal(await dialog().locator('select').inputValue(), '', 'no answer is preselected');
    assert.equal(await dialog().getByRole('button', { name: 'Load', exact: true }).isDisabled(), true, 'Load waits for an answer');
    await dialog().locator('select').selectOption('keep');
    await clickDialog('Load');
    await dialog().waitFor();
    assert.match(await dialogText(), /Kept what was open/);
    await clickDialog('Close');
    assert.deepEqual(await snapshot(), changed);
    assert.equal(await dirty(), true, 'the file on disk differs from what is open');

    // use saved: replaced, and clean
    await loadViaInput(saved.text, saved.name);
    await dialog().waitFor();
    await dialog().locator('select').selectOption('use');
    await clickDialog('Load');
    await dialog().waitFor();
    await clickDialog('Close');
    assert.deepEqual(await snapshot(), original);
    assert.equal(await dirty(), false);
  });

  test('closing a PDF that has measurements keeps them in the next save, and reopening it brings them back', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    const before = await snapshot();
    await saveDownload();
    // close A (clean): no question, its measurements stay
    await t.page.locator('#tabs [role=tab]').first().locator('.tab-close').click();
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 1);
    assert.equal(await dirty(), false);
    assert.equal(await t.page.locator('#status-waiting').innerText(), 'Waiting for 1 PDF');
    const second = await saveDownload();
    const parsed = parse(second.text);
    assert.equal(parsed.documents.length, 2, 'the closed PDF is still in the file');
    assert.match(second.text, /not open when saved/);

    // change B, close it with the question, then save: both PDFs are in the file
    await ev(async () => {
      const m = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'More', (d) => d.pages[0].measures.push(m.createMeasure({ id: 'qb9', a: { x: 0, y: 0 }, b: { x: 9, y: 9 } })));
    });
    await t.page.locator('#tabs [role=tab]').first().locator('.tab-close').click();
    await dialog().waitFor();
    assert.match(await dialogText(), /kept for the next save, but will be lost if you leave this page without saving/);
    await shot('close-with-measurements');
    await clickDialog('Close file');
    assert.equal(await dirty(), true);
    const third = await saveDownload();
    assert.equal(parse(third.text).documents.length, 2);
    assert.match(third.text, /"qb9"/);
    assert.equal(await dirty(), false);

    // reopening attaches the data, edits and all
    await open(files.a, files.b);
    await t.page.waitForFunction(() => document.querySelector('#status-waiting').hidden);
    const now = await snapshot();
    const bFp = Object.keys(before).find((fp) => before[fp][1]?.routes.length === 1 && !before[fp][2]);
    assert.equal(now[bFp][0].data.measures.length, 1);
    assert.equal(await dirty(), false);
  });

  test('unsaved changes of a closed PDF come back unsaved when it is opened again', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    await t.page.locator('#tabs [role=tab]').first().locator('.tab-close').click();
    await t.page.getByRole('dialog').getByRole('button', { name: 'Close file' }).click();
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 1);
    await open(files.a);
    assert.equal(await ev(() => window.__app.store.activePage().routes.length), 2);
    assert.equal(await dirty(), true, 'nothing was ever saved');
  });
});

describe('files that cannot be loaded', () => {
  const tryLoad = async (text, name = 'bad.pdf-measure.txt') => {
    await loadViaInput(text, name);
    await dialog().waitFor();
    return dialogText();
  };

  test('each kind of wrong file is explained', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    const before = await snapshot();
    const saved = await saveDownload();
    let text = await tryLoad('just some notes');
    assert.match(text, /This file cannot be loaded/);
    assert.match(text, /not a PDF Measure save file/);
    await shot('error-not-save-file');
    await clickDialog('OK');

    text = await tryLoad(saved.text.replace('"version": 2', '"version": 7'));
    assert.match(text, /newer version of PDF Measure/);
    await shot('error-newer-version');
    await clickDialog('OK');

    text = await tryLoad(saved.text.slice(0, saved.text.length - 900));
    assert.match(text, /could not be read/);
    assert.match(text, /damaged or cut off/);
    await shot('error-damaged');
    await clickDialog('OK');

    text = await tryLoad('%PDF-1.7 not text', 'drawing.txt');
    assert.match(text, /PDF drawing, not a save file/);
    await clickDialog('OK');
    assert.deepEqual(await snapshot(), before);
    assert.equal(await t.page.locator('#status-waiting').isVisible(), false);
  });

  test('a hand-edited file still loads with a warning', async () => {
    await open(files.a, files.b);
    await populate(files.a.name, files.b.name);
    const saved = await saveDownload();
    await t.page.goto(t.server.url);
    await t.page.waitForFunction(() => window.__app);
    const edited = saved.text.replace('"name": "Cold water"', '"name": "Cold water edited"');
    assert.notEqual(edited, saved.text);
    const text = await tryLoad(edited);
    assert.match(text, /Check this/);
    assert.match(text, /changed since PDF Measure saved it/);
    await shot('load-report-warning');
    await clickDialog('Close');
  });
});

// ------------------------------------------------------------------ review fixes

const addRoute = (name, id) => ev(async ({ name, id }) => {
  const m = await import('./js/core/model.js');
  const { store } = window.__app;
  store.commit(store.activeDocId, `Add ${name}`, (d) => d.pages[0].routes.push(m.createRoute({
    id, name, color: '#000', points: [{ id: `${id}0`, x: 10, y: 10 }, { id: `${id}1`, x: 110, y: 10 }],
  })));
}, { name, id });
const fresh = async () => {
  await t.page.goto(t.server.url);
  await t.page.waitForFunction(() => window.__app);
};
const routeNames = () => ev(() => window.__app.store.project.documents.flatMap((d) => Object.values(d.pages).flatMap((p) => p.routes.map((r) => r.name))));
const answer = (i, value) => dialog().locator('select').nth(i).selectOption(value);

describe('review fixes', () => {
  test('two saves of one PDF held while a revised drawing is open: the newer one wins when asked, and nothing is held twice', async () => {
    await open(files.a);
    await addRoute('Mon', 'mon');
    const mon = await saveDownload();
    await addRoute('Tue', 'tue');
    const tue = await saveDownload();
    await fresh();
    const revised = { ...(await pdfFile(`${files.a.name} revised`, [A4, A3_LANDSCAPE, A4])), name: files.a.name };
    await open(revised);
    await loadViaInput(mon.text, 'mon.pdf-measure.txt');
    await dialog().waitFor();
    assert.equal(await dialog().locator('select').count(), 1, 'only the changed drawing is asked about');
    await answer(0, 'skip');
    await clickDialog('Load');
    await dialog().waitFor();
    await clickDialog('Close');

    await loadViaInput(tue.text, 'tue.pdf-measure.txt');
    await dialog().waitFor();
    const text = await dialogText();
    assert.match(text, /already held here \(1 route\), and they differ from the file \(2 routes\)/);
    assert.equal(await dialog().locator('select').count(), 2);
    assert.equal(await dialog().locator('select').first().inputValue(), '');
    assert.equal(await dialog().getByRole('button', { name: 'Load', exact: true }).isDisabled(), true);
    await shot('held-conflict');
    await answer(0, 'use');
    assert.equal(await dialog().getByRole('button', { name: 'Load', exact: true }).isDisabled(), true, 'one answer is not enough');
    await answer(1, 'skip');
    await clickDialog('Load');
    await dialog().waitFor();
    await clickDialog('Close');
    assert.equal(await ev(() => window.__app.saveLoad.waiting().length), 1, 'one waiting entry per PDF');

    // loading the same file again does not make a second entry
    await loadViaInput(tue.text, 'tue.pdf-measure.txt');
    await dialog().waitFor();
    await answer(0, 'skip');
    await clickDialog('Load');
    await dialog().waitFor();
    await clickDialog('Close');
    assert.equal(await ev(() => window.__app.saveLoad.waiting().length), 1);

    // the original opens later: the newer saved data (Tue) attaches, and a save keeps it
    await open(files.a);
    await t.page.waitForFunction(() => window.__app.saveLoad.waiting().length === 0);
    assert.deepEqual((await routeNames()).sort(), ['Mon', 'Tue']);
    const out = parse((await saveDownload()).text);
    assert.equal(out.documents.length, 2);
  });

  test('keeping what is held stays possible, and a file that lists one PDF twice is refused', async () => {
    await open(files.a);
    await addRoute('Mon', 'mon');
    const mon = await saveDownload();
    await addRoute('Tue', 'tue');
    const tue = await saveDownload();
    await fresh();
    await loadViaInput(mon.text, 'mon.pdf-measure.txt');
    await dialog().waitFor();
    await clickDialog('Close');
    await loadViaInput(tue.text, 'tue.pdf-measure.txt');
    await dialog().waitFor();
    await answer(0, 'keep');
    await clickDialog('Load');
    await dialog().waitFor();
    assert.match(await dialogText(), /Kept the measurements already held/);
    await clickDialog('Close');
    await open(files.a);
    assert.deepEqual(await routeNames(), ['Mon']);

    await fresh();
    const doubled = tue.text.replace(/("documents": \[\n)([\s\S]*)(\n  \]\n\})/, (all, a, body, c) => `${a}${body},\n${body}${c}`)
      .replace(/checksum [0-9a-f]{16}/, 'checksum 0000000000000000');
    await loadViaInput(doubled, 'twice.pdf-measure.txt');
    await dialog().waitFor();
    assert.match(await dialogText(), /is listed twice/);
    await clickDialog('OK');
  });

  test('accepting nothing from a file drops its handle: the next save asks where to save', async () => {
    await open(files.a);
    await addRoute('Old', 'old');
    const old = await saveDownload();
    await fresh();
    await open(files.a);
    await addRoute('Trial', 'trial');
    await stubPickers();
    await ev((text) => {
      const state = window.__picker;
      window.showOpenFilePicker = async () => [{
        name: 'old.pdf-measure.txt', kind: 'file', getFile: async () => new File([text], 'old.pdf-measure.txt'),
        queryPermission: async () => 'granted', requestPermission: async () => 'granted',
        createWritable: async () => ({ write: async () => { state.loadedWritten = true; }, close: async () => {}, abort: async () => {} }),
      }];
    }, old.text);
    await t.page.locator('#btn-load').click();
    await dialog().waitFor();
    assert.equal(await dialog().locator('select').inputValue(), '');
    await answer(0, 'keep');
    await clickDialog('Load');
    await dialog().waitFor();
    assert.match(await dialogText(), /Save will ask where to save/);
    await clickDialog('Close');
    assert.doesNotMatch(await t.page.title(), /old\.pdf-measure/);
    assert.equal(await dirty(), true);
    await t.page.keyboard.press('Control+s');
    await t.page.waitForFunction(() => window.__picker.saveCalls === 1);
    await t.page.waitForFunction(() => window.__picker.writes.length === 1);
    assert.equal((await picker()).loadedWritten, undefined, 'the loaded file was not overwritten');
  });

  test('a save that ends after a load does not point Save back at the old file', async () => {
    await open(files.b);
    await addRoute('B route', 'br');
    const textB = await saveDownload();
    await fresh();
    await open(files.a);
    await addRoute('A route', 'ar');
    await stubPickers();
    await ev(() => {
      const state = window.__picker;
      const original = window.showSaveFilePicker;
      window.showSaveFilePicker = async (o) => {
        const h = await original(o);
        const create = h.createWritable;
        h.createWritable = async () => {
          const w = await create();
          const close = w.close;
          w.close = async () => { state.inClose = true; await state.gate; await close(); };
          return w;
        };
        return h;
      };
      state.gate = new Promise((r) => { state.release = r; });
    });
    await t.page.locator('#btn-save').click();
    await t.page.waitForFunction(() => window.__picker.inClose);
    await loadViaInput(textB.text, 'second.pdf-measure.txt');
    await t.page.waitForTimeout(300);
    assert.equal(await dialog().count(), 0, 'the load waits for the save');
    await ev(() => window.__picker.release());
    await dialog().waitFor();
    await clickDialog('Close');
    await t.page.waitForFunction(() => document.title.startsWith('second.pdf-measure.txt') || document.title.includes('second.pdf-measure.txt'));
    await ev(() => { window.__picker.gate = Promise.resolve(); });
    await t.page.keyboard.press('Control+s');
    await t.page.waitForFunction(() => window.__picker.saveCalls === 2);
  });

  test('loading another save while other PDFs are open counts as a difference and lists them', async () => {
    await open(files.b);
    await addRoute('B route', 'br');
    const textB = await saveDownload();
    await fresh();
    await open(files.a);
    await addRoute('A route', 'ar');
    await saveDownload();
    assert.equal(await dirty(), false);
    await loadViaInput(textB.text, 'job2.pdf-measure.txt');
    await dialog().waitFor();
    const text = await dialogText();
    assert.match(text, /Also here, not in this file/);
    assert.match(text, new RegExp(sheetName(1)));
    assert.match(text, /added to the file when you save/);
    await shot('load-extras');
    await clickDialog('Close');
    assert.equal(await dirty(), true);
    assert.match(await t.page.title(), /^● /);
  });

  test('saving while a route is being traced says what is left out', async () => {
    await open(files.a);
    await t.page.keyboard.press('t');
    const box = await t.page.locator('#stage').boundingBox();
    await t.page.mouse.click(box.x + 300, box.y + 250);
    await t.page.mouse.click(box.x + 420, box.y + 250);
    await saveDownload();
    assert.match((await toasts()).join('|'), /The route you are tracing is not included; finish it and save again/);
  });

  test('Ctrl+S is always the app\'s and Ctrl+O is stopped: in a field Ctrl+S commits and saves, in a dialog nothing happens', async () => {
    await open(files.a);
    await noPickers();
    const prevented = (selector, key, shift = false) => ev(({ selector, key, shift }) => {
      const e = new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey: shift, bubbles: true, cancelable: true });
      document.querySelector(selector).dispatchEvent(e);
      return e.defaultPrevented;
    }, { selector, key, shift });
    // a field: Ctrl+S saves (a download), and the browser's own Save page never opens
    const field = t.page.locator('#panel-scale input[type=text], #panel-scale input:not([type])').first();
    await field.focus();
    await field.fill('5');
    const [download] = await Promise.all([t.page.waitForEvent('download'), t.page.keyboard.press('Control+s')]);
    assert.match(download.suggestedFilename(), /measurements\.pdf-measure\.txt$/);
    assert.equal(await prevented('#panel-scale input', 's'), true);
    assert.equal(await prevented('#panel-scale input', 'o'), true);
    // Ctrl+O runs nothing, but the browser's own Open file is still stopped
    let chose = false;
    t.page.once('filechooser', () => { chose = true; });
    await field.focus();
    await t.page.keyboard.press('Control+o');
    await t.page.keyboard.press('Control+Shift+O');
    await t.page.waitForTimeout(300);
    assert.equal(chose, false, 'no file chooser opened');

    // a dialog: nothing happens, and the browser's own page does not open
    await ev(() => { window.__d = window.__app.dialogs.confirm({ title: 'Test dialog', message: 'x' }); });
    await dialog().waitFor();
    let downloaded = false;
    t.page.once('download', () => { downloaded = true; });
    assert.equal(await prevented('dialog[open] button', 's'), true);
    assert.equal(await prevented('dialog[open] button', 'o'), true);
    await t.page.keyboard.press('Control+s');
    await t.page.waitForTimeout(400);
    assert.equal(downloaded, false);
    assert.equal(await dialog().count(), 1);
    await clickDialog('Cancel');
  });

  test('PDFs saved with nothing on them are not listed as waiting', async () => {
    await open(files.a, files.b);
    await addRoute('Only here', 'only');
    const text = await saveDownload();
    await fresh();
    await loadViaInput(text.text, text.name);
    await dialog().waitFor();
    const report = await dialogText();
    assert.match(report, /Open these PDFs/);
    assert.equal((report.match(/\.pdf\n/g) ?? []).length, 1);
    await clickDialog('Close');
    assert.equal(await t.page.locator('#status-waiting').innerText(), 'Waiting for 1 PDF');
  });

  test('forgetting the last waiting entry leaves something to save, and saving clears the dot', async () => {
    await open(files.a);
    await addRoute('Gone', 'gone');
    const text = await saveDownload();
    await fresh();
    await loadViaInput(text.text, text.name);
    await dialog().waitFor();
    await clickDialog('Close');
    await t.page.locator('#status-waiting').click();
    await dialog().waitFor();
    await dialog().getByRole('button', { name: 'Forget' }).click();
    await dialog().getByRole('button', { name: 'Click again to forget' }).click();
    await clickDialog('Close');
    assert.equal(await dirty(), true);
    const out = await saveDownload();
    assert.equal(parse(out.text).documents.length, 0);
    assert.doesNotMatch((await toasts()).join('|'), /nothing to save/);
    assert.equal(await dirty(), false);
  });
});

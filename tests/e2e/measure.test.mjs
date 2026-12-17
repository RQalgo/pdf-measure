// End-to-end tests for Task 9: quick measurements with the real mouse, editing them, the Measurements list, the route
// results block and copying to the clipboard.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURES, launchApp, openFixtures } from './helpers.mjs';
import { driver } from './route-helpers.mjs';

const t = {};
const { ev, state, at, click, move, dblclick, press, setScale, addRoute, viewModes } = driver(t);
before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1280, height: 720 } }));
  await t.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  // Exact clicks give exact numbers; the snapping test switches it on for itself.
  await t.page.evaluate(() => { window.__app.snap.enabled = false; });
});
after(async () => {
  assert.deepEqual(t.problems, [], 'no console errors or failed requests');
  await t.close();
});
afterEach(async () => {
  await t.page.keyboard.up('Shift');
  await t.page.evaluate(() => {
    const { store, tools } = window.__app;
    tools.use('select');
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
    document.getElementById('toasts').replaceChildren();
    document.querySelectorAll('dialog').forEach((d) => d.close());
  });
  await t.page.evaluate(() => window.__app.whenIdle());
});

const measures = () => ev(() => JSON.parse(JSON.stringify(window.__app.store.activePage().measures)));
const sel = () => ev(() => window.__app.store.selection);
const undoLabel = () => ev(() => window.__app.store.undoLabel());
const drawn = (selector) => ev((selector) => {
  window.__app.overlay.flush();
  return [...document.querySelectorAll(selector)].map((n) => n.textContent);
}, selector);
const layerLabels = () => drawn('[data-layer=measures] .label text');
const pickText = () => ev(() => { window.__app.overlay.flush(); return document.querySelector('[data-layer=measure-pick]').textContent; });
const dim = (name, id = 'bay') => FIXTURES[name].pages[0].dimensions.find((d) => d.id === id);
const lengthPt = (m) => Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y);
const panelRows = () => t.page.locator('.measure-row');
const addScale = (n, { active = true } = {}) => ev(async ({ n, active }) => {
  const { createScale } = await import('./js/core/model.js');
  const { store } = window.__app;
  store.commit(store.activeDocId, 'Add scale', (d) => {
    const page = d.pages[store.activePageIndex];
    const s = createScale({ name: `Scale ${page.scales.length + 1}`, n, method: 'ratio' });
    page.scales.push(s);
    if (active) page.activeScaleId = s.id;
  });
}, { n, active });
/** Puts a finished measurement straight into the store. */
const addMeasure = (a, b) => ev(async ({ a, b }) => {
  const { createMeasure } = await import('./js/core/model.js');
  const { store } = window.__app;
  const m = createMeasure({ scaleId: store.activePage().activeScaleId, a, b });
  store.commit(store.activeDocId, 'Add measurement', (d) => d.pages[store.activePageIndex].measures.push(m));
  return m.id;
}, { a, b });

// ------------------------------------------------------------------ known distances

describe('measuring the generated dimensions', () => {
  const cases = [
    ['a1-landscape-1-100', 'landscape'],
    ['a4-rotated-90', 'rotated page'],
    ['negative-origin', 'negative origin'],
    ['userunit', 'UserUnit 2'],
  ];
  for (const [name, what] of cases) {
    for (const mode of ['fit', 'route']) {
      test(`${what}, view "${mode}": two clicks give the printed distance`, async () => {
        await openFixtures(t, name);
        const d = dim(name);
        await setScale(d.n);
        await viewModes[mode]([d.a, d.b]);
        await press('m');
        assert.equal((await state()).tool, 'measure');
        await click(d.a);
        await click(d.b);
        const [m] = await measures();
        assert.equal((await measures()).length, 1);
        const scale = (await state()).viewport.scale;
        // each end is within about a pixel and a half of where it was clicked
        const allowanceMm = (2 * 1.5 / scale) * (25.4 / 72) * d.n;
        const mm = lengthPt(m) * (25.4 / 72) * d.n;
        assert.ok(Math.abs(mm - d.realMm) <= allowanceMm + 1, `${mm.toFixed(0)} mm against ${d.realMm} mm (allowed ${allowanceMm.toFixed(0)})`);
        assert.equal(m.scaleId, (await state()).page.activeScaleId);
        const label = (await layerLabels())[0];
        assert.match(label, /^M1 · [\d.,]+ m$/);
        const metres = Number(/([\d,]+\.\d+) m/.exec(label)[1].replace(',', ''));
        assert.ok(Math.abs(metres * 1000 - mm) <= 6, `label ${label}`);
        assert.equal((await state()).tool, 'measure', 'ready for the next one');
        assert.deepEqual(await sel(), { type: 'measure', id: m.id });
        assert.deepEqual(t.problems, []);
      });
    }
  }

  test('with no scale the length reads as paper millimetres, then as metres once a scale is set', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('m');
    await click({ x: 100, y: 100 });
    await move({ x: 700, y: 100 });
    assert.match(await pickText(), /^211\.7 mm, no scale$/);
    await click({ x: 700, y: 100 });
    assert.match((await layerLabels())[0], /^M1 · 211\.7 mm, no scale$/);
    assert.equal((await measures())[0].scaleId, null);
    await setScale(100);
    assert.match((await layerLabels())[0], /^M1 · 21\.17 m$/);
    assert.equal((await measures())[0].scaleId, (await state()).page.activeScaleId, 'the first scale reaches earlier measurements');
  });
});

describe('placing a measurement', () => {
  test('a double-click makes neither a zero-length nor a second measurement, and leaves no stray point', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('m');
    await click({ x: 200, y: 200 });
    await dblclick({ x: 500, y: 200 });
    assert.equal((await measures()).length, 1);
    assert.equal(await ev(() => window.__app.tools.active.ownsHistory()), false, 'no first point is waiting');
    // a double-click as the first point starts one point only
    await dblclick({ x: 200, y: 400 });
    assert.equal((await measures()).length, 1);
    assert.equal(await ev(() => window.__app.tools.active.ownsHistory()), true);
    await click({ x: 500, y: 400 });
    assert.equal((await measures()).length, 2);
  });

  test('a click on the first point again adds nothing', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('m');
    await click({ x: 200, y: 200 });
    await t.page.waitForTimeout(560);
    await click({ x: 200, y: 200 });
    assert.equal((await measures()).length, 0);
    assert.equal(await ev(() => window.__app.tools.active.ownsHistory()), true);
  });

  test('Esc takes back the first point, then leaves the tool', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('m');
    await click({ x: 200, y: 200 });
    assert.match(await t.page.locator('#status-hint').innerText(), /other end/);
    await press('Escape');
    assert.equal((await state()).tool, 'measure');
    assert.equal(await ev(() => window.__app.tools.active.ownsHistory()), false);
    assert.match(await t.page.locator('#status-hint').innerText(), /Click one end/);
    await press('Escape');
    assert.equal((await state()).tool, 'select');
    assert.equal((await measures()).length, 0);
  });

  test('Shift locks the angle to 45 degree steps', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('m');
    await click({ x: 300, y: 300 });
    await t.page.keyboard.down('Shift');
    const c = await at({ x: 560, y: 340 });
    await t.page.mouse.move(c.x, c.y, { steps: 2 });
    await t.page.mouse.click(c.x, c.y);
    await t.page.keyboard.up('Shift');
    const [m] = await measures();
    assert.ok(Math.abs(m.b.y - m.a.y) < 0.01, 'locked to the horizontal');
    assert.ok(m.b.x - m.a.x > 200);
  });

  test('snaps to a drawn corner', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100');
    await ev(() => { window.__app.snap.enabled = true; return window.__app.snap.whenReady(); });
    await viewModes.route([d.dimA, d.dimB]);
    await press('m');
    const c = await at(d.dimA);
    await t.page.mouse.move(c.x + 3, c.y + 2);
    await t.page.mouse.click(c.x + 3, c.y + 2);
    const c2 = await at(d.dimB);
    await t.page.mouse.click(c2.x - 2, c2.y + 3);
    await ev(() => { window.__app.snap.enabled = false; });
    const [m] = await measures();
    assert.ok(Math.hypot(m.a.x - d.dimA.x, m.a.y - d.dimA.y) < 0.2, 'first end on the dimension line end');
    assert.ok(Math.hypot(m.b.x - d.dimB.x, m.b.y - d.dimB.y) < 0.2, 'second end on the dimension line end');
  });

  test('a measurement at the page scale names no scale; one that kept another scale from an older file names it', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await addScale(100);
    await press('m');
    await click({ x: 100, y: 100 });
    await move({ x: 700, y: 100 });
    assert.doesNotMatch(await pickText(), /at 1:/, 'the page scale needs no mention');
    await click({ x: 700, y: 100 });
    // An older file can hold a measurement made at another scale of the page.
    await addScale(50, { active: false });
    await ev(() => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Older measurement', (d) => {
        const page = d.pages[store.activePageIndex];
        page.measures.push({ id: 'old', scaleId: page.scales.at(-1).id, a: { x: 100, y: 300 }, b: { x: 700, y: 300 } });
      });
    });
    assert.deepEqual((await layerLabels()).sort(), ['M1 · 21.17 m', 'M2 · 10.58 m at 1:50']);
    assert.deepEqual(await t.page.locator('.measure-row').evaluateAll((rows) => rows.map((r) => r.textContent)), ['M121.17 m', 'M210.58 m1:50']);
    await press('m');
    await click({ x: 100, y: 500 });
    await click({ x: 700, y: 500 });
    assert.equal((await measures()).at(-1).scaleId, (await state()).page.activeScaleId, 'a new measurement always uses the page scale');
  });
});

describe('undo and redo', () => {
  test('undo past a taken first point into the store forgets that point: redo brings back the measurement', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('m');
    await click({ x: 200, y: 200 });
    await click({ x: 500, y: 200 });
    await click({ x: 200, y: 400 });
    await press('Control+z'); // takes the point back
    await press('Control+z'); // removes the measurement
    assert.equal((await measures()).length, 0);
    await press('Control+y');
    assert.equal((await measures()).length, 1, 'the measurement is back, not the point');
    assert.equal(await ev(() => window.__app.tools.active.ownsHistory()), false);
  });

  test('Delete in the measure tool removes the selected measurement, as one undo step', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('m');
    await click({ x: 200, y: 200 });
    await click({ x: 500, y: 200 });
    assert.equal((await sel()).type, 'measure');
    await press('Delete');
    assert.equal((await measures()).length, 0);
    assert.equal(await undoLabel(), 'Delete measurement');
    await press('Control+z');
    assert.equal((await measures()).length, 1);
  });

  test('while a first point is placed they take it back and put it back; afterwards they act on the measurement', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('m');
    await click({ x: 200, y: 200 });
    await click({ x: 500, y: 200 });
    await click({ x: 200, y: 400 });
    assert.equal(await t.page.locator('#btn-undo').isDisabled(), false);
    await press('Control+z');
    assert.equal((await measures()).length, 1, 'only the first point went');
    assert.equal(await ev(() => window.__app.tools.active.ownsHistory()), false);
    assert.equal(await t.page.locator('#btn-redo').isDisabled(), false);
    await press('Control+y');
    assert.equal(await ev(() => window.__app.tools.active.ownsHistory()), true, 'the first point is back');
    await click({ x: 500, y: 400 });
    assert.equal((await measures()).length, 2);
    assert.equal(await undoLabel(), 'Add measurement');
    await press('Control+z');
    assert.equal((await measures()).length, 1);
    await press('Control+z');
    assert.equal((await measures()).length, 0);
    await press('Control+y');
    await press('Control+y');
    assert.equal((await measures()).length, 2);
  });
});

// ------------------------------------------------------------------ editing

describe('editing a measurement with the select tool', () => {
  const A = { x: 200, y: 300 };
  const B = { x: 600, y: 300 };

  test('clicking the line selects it, and clicking elsewhere clears it', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const id = await addMeasure(A, B);
    await click({ x: 400, y: 300 });
    assert.deepEqual(await sel(), { type: 'measure', id });
    await click({ x: 400, y: 700 });
    assert.equal(await sel(), null);
  });

  test('dragging an end moves it (with Shift locked, snapped) as one undo step', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    const id = await addMeasure(A, B);
    await click({ x: 400, y: 300 });
    const from = await at(B);
    const to = await at({ x: 700, y: 380 });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await t.page.mouse.move(to.x, to.y, { steps: 4 });
    // the label follows the drag live, before anything is committed
    assert.match((await layerLabels())[0], /^M1 · /);
    assert.equal(await undoLabel(), 'Add measurement', 'nothing committed during the drag');
    await t.page.mouse.up();
    const [m] = await measures();
    assert.equal(m.id, id);
    assert.deepEqual(m.a, A, 'the other end did not move');
    const scale = (await state()).viewport.scale;
    assert.ok(Math.hypot(m.b.x - 700, m.b.y - 380) < 1.5 / scale + 0.2);
    assert.equal(await undoLabel(), 'Move measurement end');
    await press('Control+z');
    assert.deepEqual((await measures())[0].b, B, 'one undo puts it back exactly');
    assert.equal(await undoLabel(), 'Add measurement');
    await press('Control+y');
    assert.ok((await measures())[0].b.x > 650);
  });

  test('dragging the first end with Shift keeps the line on a 45 degree step', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await addMeasure(A, B);
    await click({ x: 400, y: 300 });
    const from = await at(A);
    const to = await at({ x: 150, y: 330 });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.keyboard.down('Shift');
    await t.page.mouse.move(to.x, to.y, { steps: 5 });
    await t.page.mouse.up();
    await t.page.keyboard.up('Shift');
    const [m] = await measures();
    assert.ok(Math.abs(m.a.y - m.b.y) < 0.01);
    assert.deepEqual(m.b, B);
  });

  test('a click on an end without moving only selects; an end dropped on the other end is refused', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await addMeasure(A, B);
    await click({ x: 400, y: 300 });
    await click(B);
    assert.equal((await sel()).type, 'measure');
    assert.equal(await undoLabel(), 'Add measurement', 'no edit');
    const from = await at(B);
    const to = await at(A);
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(to.x, to.y, { steps: 6 });
    await t.page.mouse.up();
    assert.deepEqual((await measures())[0].b, B);
    assert.match((await state()).toasts.join(' '), /two different points/);
  });

  test('Delete removes the selected measurement as one undo step', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await addMeasure(A, B);
    await addMeasure({ x: 200, y: 500 }, { x: 600, y: 500 });
    await click({ x: 400, y: 300 });
    await press('Delete');
    assert.equal((await measures()).length, 1);
    assert.equal((await measures())[0].a.y, 500);
    assert.equal(await undoLabel(), 'Delete measurement');
    assert.equal(await sel(), null);
    await press('Control+z');
    assert.equal((await measures()).length, 2);
  });

  test('a measurement ending exactly on a selected route end: the end still belongs to the route, so tracing can carry on from it', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const id = await addRoute([{ x: 200, y: 300 }, { x: 600, y: 300 }], { name: 'Under' });
    await addMeasure({ x: 600, y: 300 }, { x: 800, y: 300 });
    await ev((id) => window.__app.store.setSelection({ type: 'route', id }), id);
    await dblclick({ x: 600, y: 300 });
    assert.equal((await state()).tool, 'trace');
    assert.equal(await ev(() => window.__app.tools.active.hasUnsavedWork === undefined), false);
  });

  test('a route and a measurement on top of each other: the thin measurement line is the one a click picks', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await addRoute([{ x: 200, y: 300 }, { x: 600, y: 300 }], { name: 'Under' });
    const id = await addMeasure({ x: 200, y: 304 }, { x: 600, y: 304 });
    await click({ x: 400, y: 304 });
    assert.deepEqual(await sel(), { type: 'measure', id });
    await click({ x: 400, y: 296 });
    assert.equal((await sel()).type, 'route');
  });
});

// ------------------------------------------------------------------ the list

describe('the Measurements list', () => {
  test('rows are numbered like the drawing, select, zoom, delete and clear with an undo toast', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push(await addMeasure({ x: 100, y: 100 + i * 200 }, { x: 100 + (i + 1) * 300, y: 100 + i * 200 }));
    assert.deepEqual(await t.page.locator('.measure-row .measure-name').allInnerTexts(), ['M1', 'M2', 'M3']);
    assert.deepEqual((await layerLabels()).sort(), ['M1 · 10.58 m', 'M2 · 21.17 m', 'M3 · 31.75 m']);
    assert.match(await t.page.locator('.measure-note').innerText(), /Not part of route totals/);
    await panelRows().nth(1).click();
    assert.deepEqual(await sel(), { type: 'measure', id: ids[1] });
    assert.equal(await panelRows().nth(1).getAttribute('aria-current'), 'true');
    assert.ok((await layerLabels()).some((l) => l.startsWith('M2')));
    const before = (await state()).viewport.scale;
    await panelRows().nth(2).dblclick();
    assert.ok((await state()).viewport.scale > before * 1.5, 'zoomed to the measurement');
    // delete from the list renumbers
    await panelRows().nth(0).getByRole('button').click();
    assert.deepEqual(await t.page.locator('.measure-row .measure-name').allInnerTexts(), ['M1', 'M2']);
    // clear all
    await t.page.getByRole('button', { name: 'Clear all' }).click();
    assert.equal((await measures()).length, 0);
    assert.equal(await t.page.locator('#panel-measurements').evaluate((n) => n.children.length), 0);
    assert.match((await state()).toasts.join(' '), /Cleared 2 measurements/);
    await t.page.locator('#toasts .toast-action').click();
    assert.equal((await measures()).length, 2);
  });

  test('measurements are not in any route result', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await addRoute([{ x: 100, y: 100 }, { x: 500, y: 100 }]);
    await addMeasure({ x: 100, y: 300 }, { x: 900, y: 300 });
    const table = await t.page.evaluate(async () => {
      const { routesTableText } = await import('./js/core/results.js');
      return routesTableText(window.__app.store.activePage());
    });
    const lines = table.split('\n');
    assert.equal(lines.length, 3, 'a header, the route and its total');
    assert.equal(lines[2].split('\t')[1], lines[1].split('\t')[1], 'the total is the route alone: the measurement is not in it');
  });

  test('the clear toast closes itself when something else has happened since, so Undo cannot undo the wrong thing', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await addMeasure({ x: 100, y: 100 }, { x: 300, y: 100 });
    await t.page.getByRole('button', { name: 'Clear all' }).click();
    await addMeasure({ x: 100, y: 500 }, { x: 300, y: 500 });
    assert.equal(await t.page.locator('#toasts .toast-action').count(), 0, 'the toast has closed itself');
    assert.equal((await measures()).length, 1, 'the later measurement was not undone');
  });
});

// ------------------------------------------------------------------ route results and copying

describe('route results', () => {
  const P = [{ x: 200, y: 200 }, { x: 600, y: 200 }, { x: 600, y: 500 }, { x: 900, y: 650 }];
  const details = () => t.page.locator('#panel-details');
  // Copying is asynchronous: wait for the "Copied" toast, then read what is on the clipboard.
  const copied = async () => {
    await t.page.waitForFunction(() => [...document.querySelectorAll('#toasts .toast')].some((n) => /^Copied/.test(n.textContent)));
    await ev(() => document.getElementById('toasts').replaceChildren());
  };
  const readClipboard = async () => {
    await copied();
    return ev(() => navigator.clipboard.readText());
  };

  async function routeWithFittings() {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    const id = await addRoute(P, {
      markers: [{ id: 'm1', kind: 'tee', pointId: 'q0', t: 0.5 }, { id: 'm2', kind: 'valve', pointId: 'q1', t: 0.5 }, { id: 'm3', kind: 'tee', pointId: 'q1', t: 0.8 }],
    });
    await ev((id) => window.__app.store.setSelection({ type: 'route', id }), id);
    return id;
  }

  test('the selected route shows its length big, its fittings and scale', async () => {
    await routeWithFittings();
    const text = await details().innerText();
    const length = await t.page.locator('.rd-big').innerText();
    assert.match(length, /^\d[\d,]*\.\d\d m$/);
    const fromApp = await ev(async () => {
      const { routeSummary } = await import('./js/core/totals.js');
      const { store } = window.__app;
      return routeSummary(store.activePage(), store.activePage().routes[0]);
    });
    assert.equal(Number(length.replace(/[ ,m]/g, '')), Math.round(fromApp.metres * 100) / 100);
    assert.deepEqual(await t.page.locator('.rd-count').evaluateAll((cells) => cells.map((c) => c.textContent)), ['190° elbows', '145° elbows', '2Tees (straight)', '0Tees (branch)']);
    assert.doesNotMatch(text, /straight run/);
    assert.equal(await t.page.locator('.rd-meta').count(), 0, 'a route at the page scale shows no scale chip or note');
    assert.equal(await t.page.locator('.rd-head .route-scale-chip').count(), 0);
    assert.ok(parseFloat(await t.page.locator('.rd-big').evaluate((n) => getComputedStyle(n).fontSize)) >= 24);
  });

  test('Copy puts tab separated text on the clipboard and says so', async () => {
    await routeWithFittings();
    await details().getByRole('button', { name: 'Copy', exact: true }).click();
    const text = await readClipboard();
    const rows = text.split('\n').map((r) => r.split('\t'));
    assert.deepEqual(rows[0], ['Item', 'Value', 'Unit']);
    assert.ok(rows.every((r) => r.length === 3));
    const by = Object.fromEntries(rows.slice(1).map((r) => [r[0], r.slice(1)]));
    assert.equal(by.Route[0], 'Route 1');
    assert.equal(by.Length[1], 'm');
    assert.match(by.Length[0], /^\d+\.\d\d$/);
    assert.equal(by.Length[0], (await t.page.locator('.rd-big').innerText()).replace(/[ ,m]/g, ''));
    assert.deepEqual([by['90° elbows'][0], by['45° elbows'][0], by['Tees (straight)'][0], by['Tees (branch)'][0]], ['1', '1', '2', '0']);
    assert.ok(rows.some((r) => r[0] === 'Segment 1' && r[2] === 'm') && !rows.some((r) => r[0] === 'Straight runs'));
    assert.equal(by['Scale 1:N'][0], '100');
  });

  test('Copy all routes gives a table of the page, and routes with no scale are labelled', async () => {
    await routeWithFittings();
    await ev(async () => {
      const { createRoute, createRoutePt } = await import('./js/core/model.js');
      const { store } = window.__app;
      const r = createRoute({ name: 'Drain 2', color: '#ff6a00', scaleId: null, points: [createRoutePt({ x: 10, y: 10 }), createRoutePt({ x: 82, y: 10 })] });
      store.commit(store.activeDocId, 'Add route', (d) => d.pages[0].routes.push(r));
    });
    await t.page.getByRole('button', { name: 'Copy all routes on this page' }).click();
    const rows = (await readClipboard()).split('\n').map((r) => r.split('\t'));
    assert.deepEqual(rows[0], ['Route', 'Length (m)', 'Paper length (mm)', '90° elbows', '45° elbows', 'Tees (straight)', 'Tees (branch)', 'Scale 1:N']);
    assert.equal(rows.length, 4, 'a header, two routes and a total');
    assert.deepEqual(rows[1].slice(0, 1).concat(rows[1].slice(3)), ['Route 1', '1', '1', '2', '0', '100']);
    assert.deepEqual(rows[2], ['Drain 2', '', '25.4', '0', '0', '0', '0', 'none, paper mm only']);
    assert.equal(rows[3][0], 'TOTAL, 2 routes');
    assert.equal(rows[3][1], rows[1][1], 'the route without a scale is not in the metres');
    assert.deepEqual(rows[3].slice(3, 7), ['1', '1', '2', '0'], 'its fittings are counted');
    assert.match(rows[3][7], /^1 route has no scale and is not in the length/);
  });

  test('a route with no scale shows paper mm and says so', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const id = await addRoute(P);
    await ev((id) => window.__app.store.setSelection({ type: 'route', id }), id);
    assert.match(await t.page.locator('.rd-big').innerText(), /^\d[\d,]*\.\d mm$/);
    assert.match(await details().innerText(), /on paper, no scale/);
    await details().getByRole('button', { name: 'Copy', exact: true }).click();
    assert.match(await readClipboard(), /Length on paper \(no scale\)\t\d+\.\d\tmm/);
  });

  test('with nothing selected the block asks for a selection but still offers Copy all', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await addRoute(P);
    assert.match(await details().innerText(), /Select a route/);
    assert.equal(await details().getByRole('button', { name: 'Copy', exact: true }).count(), 0);
    assert.equal(await t.page.getByRole('button', { name: 'Copy all routes on this page' }).count(), 1);
  });

  test('the block is hidden on a page with no routes', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    assert.equal(await details().isHidden(), true);
  });

  test('the clipboard also gets an HTML table that keeps names as text, with nothing in a name turned into markup', async () => {
    await routeWithFittings();
    await ev(() => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Rename', (d) => { d.pages[0].routes[0].name = '=1+1 <b>x</b> & 3/4'; });
    });
    await details().getByRole('button', { name: 'Copy', exact: true }).click();
    await copied();
    const items = await ev(async () => {
      const out = {};
      for (const item of await navigator.clipboard.read()) for (const type of item.types) out[type] = await (await item.getType(type)).text();
      return out;
    });
    assert.match(items['text/plain'], /^Item\tValue\tUnit\nRoute\t'=1\+1 <b>x<\/b> & 3\/4\t\n/);
    const html = items['text/html'];
    assert.match(html, /<td style="mso-number-format:&quot;\\@&quot;">=1\+1 &lt;b&gt;x&lt;\/b&gt; &amp; 3\/4<\/td>/);
    assert.doesNotMatch(html, /<b>/);
    assert.match(html, /<td>100<\/td>/, 'the scale is a plain number cell');
    assert.match(html, /<td>(\d+\.\d\d)<\/td>/, 'numbers are left for the spreadsheet to read');
  });

  test('without ClipboardItem only the text is copied', async () => {
    await routeWithFittings();
    await ev(() => { window.__realClipboardItem = window.ClipboardItem; window.ClipboardItem = undefined; });
    await details().getByRole('button', { name: 'Copy', exact: true }).click();
    assert.match(await readClipboard(), /^Item\tValue\tUnit\n/);
    await ev(() => { window.ClipboardItem = window.__realClipboardItem; });
  });

  test('Copy straight after renaming a route works at the first click and copies the new name', async () => {
    await routeWithFittings();
    await ev(() => navigator.clipboard.writeText('old contents'));
    await t.page.locator('.route-row .route-action').first().click(); // the pencil
    await t.page.locator('.route-name-input').fill('Renamed riser');
    await details().getByRole('button', { name: 'Copy', exact: true }).click();
    assert.match(await readClipboard(), /^Item\tValue\tUnit\nRoute\tRenamed riser\t\n/);
  });

  test('after a measurement, or with nothing selected, the last selected route stays shown, marked as such, and not highlighted', async () => {
    const id = await routeWithFittings();
    await addMeasure({ x: 100, y: 800 }, { x: 300, y: 800 });
    await ev(() => window.__app.store.setSelection({ type: 'measure', id: window.__app.store.activePage().measures[0].id }));
    assert.equal(await t.page.locator('.rd-name').innerText(), 'Route 1');
    assert.match(await t.page.locator('.rd-meta').innerText(), /last selected/);
    assert.match(await t.page.locator('.rd-big').innerText(), /m$/);
    assert.equal(await t.page.locator('.route-row.selected').count(), 0);
    assert.equal(await ev(() => window.__app.store.selection.type), 'measure');
    await t.page.getByRole('button', { name: 'Copy', exact: true }).click();
    assert.match(await readClipboard(), /\nRoute\tRoute 1\t\n/);
    await ev(() => window.__app.store.setSelection(null));
    assert.equal(await t.page.locator('.rd-name').innerText(), 'Route 1');
    await ev((id) => window.__app.store.setSelection({ type: 'route', id }), id);
    assert.equal(await t.page.locator('.rd-last').count(), 0, 'no note while it is selected');
    // gone when the route is deleted
    await ev(() => window.__app.store.setSelection(null));
    await ev(() => { const { store } = window.__app; store.commit(store.activeDocId, 'x', (d) => { d.pages[0].routes = []; }); });
    assert.equal(await details().isHidden(), true);
  });

  test('toasts sit over the drawing, clear of the side panel and the zoom buttons', async () => {
    await routeWithFittings();
    await details().getByRole('button', { name: 'Copy', exact: true }).click();
    await t.page.locator('#toasts .toast').first().waitFor();
    const boxes = await t.page.evaluate(() => {
      const r = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
      return { toast: r('#toasts .toast'), panel: r('#panel'), zoom: r('#zoom-controls'), stage: r('#stage') };
    });
    assert.ok(boxes.toast.r <= boxes.panel.l, 'not over the side panel');
    assert.ok(boxes.toast.r <= boxes.zoom.l, 'not over the zoom buttons');
    assert.ok(boxes.toast.l >= boxes.stage.l && boxes.toast.b <= boxes.stage.b, 'inside the drawing area');
  });

  test('when the clipboard refuses, a dialog shows the text, selected', async () => {
    await routeWithFittings();
    await ev(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new DOMException('no', 'NotAllowedError')) } });
    });
    await details().getByRole('button', { name: 'Copy', exact: true }).click();
    const dialog = t.page.getByRole('dialog');
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /did not allow copying/);
    const info = await dialog.locator('textarea').evaluate((box) => ({ value: box.value, selected: box.value.slice(box.selectionStart, box.selectionEnd), focused: document.activeElement === box }));
    assert.match(info.value, /^Item\tValue\tUnit\n/);
    assert.equal(info.selected, info.value);
    assert.equal(info.focused, true);
    assert.equal((await state()).toasts.some((x) => /Copied/.test(x)), false, 'no false "Copied"');
    await t.page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await ev(() => { delete navigator.clipboard; });
  });
});

// ------------------------------------------------------------------ the panel at a small window

describe('the side panel at 1280 x 720', () => {
  test('with a scale, 10 routes and 10 measurements the results stay visible and the panel scrolls', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    for (let i = 0; i < 10; i++) {
      await addRoute([{ x: 100, y: 100 + i * 60 }, { x: 400, y: 100 + i * 60 }, { x: 400, y: 130 + i * 60 }], { markers: i % 2 ? [{ id: `k${i}`, kind: 'tee', pointId: 'q0', t: 0.5 }] : [] });
      await addMeasure({ x: 600, y: 100 + i * 60 }, { x: 800, y: 100 + i * 60 });
    }
    const last = await ev(() => window.__app.store.activePage().routes.at(-1).id);
    await ev((id) => window.__app.store.setSelection({ type: 'route', id }), last);
    await ev(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const layout = await t.page.evaluate(() => {
      const panel = document.getElementById('panel').getBoundingClientRect();
      const scroll = document.getElementById('panel-scroll');
      const details = document.getElementById('panel-details').getBoundingClientRect();
      const copy = document.querySelector('.rd-copy').getBoundingClientRect();
      const selectedRow = document.querySelector('.route-row.selected').getBoundingClientRect();
      const scrollBox = scroll.getBoundingClientRect();
      return {
        panelBottom: panel.bottom, windowHeight: innerHeight, detailsTop: details.top, detailsBottom: details.bottom, detailsHeight: details.height,
        copyInside: copy.top >= details.top && copy.bottom <= details.bottom, scrolls: scroll.scrollHeight > scroll.clientHeight + 50,
        scrollHeight: scroll.clientHeight, horizontal: scroll.scrollWidth > scroll.clientWidth || document.getElementById('panel').scrollWidth > document.getElementById('panel').clientWidth,
        selectedVisible: selectedRow.top >= scrollBox.top - 1 && selectedRow.bottom <= scrollBox.bottom + 1,
      };
    });
    assert.ok(layout.detailsBottom <= layout.windowHeight, 'the results are on screen');
    assert.ok(layout.detailsHeight < 240, `results block is ${layout.detailsHeight}px`);
    assert.equal(layout.copyInside, true);
    assert.equal(layout.scrolls, true, 'the long lists scroll');
    assert.ok(layout.scrollHeight >= 200, `${layout.scrollHeight}px left for the lists`);
    assert.equal(layout.horizontal, false);
    assert.equal(layout.selectedVisible, true, 'the selected route is scrolled into view');
    // a collapsed section gives its room back
    const before = await t.page.locator('#panel-scroll').evaluate((n) => n.scrollHeight);
    await t.page.locator('#h-routes button').click();
    assert.ok((await t.page.locator('#panel-scroll').evaluate((n) => n.scrollHeight)) < before - 200);
    assert.equal(await t.page.locator('#h-routes button').getAttribute('aria-expanded'), 'false');
    await t.page.locator('#h-routes button').click();
    // selecting a measurement opens a collapsed Measurements section
    await t.page.locator('#h-measurements button').click();
    assert.equal(await t.page.locator('#h-measurements button').getAttribute('aria-expanded'), 'false');
    await ev(() => window.__app.store.setSelection({ type: 'measure', id: window.__app.store.activePage().measures[0].id }));
    assert.equal(await t.page.locator('#h-measurements button').getAttribute('aria-expanded'), 'true');
    assert.deepEqual(t.problems, []);
  });
});

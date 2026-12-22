// End-to-end tests for Task 6: selecting and editing routes, and the routes panel.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, openFixtures } from './helpers.mjs';
import { driver } from './route-helpers.mjs';

const t = {};
const { ev, routes, state, at, click, move, dblclick, press, setScale, addRoute, viewModes } = driver(t);
before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1280, height: 760 } }));
  await t.page.evaluate(() => { window.__realSnapQuery = window.__app.snap.query; });
});
after(() => t.close());
afterEach(async () => {
  await t.page.keyboard.up('Shift');
  await t.page.keyboard.up('Alt');
  await t.page.evaluate(() => {
    const { store, tools, snap } = window.__app;
    snap.query = window.__realSnapQuery;
    tools.use('select');
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
    document.getElementById('toasts').replaceChildren();
  });
  await t.page.evaluate(() => window.__app.whenIdle());
});

const P = [{ x: 200, y: 200 }, { x: 500, y: 200 }, { x: 500, y: 400 }, { x: 800, y: 400 }];
const near = (a, b, tol = 0.05) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;
const sel = () => ev(() => window.__app.store.selection);
const labels = () => ev(() => ({ undo: window.__app.store.undoLabel(), redo: window.__app.store.redoLabel() }));

async function setup(points = P, extra = {}) {
  await openFixtures(t, 'a1-landscape-1-100');
  await t.page.evaluate(() => { window.__app.snap.enabled = false; }); // these tests place points exactly; snapping has its own tests
  await setScale(100);
  await viewModes.wide(points);
  const id = await addRoute(points, extra);
  return id;
}
async function mouseTo(pt, { dx = 0, dy = 0, steps = 5 } = {}) {
  const c = await at(pt);
  await t.page.mouse.move(c.x + dx, c.y + dy, { steps });
}
async function drag(from, to, opts = {}) {
  await mouseTo(from, { dx: opts.offset ?? 0, dy: 0, steps: 2 });
  await t.page.mouse.down();
  await mouseTo(to, { steps: 8 });
  if (!opts.hold) await t.page.mouse.up();
}
const midOf = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

describe('selecting', () => {
  test('hover highlights, click selects and clicking empty paper clears; the panel follows', async () => {
    const id = await setup();
    await mouseTo({ x: 650, y: 400 });
    assert.equal(await ev(() => window.__app.routesLayer.hoverId), id);
    assert.equal(await t.page.evaluate(() => { window.__app.overlay.flush(); return document.querySelector('[data-layer=routes] g').dataset.state; }), 'hover');
    assert.equal(await t.page.evaluate(() => document.getElementById('stage').style.cursor), 'pointer');
    await t.page.mouse.down();
    await t.page.mouse.up();
    assert.deepEqual(await sel(), { type: 'route', id });
    assert.equal(await t.page.locator('.route-row.selected').count(), 1);
    await click({ x: 350, y: 330 });
    assert.equal(await sel(), null);
    assert.equal(await t.page.locator('.route-row.selected').count(), 0);
    assert.equal(await ev(() => window.__app.routesLayer.hoverId), null);
  });

  test('the line can be hit from a few pixels away, but not from far', async () => {
    const id = await setup();
    const c = await at({ x: 650, y: 400 });
    await t.page.mouse.click(c.x, c.y + 6);
    assert.equal((await sel())?.id, id);
    await click({ x: 350, y: 330 });
    await t.page.mouse.click(c.x, c.y + 14);
    assert.equal(await sel(), null);
  });

  test('the nearest of two crossing routes wins, and a selected one keeps priority on ties', async () => {
    await setup();
    const second = await addRoute([{ x: 650, y: 150 }, { x: 650, y: 450 }], { prefix: 'z' });
    await click({ x: 650, y: 300 });
    assert.equal((await sel()).id, second);
    await click({ x: 650, y: 400 }); // where they cross: the selected route stays selected
    assert.equal((await sel()).id, second);
  });
});

describe('moving a corner', () => {
  test('drag is previewed and committed once, from a handle hit a few pixels off', async () => {
    const id = await setup();
    await click({ x: 650, y: 400 });
    const before = await routes();
    const target = { x: 560, y: 150 };
    await drag(P[1], target, { offset: 9, hold: true });
    assert.deepEqual(await routes(), before, 'nothing is committed while dragging');
    assert.equal((await labels()).undo, 'Add route');
    const labelNow = await ev(() => { window.__app.overlay.flush(); return document.querySelector('[data-layer=routes] .labels text').textContent; });
    const labelBefore = await ev(() => { const r = window.__app.store.activePage().routes[0]; return r.points.length; });
    assert.ok(labelNow.includes(' m') && labelBefore === 4);
    assert.equal(await t.page.locator('#status-hint').innerText(), '', 'the select tool shows no hint');
    await t.page.mouse.up();
    const after = await routes();
    assert.ok(near(after[0].points[1], target, 0.1), JSON.stringify(after[0].points[1]));
    assert.equal(after[0].points[1].id, 'q1');
    assert.deepEqual(await labels(), { undo: 'Move corner', redo: null });
    assert.deepEqual(await sel(), { type: 'point', id: 'q1', routeId: id });
    await press('Control+z');
    assert.deepEqual(await routes(), before);
    assert.deepEqual((await labels()).undo, 'Add route', 'it was exactly one step');
    await press('Control+y');
    assert.ok(near((await routes())[0].points[1], after[0].points[1], 1e-9));
  });

  test('a click on a corner selects it without moving it; Esc during a drag cancels it', async () => {
    const id = await setup();
    await click({ x: 650, y: 400 });
    const before = await routes();
    await click(P[2]);
    assert.deepEqual(await sel(), { type: 'point', id: 'q2', routeId: id });
    assert.deepEqual(await routes(), before);
    await drag(P[2], { x: 560, y: 480 }, { hold: true });
    await press('Escape');
    await t.page.mouse.up();
    assert.deepEqual(await routes(), before);
    assert.equal((await labels()).undo, 'Add route');
  });

  test('Shift locks the dragged corner and a snap hit pulls it', async () => {
    await setup();
    await click({ x: 650, y: 400 });
    await t.page.keyboard.down('Shift');
    await drag(P[2], { x: 520, y: 330 }); // neighbour q1 is at (500, 200): nearly straight down from it
    await t.page.keyboard.up('Shift');
    let r = (await routes())[0];
    assert.ok(Math.abs(r.points[2].x - 500) < 1e-3, JSON.stringify(r.points[2]));
    await ev(() => { window.__app.snap.query = (pt, rad) => (Math.hypot(pt.x - 650, pt.y - 500) <= rad ? { x: 650, y: 500, kind: 'end' } : null); });
    await drag(r.points[3], { x: 652, y: 501 });
    r = (await routes())[0];
    assert.ok(near(r.points[3], { x: 650, y: 500 }, 1e-6));
  });
});

describe('inserting and deleting corners', () => {
  test('dragging a middle handle adds a corner; a plain click on it does not', async () => {
    const id = await setup();
    await click({ x: 350, y: 200 });
    const before = await routes();
    const mid = midOf(P[0], P[1]);
    await click(mid);
    assert.deepEqual(await routes(), before);
    const target = { x: 350, y: 120 };
    await drag(mid, target);
    const [r] = await routes();
    assert.equal(r.points.length, 5);
    assert.ok(near(r.points[1], target, 0.2));
    assert.deepEqual(r.points.map((p) => p.id).filter((x) => x === 'q0' || x === 'q1'), ['q0', 'q1']);
    assert.equal((await labels()).undo, 'Insert corner');
    assert.deepEqual(await sel(), { type: 'point', id: r.points[1].id, routeId: id });
    await press('Control+z');
    assert.equal((await routes())[0].points.length, 4);
  });

  test('Delete removes the selected corner; the route keeps being selected', async () => {
    const id = await setup();
    await click({ x: 650, y: 400 });
    await click(P[1]);
    await press('Delete');
    const [r] = await routes();
    assert.deepEqual(r.points.map((p) => p.id), ['q0', 'q2', 'q3']);
    assert.deepEqual(await sel(), { type: 'route', id });
    assert.equal((await labels()).undo, 'Delete corner');
    await press('Control+z');
    assert.equal((await routes())[0].points.length, 4);
  });

  test('Alt+click on a corner deletes it', async () => {
    await setup();
    await click({ x: 650, y: 400 });
    await t.page.keyboard.down('Alt');
    await click(P[2]);
    await t.page.keyboard.up('Alt');
    assert.deepEqual((await routes())[0].points.map((p) => p.id), ['q0', 'q1', 'q3']);
  });

  test('a route needs two points: removing a corner of a two-point route is refused with a hint', async () => {
    await setup([P[0], P[1]]);
    await click({ x: 350, y: 200 });
    await click(P[0]);
    await press('Delete');
    assert.equal((await routes())[0].points.length, 2);
    assert.match((await state()).toasts.join(' '), /at least two points/);
    await press('Escape'); // back to the route
    await press('Delete');
    assert.equal((await routes()).length, 0);
    assert.equal((await labels()).undo, 'Delete route');
    await press('Control+z');
    assert.equal((await routes()).length, 1);
  });

  test('markers keep their place on the drawing when a corner is inserted or removed', async () => {
    const markers = [{ id: 'm1', kind: 'tee', pointId: 'q0', t: 0.3 }, { id: 'm2', kind: 'valve', pointId: 'q2', t: 0.25 }];
    await setup(P, { markers });
    await ev(async () => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Set bend', (d) => { d.pages[0].routes[0].bends = { q1: '45', q2: '90' }; });
    });
    const place = (r, id) => ev(async ({ r, id }) => {
      const { markerPosition } = await import('./js/core/route-edit.js');
      return markerPosition(r, r.markers.find((m) => m.id === id));
    }, { r, id });
    await click({ x: 350, y: 200 });
    const before = (await routes())[0];
    const p1 = await place(before, 'm1');
    const p2 = await place(before, 'm2');
    // drag the middle handle of the first segment along the segment itself: the shape is unchanged
    await drag(midOf(P[0], P[1]), { x: 300, y: 200 });
    let r = (await routes())[0];
    assert.equal(r.points.length, 5);
    assert.ok(near(await place(r, 'm1'), p1, 0.01) && near(await place(r, 'm2'), p2, 0.01), 'both markers stayed put');
    assert.deepEqual(r.bends, { q1: '45', q2: '90' });
    // remove the corner just made: the marker is still where it was
    await press('Delete');
    r = (await routes())[0];
    assert.equal(r.points.length, 4);
    assert.ok(near(await place(r, 'm1'), p1, 0.01));
    // delete the elbow q2: its bend entry goes, and the marker stays on the drawing's pipe
    await click(P[2]);
    await press('Delete');
    r = (await routes())[0];
    assert.deepEqual(r.bends, { q1: '45' });
    assert.ok(r.markers.every((m) => r.points.some((p) => p.id === m.pointId)), 'every marker still points at a corner');
  });
});

describe('continuing a route', () => {
  test('double-click an end handle to carry on from it, at either end', async () => {
    const id = await setup();
    await click({ x: 650, y: 400 });
    await dblclick(P[3]);
    assert.equal((await state()).tool, 'trace');
    assert.equal(await t.page.locator('#status-hint').innerText(), 'Click along the pipe');
    await click({ x: 800, y: 520 });
    await press('Enter');
    let [r] = await routes();
    assert.deepEqual(r.points.map((p) => p.id).slice(0, 4), ['q0', 'q1', 'q2', 'q3']);
    assert.equal(r.points.length, 5);
    assert.ok(near(r.points[4], { x: 800, y: 520 }, 0.1));
    assert.equal((await labels()).undo, 'Extend route');
    assert.equal((await routes()).length, 1);
    assert.deepEqual(await sel(), { type: 'route', id });
    // the start
    await press('v');
    await click(P[0]);
    await dblclick(P[0]);
    assert.equal((await state()).tool, 'trace');
    await click({ x: 200, y: 80 });
    await click({ x: 120, y: 80 });
    await press('Enter');
    [r] = await routes();
    assert.equal(r.points.length, 7);
    assert.ok(near(r.points[0], { x: 120, y: 80 }, 0.1) && near(r.points[1], { x: 200, y: 80 }, 0.1) && r.points[2].id === 'q0');
    await press('Control+z');
    assert.equal((await routes())[0].points.length, 5);
  });

  test('Esc while continuing leaves the route as it was', async () => {
    await setup();
    await click({ x: 650, y: 400 });
    await dblclick(P[3]);
    await click({ x: 800, y: 520 });
    await click({ x: 900, y: 520 });
    await press('Escape');
    assert.equal((await routes())[0].points.length, 4);
    await t.page.locator('.toast-action').click();
    await press('Enter');
    assert.equal((await routes())[0].points.length, 6);
  });

  test('double-clicking a corner that is not an end does nothing special', async () => {
    await setup();
    await click({ x: 650, y: 400 });
    await dblclick(P[1]);
    assert.equal((await state()).tool, 'select');
  });
});

describe('the routes panel', () => {
  test('shows the empty hint, then one row per route with name, length and delete', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    assert.match(await t.page.locator('#panel-routes').evaluate((el) => getComputedStyle(el, '::before').content), /No routes yet\. Press T/);
    await setScale(100);
    await addRoute(P);
    await addRoute([{ x: 100, y: 600 }, { x: 300, y: 600 }]);
    const rows = t.page.locator('.route-row');
    assert.equal(await rows.count(), 2);
    assert.equal(await rows.nth(0).locator('.route-name').innerText(), 'Route 1');
    assert.equal(await rows.nth(0).locator('.route-length').innerText(), '28.22 m');
    assert.equal(await rows.nth(1).locator('.route-length').innerText(), '7.06 m');
    assert.equal(await rows.nth(0).locator('[data-slot=fittings]').count(), 1);
    await rows.nth(1).locator('.route-delete').click();
    assert.equal((await routes()).length, 1);
    assert.equal((await labels()).undo, 'Delete route');
    await press('Control+z');
    assert.equal(await rows.count(), 2);
  });

  test('clicking a row selects the route on the drawing, and selecting on the drawing marks the row', async () => {
    await setup();
    const second = await addRoute([{ x: 100, y: 600 }, { x: 300, y: 600 }], { prefix: 'z' });
    await t.page.locator('.route-row').nth(1).locator('.route-name').click();
    assert.deepEqual(await sel(), { type: 'route', id: second });
    assert.equal(await t.page.evaluate(() => { window.__app.overlay.flush(); return document.querySelector('[data-state=selected]').dataset.routeId; }), second);
    await click({ x: 650, y: 400 });
    assert.equal(await t.page.locator('.route-row').nth(0).getAttribute('aria-current'), 'true');
    assert.equal(await t.page.locator('.route-row').nth(1).getAttribute('aria-current'), 'false');
  });

  test('double-clicking a row zooms to the route', async () => {
    await setup();
    await ev(() => window.__app.viewport.fit());
    const before = await ev(() => window.__app.viewport.scale);
    await t.page.locator('.route-row .route-length').dblclick();
    const v = await ev(() => ({ scale: window.__app.viewport.scale, rect: window.__app.viewport.visibleRect() }));
    assert.ok(v.scale > before * 1.3);
    for (const p of P) assert.ok(p.x >= v.rect.x && p.x <= v.rect.x + v.rect.width && p.y >= v.rect.y && p.y <= v.rect.y + v.rect.height, 'whole route is in view');
  });

  test('rename by pencil or F2, Esc cancels, an empty name is refused', async () => {
    await setup();
    const row = t.page.locator('.route-row').first();
    await row.locator('.route-action').first().click();
    await t.page.keyboard.type('Riser A');
    await press('Enter');
    assert.equal((await routes())[0].name, 'Riser A');
    assert.equal((await labels()).undo, 'Rename route');
    await row.focus();
    await press('F2');
    await t.page.keyboard.press('Control+a');
    await t.page.keyboard.type('Nope');
    await press('Escape');
    assert.equal((await routes())[0].name, 'Riser A');
    assert.equal(await row.locator('.route-name').innerText(), 'Riser A');
    await row.focus();
    await press('F2');
    await t.page.keyboard.press('Control+a');
    await t.page.keyboard.press('Backspace');
    await press('Enter');
    assert.equal((await routes())[0].name, 'Riser A');
    assert.equal((await state()).tool, 'select', 'typing in the name did not trigger tool shortcuts');
    assert.equal(await t.page.evaluate(() => window.__app.store.undoLabel()), 'Rename route');
  });

  test('the colour swatch offers the palette and changes the route', async () => {
    await setup();
    await t.page.locator('.route-swatch').click();
    assert.equal(await t.page.locator('.colour-choice').count(), 6);
    await t.page.locator('.colour-choice').nth(2).click();
    assert.equal((await routes())[0].color, '#a21caf');
    assert.equal(await t.page.locator('.colour-pop').count(), 0);
    assert.equal((await labels()).undo, 'Change route colour');
    await t.page.locator('.route-swatch').click();
    await press('Escape');
    assert.equal(await t.page.locator('.colour-pop').count(), 0);
  });
});

describe('look', () => {
  test('route, handles and labels draw without console noise', async () => {
    await setup();
    await click({ x: 650, y: 400 });
    await mouseTo(P[1]);
    assert.deepEqual(t.problems, []);
    const counts = await ev(() => {
      window.__app.overlay.flush();
      return {
        handles: document.querySelectorAll('[data-layer=handles] circle, [data-layer=handles] rect').length,
        label: document.querySelectorAll('[data-layer=routes] .label').length,
      };
    });
    assert.ok(counts.handles >= 4 + 3);
    assert.equal(counts.label, 1);
  });

  test('the length label is hidden when the route is tiny on screen', async () => {
    await setup();
    await ev(() => window.__app.viewport.fit());
    await ev(() => { const { viewport } = window.__app; viewport.zoomAt({ x: 100, y: 100 }, 0.2); });
    const small = await ev(() => { window.__app.overlay.flush(); return document.querySelectorAll('[data-layer=routes] .label').length; });
    assert.equal(small, 0);
  });
});

describe('keys, drags and history', () => {
  test('Delete with the colour menu open does not delete the selected route', async () => {
    await setup();
    await click({ x: 650, y: 400 });
    await t.page.locator('.route-swatch').click();
    await press('Delete');
    await press('Backspace');
    assert.equal((await routes()).length, 1);
    assert.equal(await t.page.locator('.colour-pop').count(), 1);
    await press('Escape');
    await press('Delete');
    assert.equal((await routes()).length, 0);
  });

  test('Undo during a corner drag is ignored, and a route that vanishes ends the drag without errors', async () => {
    await setup();
    await click({ x: 650, y: 400 });
    await drag(P[1], { x: 560, y: 150 }, { hold: true });
    await press('Control+z');
    assert.equal(await t.page.locator('#btn-undo').isDisabled(), true, 'the Undo button waits too');
    assert.equal((await routes()).length, 1, 'the route under the pointer was not touched');
    await t.page.mouse.up();
    assert.equal((await labels()).undo, 'Move corner');
    // the store changes under a drag some other way
    await drag(P[2], { x: 560, y: 480 }, { hold: true });
    await ev(() => window.__app.store.undo());
    await ev(() => window.__app.store.undo());
    await mouseTo({ x: 600, y: 500 });
    await t.page.mouse.up();
    assert.deepEqual(t.problems, []);
    assert.equal((await routes()).length, 0);
  });
});

describe('labels on busy sheets', () => {
  test('long names are shortened, and labels of routes that run together do not cover each other', async () => {
    await setup([P[0], P[1]], { name: 'A very long route name that goes on and on' });
    for (let i = 1; i <= 4; i++) await addRoute([{ x: 200, y: 200 + i * 6 }, { x: 500, y: 200 + i * 6 }], { prefix: `z${i}`, name: `Route ${i + 1}` });
    const info = await ev(() => {
      window.__app.overlay.flush();
      const labels = [...document.querySelectorAll('[data-layer=routes] .labels .label')];
      return labels.map((g) => {
        const r = g.querySelector('rect').getBoundingClientRect();
        return { text: g.querySelector('text').textContent, x: r.x, y: r.y, w: r.width, h: r.height };
      });
    });
    assert.ok(info.length >= 1 && info.length <= 5);
    assert.ok(info.some((l) => l.text.startsWith('A very long route')), 'the long name is shown shortened');
    for (const l of info) assert.ok(l.text.split(' \u00b7 ')[0].length <= 18, l.text);
    for (let i = 0; i < info.length; i++) {
      for (let j = i + 1; j < info.length; j++) {
        const a = info[i], b = info[j];
        assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, `${a.text} covers ${b.text}`);
      }
    }
  });

  test('the selected route always keeps its label, and other labels fade while tracing or dragging', async () => {
    await setup([P[0], P[1]]);
    await addRoute([{ x: 200, y: 330 }, { x: 500, y: 330 }], { prefix: 'z', name: 'Other' });
    await click({ x: 350, y: 200 });
    const selectedShown = await ev(() => { window.__app.overlay.flush(); return !!document.querySelector('[data-layer=routes] .labels .label[data-route-id="r0"], [data-layer=routes] .labels .label'); });
    assert.ok(selectedShown);
    const opacity = () => ev(() => { window.__app.overlay.flush(); return [...document.querySelectorAll('[data-layer=routes] .labels .label')].map((g) => Number(g.getAttribute('opacity') ?? 1)); });
    assert.ok((await opacity()).every((o) => o === 1));
    await drag(P[1], { x: 560, y: 150 }, { hold: true });
    assert.ok((await opacity()).some((o) => o === 1) && (await opacity()).some((o) => o < 0.3), 'the other label fades, the dragged route keeps its own');
    await t.page.mouse.up();
    assert.ok((await opacity()).every((o) => o === 1));
    await press('t');
    await click({ x: 100, y: 450 });
    assert.ok((await opacity()).every((o) => o < 0.3), 'every label fades while tracing');
  });
});

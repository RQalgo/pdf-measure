// End-to-end tests for tees and elbow corrections: placing, removing, the select tool, the right-click menu, and the counts in the routes panel.
// Junctions between routes are in junctions.test.mjs.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, openFixtures } from './helpers.mjs';
import { driver, fixtureRoute } from './route-helpers.mjs';

const t = {};
const { ev, routes, at, click, placeTee, move, press, setScale, addRoute, viewModes } = driver(t);
before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1400, height: 800 } }));
});
after(async () => {
  assert.deepEqual(t.problems, [], 'no console errors or failed requests');
  await t.close();
});
afterEach(async () => {
  await t.page.keyboard.up('Shift');
  await t.page.keyboard.up('Alt');
  await t.page.evaluate(() => {
    const { store, tools } = window.__app;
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
const hint = () => t.page.locator('#status-hint').innerText();
const markers = async (i = 0) => (await routes())[i].markers;
const DOUBLE_CLICK_WAIT = 560; // past the tool's double-click window
const useTool = (key) => press(key); // v, t and m only: the tee tool has no key
const fitting = () => t.page.locator('[data-tool=fitting]').click();

/** Where every marker of a route is on the page, read through the app's own maths. */
const positions = (i = 0) => ev(async (i) => {
  const { markerPosition } = await import('./js/core/route-edit.js');
  const route = window.__app.store.activePage().routes[i];
  return route.markers.map((m) => ({ id: m.id, kind: m.kind, ...markerPosition(route, m) }));
}, i);

/** The overlay elements of one kind, as plain data. */
const drawn = (selector) => ev((selector) => {
  window.__app.overlay.flush();
  return [...document.querySelectorAll(selector)].map((n) => ({ ...n.dataset, text: n.textContent }));
}, selector);
const tags = () => drawn('.elbow-tag');
const symbols = () => drawn('[data-layer=fittings] .marker');
const ghosts = () => drawn('[data-layer=fitting] .marker[data-state=ghost]');
const panelText = (routeId) => ev((id) => document.querySelector(`.route-row[data-route-id="${id}"] .route-fittings`).textContent, routeId);

async function setup(points = P, extra = {}, fixture = 'a1-landscape-1-100') {
  await openFixtures(t, fixture);
  await setScale(100);
  await viewModes.wide(points);
  return addRoute(points, extra);
}

const expectedText = ({ d90, d45 }, tees = 0) => [
  d90 && `${d90} × 90°`, d45 && `${d45} × 45°`, tees && `${tees} ${tees === 1 ? 'tee' : 'tees'} (straight)`,
].filter(Boolean).join(' ');

describe('placing, removing and undoing', () => {
  test('the tee button opens the tool, F does nothing; the ghost follows the route and a click places a tee', async () => {
    const id = await setup();
    await press('f');
    assert.equal(await ev(() => window.__app.tools.active.id), 'select', 'F is not a key any more');
    await fitting();
    assert.equal(await ev(() => window.__app.tools.active.id), 'fitting');
    assert.equal(await t.page.locator('.fitting-switch').count(), 0, 'there is no switch: the tool places tees only');
    assert.match(await hint(), /^Click a route$/);
    await move({ x: 350, y: 205 }); // 5 pt off the first segment
    const [ghost] = await ghosts();
    assert.equal(ghost.kind, 'tee');
    assert.equal(ghost.teeKind, 'straight');
    const gs = await ev(() => { const g = document.querySelector('[data-layer=fitting] .marker'); return g.getAttribute('transform'); });
    const want = await at({ x: 350, y: 200 });
    const box = await t.page.locator('#stage').boundingBox();
    const m = /translate\(([\d.]+) ([\d.]+)\)/.exec(gs);
    assert.ok(Math.hypot(Number(m[1]) + box.x - want.x, Number(m[2]) + box.y - want.y) < 0.6, 'ghost sits on the route, not on the pointer');
    await placeTee({ x: 350, y: 205 });
    const list = await markers();
    assert.equal(list.length, 1);
    assert.deepEqual([list[0].kind, list[0].pointId], ['tee', 'q0']);
    assert.ok(Math.abs(list[0].t - 0.5) < 1e-6, String(list[0].t));
    assert.deepEqual(await sel(), { type: 'route', id });
    assert.deepEqual(await labels(), { undo: 'Place tee', redo: null });
    assert.equal((await symbols()).length, 1);
    assert.equal(await panelText(id), '2 \u00d7 90\u00b0 1 tee (straight)');
  });

  test('keys 1 and 2 do nothing: there is one fitting and no valve', async () => {
    await setup();
    await fitting();
    await press('2');
    await press('1');
    await placeTee({ x: 650, y: 400 });
    assert.deepEqual((await markers()).map((m) => m.kind), ['tee']);
    await move({ x: 300, y: 205 });
    assert.match(await hint(), /^Click a route$/);
  });

  test('a click on a corner makes t = 0 on the segment that starts there, and on the ends too', async () => {
    await setup();
    await fitting();
    await placeTee({ x: 500, y: 200 });
    await placeTee({ x: 800, y: 400 });
    await placeTee({ x: 200, y: 200 });
    const list = await markers();
    assert.deepEqual(list.map((m) => [m.pointId, m.t]), [['q1', 0], ['q2', 1], ['q0', 0]]);
    const pos = await positions();
    assert.ok(near(pos[0], { x: 500, y: 200 }, 1e-6));
    assert.ok(near(pos[1], { x: 800, y: 400 }, 1e-6));
  });

  test('a click on a fitting removes it, the ring says so first, and Undo brings it back', async () => {
    const id = await setup();
    await fitting();
    await placeTee({ x: 350, y: 200 });
    await placeTee({ x: 650, y: 400 });
    await move({ x: 352, y: 203 });
    assert.match(await hint(), /^Click to remove$/);
    assert.deepEqual(await ghosts(), [], 'no ghost over an existing fitting');
    await click({ x: 352, y: 203 });
    assert.deepEqual((await markers()).map((m) => m.kind), ['tee']);
    assert.equal((await labels()).undo, 'Remove tee');
    assert.equal(await panelText(id), '2 \u00d7 90\u00b0 1 tee (straight)');
    await press('Control+z');
    assert.equal((await markers()).length, 2);
    await press('Control+y');
    assert.equal((await markers()).length, 1);
    await press('Control+z');
    await press('Control+z');
    assert.equal((await markers()).length, 1, 'undo steps one at a time');
    await press('Control+z');
    assert.equal((await markers()).length, 0);
    assert.equal((await labels()).undo, 'Add route');
  });

  test('clicking away from every route changes nothing and says why', async () => {
    await setup();
    await fitting();
    const before = await routes();
    await click({ x: 350, y: 330 });
    assert.deepEqual(await routes(), before);
    assert.match(await hint(), /^No route here$/);
    assert.equal((await labels()).undo, 'Add route');
    assert.deepEqual(await ghosts(), []);
    await move({ x: 650, y: 400 });
    assert.match(await hint(), /^Click a route$/);
  });

  test('a page with no route gets a different hint, and Esc leaves the tool', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await fitting();
    await click({ x: 350, y: 330 });
    assert.match(await hint(), /^No routes on this page$/);
    await press('Escape');
    assert.equal(await ev(() => window.__app.tools.active.id), 'select');
  });

  test('works at another zoom level and the same place gives the same result', async () => {
    await setup();
    await fitting();
    await placeTee({ x: 420, y: 205 });
    await viewModes.fit();
    await click({ x: 420, y: 205 });
    const second = (await markers())[1];
    assert.equal(second, undefined, 'at low zoom the second click lands on the first fitting and removes it');
    await placeTee({ x: 440, y: 203 });
    await viewModes.route(P);
    const pos = await positions();
    assert.equal(pos.length, 1);
    assert.ok(near(pos[0], { x: 440, y: 200 }, 0.01), JSON.stringify(pos[0]));
  });
});

describe('review fixes', () => {
  const toasts = () => ev(() => [...document.querySelectorAll('#toasts .toast')].map((n) => n.firstChild.textContent));
  const symbolScreen = (markerId) => ev((id) => {
    window.__app.overlay.flush();
    const g = document.querySelector(`[data-layer=fittings] .marker[data-marker-id="${id}"]`);
    const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(g.getAttribute('transform'));
    return { x: Number(m[1]), y: Number(m[2]) };
  }, markerId);
  const trueScreen = (i = 0) => ev(async (i) => {
    const { markerPosition } = await import('./js/core/route-edit.js');
    const { store, viewport } = window.__app;
    const route = store.activePage().routes[i];
    return viewport.toScreen(markerPosition(route, route.markers[0]));
  }, i);

  test('a double-click pins once and removes once; a quick second click elsewhere still places', async () => {
    await setup();
    await fitting();
    const c = await at({ x: 350, y: 200 });
    await t.page.mouse.dblclick(c.x, c.y);
    assert.equal((await markers()).length, 0, 'the second press of the double-click did not place the tee');
    assert.match(await hint(), /^Click the branch side$/, 'the tee is pinned, waiting for its direction');
    await t.page.mouse.move(c.x, c.y + 40, { steps: 3 });
    await t.page.mouse.click(c.x, c.y + 40);
    assert.equal((await markers()).length, 1);
    await t.page.waitForTimeout(DOUBLE_CLICK_WAIT);
    await t.page.mouse.dblclick(c.x, c.y);
    assert.deepEqual(await markers(), [], 'a double-click on a tee removes it and puts nothing in its place');
    await t.page.waitForTimeout(DOUBLE_CLICK_WAIT);
    await t.page.mouse.click(c.x, c.y);
    await t.page.waitForTimeout(250);
    await t.page.mouse.click(c.x, c.y);
    assert.deepEqual(await markers(), [], 'two clicks 250 ms apart in one spot count as one: the tee is still only pinned');
    await t.page.mouse.click(c.x, c.y + 40);
    assert.deepEqual((await markers()).map((m) => m.kind), ['tee']);
    await t.page.waitForTimeout(DOUBLE_CLICK_WAIT);
    await t.page.mouse.click(c.x + 100, c.y);
    await t.page.mouse.click(c.x + 100, c.y - 40);
    assert.equal((await markers()).length, 2, 'two clicks in a row, far enough apart, place at once');
  });

  test('removing by click says so and offers Undo', async () => {
    await setup();
    await fitting();
    await placeTee({ x: 350, y: 200 });
    assert.deepEqual(await toasts(), []);
    await t.page.waitForTimeout(DOUBLE_CLICK_WAIT);
    await click({ x: 350, y: 200 });
    assert.deepEqual(await toasts(), ['Tee removed']);
    assert.equal((await markers()).length, 0);
    await t.page.locator('#toasts .toast-action', { hasText: 'Undo' }).click();
    assert.equal((await markers()).length, 1);
  });

  test('zooming under a still pointer refreshes what a click will do', async () => {
    await setup();
    await fitting();
    await placeTee({ x: 350, y: 200 });
    const tee = await trueScreen();
    const box = await t.page.locator('#stage').boundingBox();
    await t.page.mouse.move(box.x + tee.x + 30, box.y + tee.y, { steps: 3 }); // 30 px along the pipe
    assert.equal((await ghosts()).length, 1);
    await ev((tee) => window.__app.viewport.zoomAt({ x: tee.x + 30, y: tee.y }, 0.3), tee); // zoomed out about the pointer: the tee is now 9 px from it
    assert.deepEqual(await ghosts(), []);
    assert.match(await hint(), /^Click to remove$/);
  });

  test('no elbow tags are drawn, for hovered or selected routes either', async () => {
    await setup();
    await move({ x: 350, y: 200 });
    assert.deepEqual(await tags(), []);
    await click({ x: 350, y: 200 });
    await move({ x: 350, y: 205 });
    assert.deepEqual(await tags(), [], 'selected and hovered');
    await fitting();
    await move({ x: 350, y: 205 });
    assert.deepEqual(await tags(), [], 'in the fitting tool too');
    assert.equal((await routes())[0].bends && Object.keys((await routes())[0].bends).length, 0, 'hovering or clicking a corner changes nothing');
    await click(P[1]);
    assert.deepEqual((await routes())[0].bends, {}, 'a click near a corner is a tee, never a change of elbow');
  });

  test('a click that closes the right-click menu only closes it', async () => {
    await setup();
    await fitting();
    await placeTee({ x: 350, y: 200 });
    await t.page.waitForTimeout(DOUBLE_CLICK_WAIT);
    const corner = await at(P[1]);
    await t.page.mouse.move(corner.x, corner.y, { steps: 3 });
    await t.page.mouse.click(corner.x, corner.y, { button: 'right' });
    assert.equal(await t.page.locator('.elbow-menu').count(), 1);
    await click({ x: 350, y: 200 }); // the menu opens to the right of the corner, so this is clear of it
    assert.equal(await t.page.locator('.elbow-menu').count(), 0);
    assert.equal((await markers()).length, 1, 'the tee under that click is still there');
    assert.equal((await labels()).undo, 'Place tee');
  });

  test('a fitting is never left drawn away from its place: tool switch and page change during a drag', async () => {
    const id = await setup();
    await fitting();
    await placeTee({ x: 350, y: 200 });
    await useTool('v');
    const [tee] = await markers();
    const from = await at({ x: 350, y: 200 });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(from.x + 90, from.y, { steps: 6 });
    await t.page.locator('[data-tool=fitting]').click();
    await t.page.mouse.up();
    const a = await symbolScreen(tee.id);
    const b = await trueScreen();
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.6, `drawn at ${JSON.stringify(a)}, is at ${JSON.stringify(b)}`);
    assert.ok(id);
  });

  test('a page change during a drag clears the preview too', async () => {
    await openFixtures(t, 'mixed-sizes');
    await setScale(100);
    await viewModes.wide(P);
    await addRoute(P);
    await fitting();
    await placeTee({ x: 350, y: 200 });
    await useTool('v');
    const [tee] = await markers();
    const from = await at({ x: 350, y: 200 });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(from.x + 90, from.y, { steps: 6 });
    await ev(() => { const { store } = window.__app; store.setActive(store.activeDocId, 1); });
    await ev(() => { const { store } = window.__app; store.setActive(store.activeDocId, 0); });
    await t.page.mouse.up();
    await viewModes.wide(P);
    const a = await symbolScreen(tee.id);
    const b = await trueScreen();
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.6, `drawn at ${JSON.stringify(a)}, is at ${JSON.stringify(b)}`);
  });

  test('deleting the last corner keeps a fitting on the corner before it, and the toast says fittings', async () => {
    await setup();
    await fitting();
    await placeTee({ x: 500, y: 400 }); // the corner before the last one
    await t.page.waitForTimeout(DOUBLE_CLICK_WAIT);
    await placeTee({ x: 650, y: 400 }); // on the last segment: goes with that end
    await useTool('v');
    assert.deepEqual((await markers()).map((m) => [m.kind, m.pointId, Math.round(m.t * 1000) / 1000]), [['tee', 'q2', 0], ['tee', 'q2', 0.5]]);
    await click({ x: 450, y: 200 });
    await click(P[3]);
    await press('Delete');
    assert.deepEqual((await markers()).map((m) => [m.kind, m.pointId, m.t]), [['tee', 'q1', 1]]);
    assert.deepEqual(await toasts(), ['A fitting was removed with that end of the route.']);
  });

  test('fittings of a route that is tiny on screen are hidden and take no clicks; placing says to zoom in', async () => {
    const small = [{ x: 300, y: 300 }, { x: 700, y: 300 }, { x: 700, y: 310 }];
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await viewModes.route(small);
    await addRoute(small);
    await fitting();
    await placeTee({ x: 500, y: 300 });
    assert.equal((await markers()).length, 1);
    await ev(() => { const { viewport } = window.__app; for (let i = 0; i < 6; i++) viewport.zoomAt({ x: 600, y: 300 }, 0.5); });
    const len = await ev(() => { const { store, viewport } = window.__app; const p = store.activePage().routes[0].points.map((q) => viewport.toScreen(q)); return Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y) + Math.hypot(p[2].x - p[1].x, p[2].y - p[1].y); });
    assert.ok(len < 48 && len > 22, `route is ${len} px`); // tiny, but the tee is still more than 10 px from every corner
    assert.deepEqual(await symbols(), []);
    await t.page.waitForTimeout(DOUBLE_CLICK_WAIT);
    await click({ x: 500, y: 300 }); // where the tee is
    assert.equal((await markers()).length, 1, 'no removal');
    assert.match(await hint(), /^Zoom in to place tees$/);
    await t.page.waitForTimeout(DOUBLE_CLICK_WAIT);
    await click({ x: 600, y: 300 });
    assert.equal((await markers()).length, 1, 'no placing');
    assert.deepEqual(await ghosts(), []);
    await press('v');
    await click({ x: 500, y: 300 });
    assert.deepEqual((await sel())?.type, 'route', 'the select tool gets the route, not the hidden tee');
  });

});

describe('a rotated page', () => {
  test('placing on the route, dragging and counting work in page space at two zoom levels', async () => {
    const truth = fixtureRoute('a4-rotated-90');
    await openFixtures(t, 'a4-rotated-90');
    await setScale(truth.n);
    const id = await addRoute(truth.points);
    await fitting();
    const [a, b, c] = truth.points;
    for (const mode of ['fit', 'route']) {
      await viewModes[mode](truth.points);
      await placeTee({ x: (a.x + b.x) / 2 + 2, y: (a.y + b.y) / 2 });
      const [tee] = await positions();
      assert.ok(near(tee, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, mode === 'fit' ? 2 : 0.5), `${mode}: ${JSON.stringify(tee)}`);
      await press('Control+z');
    }
    await placeTee({ x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 });
    await t.page.waitForTimeout(DOUBLE_CLICK_WAIT);
    await placeTee({ x: b.x, y: b.y });
    const list = await markers();
    assert.deepEqual(list.map((m) => [m.kind, m.pointId, m.t]), [['tee', 'q1', list[0].t], ['tee', 'q1', 0]]);
    assert.equal(await panelText(id), '1 tee (straight) 1 tee (branch)', 'the one on the corner replaces the elbow');
    await press('v');
    await click({ x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 });
    const from = await at({ x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 });
    const to = await at({ x: c.x - 30, y: c.y });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(to.x, to.y, { steps: 6 });
    await t.page.mouse.up();
    const [moved] = await positions();
    assert.ok(near(moved, { x: c.x - 30, y: c.y }, 0.5), JSON.stringify(moved));
  });
});

describe('the select tool', () => {
  async function withTee() {
    const id = await setup();
    await fitting();
    await placeTee({ x: 350, y: 200 });
    await t.page.waitForTimeout(DOUBLE_CLICK_WAIT);
    await placeTee({ x: 650, y: 400 });
    await useTool('v');
    return id;
  }

  test('click selects a fitting, drag slides it along its route round a corner, one undo step', async () => {
    const id = await withTee();
    const [tee] = await markers();
    await click({ x: 350, y: 200 });
    assert.deepEqual(await sel(), { type: 'marker', id: tee.id, routeId: id });
    assert.equal((await symbols()).find((s) => s.markerId === tee.id) !== undefined, true);
    assert.equal(await t.page.locator('.route-row.selected').count(), 1);
    assert.equal(await hint(), '', 'the select tool shows no hint');
    const from = await at({ x: 350, y: 200 });
    const to = await at({ x: 505, y: 300 });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(to.x, to.y, { steps: 10 });
    assert.equal((await markers())[0].pointId, 'q0', 'nothing is committed while dragging');
    assert.equal((await labels()).undo, 'Place tee');
    await t.page.mouse.up();
    const moved = (await markers())[0];
    assert.deepEqual([moved.id, moved.pointId], [tee.id, 'q1']);
    assert.ok(Math.abs(moved.t - 0.5) < 1e-6, String(moved.t));
    assert.deepEqual(await labels(), { undo: 'Move tee', redo: null });
    assert.deepEqual(await sel(), { type: 'marker', id: tee.id, routeId: id });
    await press('Control+z');
    assert.equal((await markers())[0].pointId, 'q0');
    assert.ok(Math.abs((await markers())[0].t - 0.5) < 1e-6);
    assert.equal((await labels()).undo, 'Place tee', 'exactly one step');
    await press('Control+y');
    assert.equal((await markers())[0].pointId, 'q1');
  });

  test('dragging near a corner takes the corner (t = 0) and the pointer can leave the route', async () => {
    await withTee();
    const from = await at({ x: 350, y: 200 });
    const to = await at({ x: 506, y: 190 });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(to.x, to.y, { steps: 6 });
    await t.page.mouse.up();
    const m = (await markers())[0];
    assert.deepEqual([m.pointId, m.t], ['q1', 0]);
  });

  test('Delete removes the selected fitting, Esc steps back to the route, and the panel follows', async () => {
    const id = await withTee();
    await click({ x: 650, y: 400 });
    assert.equal((await sel()).type, 'marker');
    await press('Escape');
    assert.deepEqual(await sel(), { type: 'route', id });
    await click({ x: 650, y: 400 });
    await press('Delete');
    assert.deepEqual((await markers()).map((m) => m.kind), ['tee']);
    assert.equal((await labels()).undo, 'Remove tee');
    assert.equal(await sel(), null);
    assert.equal(await panelText(id), '2 \u00d7 90\u00b0 1 tee (straight)');
    await press('Control+z');
    assert.equal(await panelText(id), '2 \u00d7 90\u00b0 2 tees (straight)');
  });

  test('a fitting in the middle of a segment covers the + handle and wins the click; elsewhere the handle still adds a corner', async () => {
    const id = await setup();
    await fitting();
    await placeTee({ x: 350, y: 200 }); // exactly the middle of the first segment
    await useTool('v');
    await click({ x: 450, y: 200 });
    assert.deepEqual(await sel(), { type: 'route', id });
    await click({ x: 350, y: 200 });
    assert.equal((await sel()).type, 'marker');
    const c = await at({ x: 350, y: 200 });
    await t.page.mouse.move(c.x, c.y);
    await t.page.mouse.down();
    await t.page.mouse.move(c.x + 60, c.y, { steps: 6 });
    await t.page.mouse.up();
    assert.equal((await routes())[0].points.length, 4, 'dragging the fitting added no corner');
    assert.equal((await labels()).undo, 'Move tee');
    const mid = await at({ x: 650, y: 400 }); // the + handle of the last segment is free
    await click({ x: 450, y: 200 });
    await t.page.mouse.move(mid.x, mid.y);
    await t.page.mouse.down();
    await t.page.mouse.move(mid.x, mid.y + 40, { steps: 6 });
    await t.page.mouse.up();
    assert.equal((await routes())[0].points.length, 5);
  });

  test('a fitting sitting on a corner still lets the corner be dragged from its centre', async () => {
    const id = await setup();
    await fitting();
    await placeTee({ x: 500, y: 200 });
    await useTool('v');
    await click({ x: 650, y: 400 }); // select the route so its handles show
    assert.equal((await sel()).id, id);
    const from = await at({ x: 500, y: 200 });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(from.x + 40, from.y - 40, { steps: 6 });
    await t.page.mouse.up();
    const r = (await routes())[0];
    assert.ok(r.points[1].x > 520 && r.points[1].y < 170, JSON.stringify(r.points[1]));
    assert.equal((await labels()).undo, 'Move corner');
    const pos = (await positions())[0];
    assert.ok(near(pos, r.points[1], 1e-6), 'the fitting stays on its corner');
  });
});

describe('editing the route keeps fittings on the pipe', () => {
  test('inserting and deleting corners leave fittings where they were drawn', async () => {
    const id = await setup();
    await fitting();
    await placeTee({ x: 350, y: 200 });
    await placeTee({ x: 500, y: 300 });
    await placeTee({ x: 700, y: 400 });
    await t.page.waitForTimeout(DOUBLE_CLICK_WAIT);
    await placeTee({ x: 600, y: 400 });
    await useTool('v');
    const before = await positions();
    assert.deepEqual(before.map((p) => p.kind), ['tee', 'tee', 'tee', 'tee']);
    // Insert a corner on the vertical run, between its middle and its end, then delete it again with Alt+click.
    await ev(async (id) => {
      const { insertPoint } = await import('./js/core/route-edit.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Insert corner', (d) => {
        const routes = d.pages[store.activePageIndex].routes;
        const i = routes.findIndex((r) => r.id === id);
        routes[i] = insertPoint(routes[i], 1, { x: 500, y: 330 }, 'ins');
      });
    }, id);
    const after = await positions();
    assert.equal(after.length, 4);
    for (const p of after) assert.ok(near(p, before.find((b) => b.id === p.id), 1e-6), `${p.kind} stays where it was drawn`);
    await viewModes.wide(P);
    await click({ x: 450, y: 200 }); // select the route
    const c = await at({ x: 500, y: 330 });
    await t.page.keyboard.down('Alt');
    await t.page.mouse.click(c.x, c.y);
    await t.page.keyboard.up('Alt');
    const restored = await positions();
    assert.equal((await routes())[0].points.length, 4, 'the corner is gone');
    assert.equal(restored.length, 4);
    for (const p of restored) assert.ok(near(p, before.find((b) => b.id === p.id), 0.01), `${p.kind} moved`);
  });

  test('moving a corner carries its fittings along the pipe', async () => {
    await setup();
    await fitting();
    await placeTee({ x: 350, y: 200 });
    await useTool('v');
    await click({ x: 650, y: 400 });
    const from = await at(P[1]);
    const to = await at({ x: 560, y: 150 });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(to.x, to.y, { steps: 8 });
    await t.page.mouse.up();
    const [pos] = await positions();
    assert.ok(near(pos, { x: (200 + 560) / 2, y: (200 + 150) / 2 }, 0.01), JSON.stringify(pos));
  });
});

describe('elbow corrections from the right-click menu', () => {
  test('right-click a corner: the menu says what it counts as now; choose, and the count and panel follow; one undo step each', async () => {
    const id = await setup();
    await click({ x: 350, y: 200 });
    const corner = await at(P[1]);
    await t.page.mouse.click(corner.x, corner.y, { button: 'right' });
    assert.equal(await t.page.locator('.elbow-menu-now').innerText(), 'Now: 90° elbow');
    const items = t.page.locator('.elbow-menu .elbow-choice');
    assert.deepEqual(await items.allTextContents(), ['Automatic (90° elbow)', '90° elbow', '45° elbow', 'Not an elbow']);
    assert.equal(await t.page.locator('.elbow-choice[aria-checked=true]').getAttribute('data-choice'), 'auto');
    assert.equal(await panelText(id), '2 × 90°');
    await t.page.locator('.elbow-choice[data-choice="45"]').click();
    assert.equal(await t.page.locator('.elbow-menu').count(), 0);
    assert.deepEqual((await routes())[0].bends, { q1: '45' });
    assert.equal(await panelText(id), '1 × 90° 1 × 45°');
    assert.deepEqual(await tags(), [], 'nothing is drawn on the corner');
    assert.equal((await labels()).undo, 'Change elbow');
    await t.page.mouse.click(corner.x, corner.y, { button: 'right' });
    assert.equal(await t.page.locator('.elbow-menu-now').innerText(), 'Now: 45° elbow');
    assert.equal(await t.page.locator('.elbow-choice[aria-checked=true]').getAttribute('data-choice'), '45');
    await t.page.locator('.elbow-choice[data-choice="none"]').click();
    assert.equal(await panelText(id), '1 × 90°');
    await t.page.mouse.click(corner.x, corner.y, { button: 'right' });
    assert.equal(await t.page.locator('.elbow-menu-now').innerText(), 'Now: not an elbow');
    await t.page.locator('.elbow-choice[data-choice="auto"]').click();
    assert.deepEqual((await routes())[0].bends, {});
    assert.equal(await panelText(id), '2 × 90°');
    await press('Control+z');
    assert.deepEqual((await routes())[0].bends, { q1: 'none' });
    await press('Control+z');
    await press('Control+z');
    assert.deepEqual((await routes())[0].bends, {});
    assert.equal((await labels()).undo, 'Add route');
  });

  test('the same menu opens in the fitting tool', async () => {
    await setup();
    await fitting();
    const corner = await at(P[2]);
    await t.page.mouse.move(corner.x, corner.y, { steps: 3 });
    await t.page.mouse.click(corner.x, corner.y, { button: 'right' });
    assert.equal(await t.page.locator('.elbow-menu-now').innerText(), 'Now: 90° elbow');
    await press('Escape');
    assert.equal(await ev(() => window.__app.tools.active.id), 'fitting', 'Esc closed the menu and nothing else');
  });

  test('the menu is keyboard friendly and Esc closes it without changing anything', async () => {
    await setup();
    await click({ x: 350, y: 200 });
    const corner = await at(P[2]);
    await t.page.mouse.click(corner.x, corner.y, { button: 'right' });
    await press('ArrowDown');
    await press('Delete'); // must not reach the tools and delete the route
    await press('Escape');
    assert.equal(await t.page.locator('.elbow-menu').count(), 0);
    assert.equal((await routes()).length, 1);
    await t.page.mouse.click(corner.x, corner.y, { button: 'right' });
    await press('ArrowDown');
    await press('Enter');
    assert.deepEqual((await routes())[0].bends, { q2: '90' });
  });

  test('right-click away from a corner offers the route menu without elbow choices; a corner of an unselected route opens the full menu', async () => {
    await setup();
    await click({ x: 350, y: 200 });
    const away = await at({ x: 350, y: 300 });
    await t.page.mouse.click(away.x, away.y, { button: 'right' });
    assert.equal(await t.page.locator('.elbow-menu').count(), 0);
    await click({ x: 350, y: 330 }); // deselect
    await t.page.mouse.move(away.x, away.y + 120);
    const corner = await at(P[1]);
    await t.page.evaluate(() => window.__app.routesLayer.setHover(null));
    await t.page.mouse.click(corner.x, corner.y, { button: 'right' });
    assert.equal(await t.page.locator('.elbow-menu').count(), 1, 'a corner of an unselected route opens it too');
    await press('Escape');
    assert.equal(await t.page.locator('.elbow-menu').count(), 0);
  });

  // Three 30 degree turns 2 pt apart make one swept elbow.
  const sweptPoints = () => {
    const pts = [{ x: 200, y: 300 }, { x: 500, y: 300 }];
    let a = 0;
    let { x, y } = pts[1];
    for (let i = 0; i < 3; i++) {
      a += Math.PI / 6;
      x += Math.cos(a) * 2;
      y += Math.sin(a) * 2;
      pts.push({ x, y });
    }
    pts.push({ x: x + Math.cos(a) * 250, y: y + Math.sin(a) * 250 });
    return pts;
  };

  test('a swept bend is one count, and a correction on any of its corners decides the group', async () => {
    const id = await setup(sweptPoints());
    await viewModes.route(sweptPoints());
    await click({ x: 350, y: 300 });
    assert.equal(await panelText(id), '1 × 90°');
    await ev(() => window.__app.viewport.zoomAt({ x: 700, y: 350 }, 0.5));
    const pts = (await routes())[0].points;
    // Right-click the second corner of the group, not the lead one.
    const c = await at(pts[3]);
    await t.page.mouse.click(c.x, c.y, { button: 'right' });
    assert.match(await t.page.locator('.elbow-menu-head').innerText(), /turns 90°/);
    await t.page.locator('.elbow-choice[data-choice="45"]').click();
    const bends = (await routes())[0].bends;
    assert.equal(Object.keys(bends).length, 1, 'one correction for the whole group');
    assert.equal(Object.values(bends)[0], '45');
    assert.equal(await panelText(id), '1 × 45°');
    // Automatic through another corner of the group clears it.
    await t.page.mouse.click((await at(pts[2])).x, (await at(pts[2])).y, { button: 'right' });
    await t.page.locator('.elbow-choice[data-choice="auto"]').click();
    assert.deepEqual((await routes())[0].bends, {});
    assert.equal(await panelText(id), '1 × 90°');
  });

  test('the tee on a corner replaces its elbow, and the menu says so', async () => {
    const id = await setup();
    await fitting();
    await placeTee(P[1]);
    assert.equal(await panelText(id), '1 × 90° 1 tee (branch)');
    const corner = await at(P[1]);
    await press('Escape');
    await t.page.mouse.click(corner.x, corner.y, { button: 'right' });
    assert.equal(await t.page.locator('.elbow-menu-now').innerText(), 'Now: tee (branch), no elbow');
    await t.page.locator('.elbow-choice[data-choice="90"]').click();
    assert.equal(await panelText(id), '2 × 90° 1 tee (branch)', 'a correction wins over the tee replacing the elbow');
  });
});

describe('counts in the routes panel match the fixtures', () => {
  const cases = [
    ['a1-landscape-1-100', 0], ['a1-landscape-1-100', 1], ['a3-portrait-single-line', 0],
    ['a4-rotated-90', 0], ['negative-origin', 0], ['dashed-pipes', 0],
  ];
  for (const [name, routeIndex] of cases) {
    test(`${name} route ${routeIndex}: the panel shows the manifest's elbow count at two zoom levels`, async () => {
      const truth = fixtureRoute(name, 0, routeIndex);
      await openFixtures(t, name);
      await setScale(truth.n);
      const id = await addRoute(truth.points);
      assert.equal(await panelText(id), expectedText(truth.elbows));
      assert.equal(truth.elbows.other, 0);
      for (const mode of ['fit', 'route']) {
        await viewModes[mode](truth.points);
        await click(truth.points[0]);
        assert.deepEqual(await tags(), [], `${mode}: elbows are not marked`);
        assert.equal(await panelText(id), expectedText(truth.elbows));
      }
    });
  }

  test('counts stay right after inserting and deleting corners, with fittings in the same line', async () => {
    const truth = fixtureRoute('a1-landscape-1-100', 0, 0);
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(truth.n);
    const id = await addRoute(truth.points);
    await viewModes.route(truth.points);
    await fitting();
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    await placeTee(mid(truth.points[0], truth.points[1]));
    await t.page.waitForTimeout(DOUBLE_CLICK_WAIT);
    await placeTee(mid(truth.points[2], truth.points[3]));
    const base = expectedText(truth.elbows, 2);
    assert.equal(await panelText(id), base);
    const edit = (label, fn, arg) => ev(async ({ id, label, fn, arg }) => {
      const edits = await import('./js/core/route-edit.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, label, (doc) => {
        const routes = doc.pages[store.activePageIndex].routes;
        const i = routes.findIndex((r) => r.id === id);
        routes[i] = edits[fn](routes[i], ...arg);
      });
    }, { id, label, fn, arg });
    // A corner added in the middle of a straight run is not an elbow.
    await edit('Insert corner', 'insertPoint', [0, mid(truth.points[0], truth.points[1]), 'mid']);
    assert.equal(await panelText(id), base);
    // Deleting a real corner removes its elbow, whichever kind it was.
    const removed = (await routes())[0].points[3]; // the second corner of the manifest route
    const lost = truth.elbows.d90 + truth.elbows.d45 - 1;
    await edit('Delete corner', 'removePoint', [removed.id]);
    const counted = await ev(async () => {
      const { routeSummary } = await import('./js/core/totals.js');
      const { store } = window.__app;
      const s = routeSummary(store.activePage(), store.activePage().routes[0]);
      return s.count90 + s.count45;
    });
    assert.equal(counted, lost);
    const text = await panelText(id);
    const shown = [...text.matchAll(/(\d+) \u00d7 (90|45)\u00b0/g)].reduce((sum, m) => sum + Number(m[1]), 0);
    assert.equal(shown, lost, 'the panel agrees with the maths');
    assert.match(text, /2 tees \(straight\)/);
    // Undo walks back through the same counts.
    await press('Control+z');
    await press('Control+z');
    assert.equal(await panelText(id), base);
  });
});

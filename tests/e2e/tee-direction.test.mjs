// End-to-end tests for the direction of a tee: placing takes two clicks (where, then which way the third opening points),
// the choice is stored on the marker, drawn as the rotation of the T and written in the breakdown.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, openFixtures } from './helpers.mjs';
import { driver } from './route-helpers.mjs';

const t = {};
const { ev, routes, at, placeTee, press, setScale, addRoute, viewModes } = driver(t);
before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1400, height: 800 } }));
});
after(async () => {
  assert.deepEqual(t.problems, [], 'no console errors or failed requests');
  await t.close();
});
afterEach(async () => {
  await t.page.evaluate(() => {
    const { store, tools } = window.__app;
    tools.use('select');
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
    document.getElementById('toasts').replaceChildren();
  });
  await t.page.evaluate(() => window.__app.whenIdle());
});

// East 300, south 200, east 300: one right turn, then one left turn.
const P = [{ x: 200, y: 200 }, { x: 500, y: 200 }, { x: 500, y: 400 }, { x: 800, y: 400 }];
const hint = () => t.page.locator('#status-hint').innerText();
const markers = async () => (await routes())[0].markers;
/** The first route's runs and fittings on one line. */
const breakdown = () => ev(async () => {
  const { routeBreakdown, itemText } = await import('./js/core/breakdown.js');
  const page = window.__app.store.activePage();
  const b = routeBreakdown(page, page.routes[0]);
  return b.items.map((i) => itemText(i)).join(' > ');
});
/** The rotation (degrees) of the T of every drawn tee in a layer, in marker order. */
const rotations = (layer) => ev((layer) => {
  window.__app.overlay.flush();
  return [...document.querySelectorAll(`[data-layer=${layer}] .marker-tee .tee-glyph`)].map((n) => Number(/rotate\(([-\d.]+)\)/.exec(n.getAttribute('transform'))[1]));
}, layer);
const stubs = () => ev(() => { window.__app.overlay.flush(); return document.querySelectorAll('[data-layer=fitting] .tee-stub').length; });
const labels = () => ev(() => ({ undo: window.__app.store.undoLabel() }));

async function setup() {
  await openFixtures(t, 'a1-landscape-1-100');
  await setScale(100);
  await viewModes.wide(P);
  await addRoute(P);
  await t.page.locator('[data-tool=fitting]').click();
}

describe('placing a tee takes two clicks', () => {
  test('on a straight stretch the second click chooses the side; both sides are stored, drawn and written', async () => {
    await setup();
    await placeTee({ x: 350, y: 200 }, { x: 0, y: 40 }); // below a pipe running east: the right
    await placeTee({ x: 650, y: 400 }, { x: 0, y: -40 }); // above a pipe running east: the left
    assert.deepEqual((await markers()).map((m) => m.branch), ['right', 'left']);
    assert.match(await breakdown(), /^[\d.]+ m > tee \(straight\), branch right > .* > 90° elbow right > .* > 90° elbow left > .* > tee \(straight\), branch left > [\d.]+ m$/);
    const [right, left] = await rotations('fittings');
    assert.equal(right, 0, 'the stem of the T points down the screen, at the side of the pipe');
    assert.equal(left, -180, 'the stem points up');
    assert.deepEqual(await labels(), { undo: 'Place tee' });
  });

  test('on a corner the second click chooses between the two ways the third opening can go', async () => {
    await setup();
    await placeTee(P[1], { x: 40, y: 0 }); // east: the way the pipe arrived
    await placeTee(P[2], { x: -40, y: 0 }); // west: back along the leg that leaves (east)
    const list = await markers();
    assert.deepEqual(list.map((m) => [m.pointId, m.t, m.branch]), [['q1', 0, 'ahead'], ['q2', 0, 'behind']]);
    const text = await breakdown();
    assert.match(text, /tee \(branch\) right, inlet at straight/);
    assert.match(text, /tee \(branch\) left, inlet at branch/);
    // ahead: the stem points down the outgoing leg (south). behind: it points back down the incoming leg (here north).
    assert.deepEqual(await rotations('fittings'), [0, -180]);
  });

  test('the first click commits nothing; the pointer shows the choice live with a dashed stub; Esc cancels only the pin', async () => {
    await setup();
    const c = await at({ x: 350, y: 200 });
    await t.page.mouse.move(c.x, c.y, { steps: 3 });
    await t.page.mouse.click(c.x, c.y);
    assert.deepEqual(await markers(), []);
    assert.deepEqual(await labels(), { undo: 'Add route' });
    assert.match(await hint(), /Click on the side the branch leaves. Esc cancels./);
    assert.equal(await stubs(), 1);
    await t.page.mouse.move(c.x, c.y + 50, { steps: 4 });
    assert.deepEqual(await rotations('fitting'), [0]);
    await t.page.mouse.move(c.x, c.y - 50, { steps: 4 });
    assert.deepEqual(await rotations('fitting'), [-180]);
    await t.page.mouse.move(c.x + 1, c.y - 50, { steps: 2 });
    await press('Escape');
    assert.equal(await ev(() => window.__app.tools.active.id), 'fitting', 'the first Esc only drops the pin');
    assert.equal(await stubs(), 0);
    assert.deepEqual(await markers(), []);
    assert.match(await hint(), /Click a route to place a tee/);
    await press('Escape');
    assert.equal(await ev(() => window.__app.tools.active.id), 'select');
  });

  test('on a corner the hint asks where the third opening points, and a pointer on the tee keeps the last choice', async () => {
    await setup();
    const c = await at(P[1]);
    await t.page.mouse.click(c.x, c.y);
    assert.match(await hint(), /Click where the third opening points/);
    await t.page.mouse.move(c.x, c.y - 50, { steps: 4 }); // behind
    await t.page.mouse.move(c.x + 2, c.y - 1, { steps: 4 }); // back on the tee
    assert.deepEqual(await rotations('fitting'), [90], 'still behind: the stem points back down the incoming leg (west)');
    await t.page.waitForTimeout(560); // past the double-click window: a very quick second press at the pin is ignored
    await t.page.mouse.click(c.x + 2, c.y - 1);
    assert.equal((await markers())[0].branch, 'behind');
  });

  test('changing the tool or removing the route drops the pin', async () => {
    await setup();
    const c = await at({ x: 350, y: 200 });
    await t.page.mouse.click(c.x, c.y);
    await press('v');
    await t.page.locator('[data-tool=fitting]').click();
    assert.equal(await stubs(), 0);
    assert.deepEqual(await markers(), []);
    await t.page.mouse.click(c.x, c.y);
    assert.equal(await stubs(), 1);
    await ev(() => { const { store } = window.__app; store.commit(store.activeDocId, 'Remove', (d) => { d.pages[store.activePageIndex].routes.length = 0; }); });
    assert.equal(await stubs(), 0, 'the route is gone, so the pin is too');
    assert.match(await hint(), /There is no route|Click a route|No route/);
  });

  test('a pinned tee follows its route when the route moves under it (an undo, say)', async () => {
    await setup();
    const c = await at({ x: 350, y: 200 });
    await t.page.mouse.click(c.x, c.y);
    await ev(() => { const { store } = window.__app; store.commit(store.activeDocId, 'Move', (d) => { const p = d.pages[store.activePageIndex].routes[0].points[0]; p.x = 100; p.y = 100; }); });
    const spot = await ev(async () => {
      const { markerPosition } = await import('./js/core/route-edit.js');
      const { viewport, overlay, store } = window.__app;
      overlay.flush();
      const r = store.activePage().routes[0];
      const s = viewport.toScreen(markerPosition(r, { pointId: r.points[0].id, t: 0.5 }));
      const m = document.querySelector('[data-layer=fitting] .marker-tee')?.getAttribute('transform') ?? '';
      const [x, y] = (m.match(/translate\(([-\d.]+)[ ,]+([-\d.]+)\)/) ?? []).slice(1).map(Number);
      return { s, x, y };
    });
    assert.ok(Math.abs(spot.x - spot.s.x) < 1 && Math.abs(spot.y - spot.s.y) < 1, `the ghost is drawn where the tee will go: ${JSON.stringify(spot)}`);
    await t.page.mouse.move(c.x, c.y + 60, { steps: 3 });
    await t.page.mouse.click(c.x, c.y + 60);
    assert.equal((await markers()).length, 1);
  });

  test('a tee dragged along its route keeps its branch, and the old stored value is kept when it stops fitting', async () => {
    await setup();
    await placeTee({ x: 350, y: 200 });
    await press('v');
    const from = await at({ x: 350, y: 200 });
    const to = await at({ x: 450, y: 200 });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(to.x, to.y, { steps: 6 });
    await t.page.mouse.up();
    assert.equal((await markers())[0].branch, 'right');
    // Onto the corner: it is a corner tee now, so 'right' means nothing there, but it is not cleared.
    const corner = await at(P[1]);
    await t.page.mouse.move(to.x, to.y);
    await t.page.mouse.down();
    await t.page.mouse.move(corner.x, corner.y, { steps: 6 });
    await t.page.mouse.up();
    assert.equal((await markers())[0].branch, 'right', 'kept in the data');
    assert.doesNotMatch(await breakdown(), /branch right|inlet/, 'but no direction is shown');
  });
});

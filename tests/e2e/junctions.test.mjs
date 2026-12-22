// End-to-end tests for automatic tees at junctions: tracing a branch with the real mouse, moving it away and back,
// placing a tee on the selected route where two routes overlap, snapping to routes on a scan, and save and reload.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, openFixtures } from './helpers.mjs';
import { driver } from './route-helpers.mjs';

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

const A = [{ x: 200, y: 200 }, { x: 500, y: 200 }, { x: 500, y: 400 }, { x: 800, y: 400 }];
const WAIT = 560; // past the double-click windows of the tools
const sel = () => ev(() => window.__app.store.selection);
const hint = () => t.page.locator('#status-hint').innerText();
const toasts = () => ev(() => [...document.querySelectorAll('#toasts .toast')].map((n) => n.firstChild.textContent));
const clearToasts = () => ev(() => document.getElementById('toasts').replaceChildren());
const counts = (i) => ev(async (i) => {
  const { routeSummary } = await import('./js/core/totals.js');
  const page = window.__app.store.activePage();
  const s = routeSummary(page, page.routes[i]);
  return [s.count90, s.count45, s.teesStraight, s.teesBranch];
}, i);
const drawn = (selector) => ev((selector) => {
  window.__app.overlay.flush();
  return [...document.querySelectorAll(selector)].map((n) => ({ ...n.dataset, text: n.textContent }));
}, selector);
const symbols = () => drawn('[data-layer=fittings] .marker');
const panelText = (routeId) => ev((id) => document.querySelector(`.route-row[data-route-id="${id}"] .route-fittings`).textContent, routeId);

async function setup(points = A, fixture = 'a1-landscape-1-100') {
  await openFixtures(t, fixture);
  await setScale(100);
  await viewModes.wide(points);
  return addRoute(points);
}

/** Traces a route with the real mouse: click each point, double-click the last. */
async function trace(points) {
  await press('t');
  for (const [i, p] of points.entries()) {
    const c = await at(p);
    if (i === points.length - 1) await t.page.mouse.dblclick(c.x, c.y);
    else await t.page.mouse.click(c.x, c.y);
    await t.page.waitForTimeout(80);
  }
  await t.page.waitForTimeout(WAIT);
}

describe('tracing a branch', () => {
  test('a branch started 2 pt off a corner snaps to it exactly: the corner becomes a tee (branch), the branch has nothing', async () => {
    const id = await setup();
    assert.deepEqual(await counts(0), [2, 0, 0, 0]);
    await trace([{ x: 502, y: 198 }, { x: 650, y: 150 }]);
    const [a, b] = await routes();
    assert.deepEqual([b.points[0].x, b.points[0].y], [500, 200], 'the first point went exactly onto the corner');
    assert.deepEqual(await counts(0), [1, 0, 0, 1]);
    assert.deepEqual(await counts(1), [0, 0, 0, 0]);
    assert.equal(await panelText(id), '1 × 90° 1 tee (branch)');
    assert.deepEqual(await toasts(), ['Tee (branch) added to Route 1 where Route 2 starts.']);
    assert.equal(a.markers.length, 0, 'nothing is stored for the automatic tee');
    const drawnTees = (await symbols()).filter((s) => s.routeId === id);
    assert.deepEqual(drawnTees.map((s) => [s.teeKind, s.auto]), [['branch', 'true']]);
    assert.equal((await symbols()).filter((s) => s.routeId === b.id).length, 0, 'the branch has no tee drawn');
  });

  test('a branch that ends on a straight stretch gives the passing route a tee (straight)', async () => {
    const id = await setup();
    await trace([{ x: 700, y: 330 }, { x: 650, y: 403 }]); // ends 3 pt off the last segment
    const b = (await routes())[1];
    assert.ok(Math.abs(b.points[1].y - 400) < 1e-9, `snapped onto the segment: ${b.points[1].y}`);
    assert.deepEqual(await counts(0), [2, 0, 1, 0]);
    assert.equal(await panelText(id), '2 × 90° 1 tee (straight)');
    assert.deepEqual(await toasts(), ['Tee (straight) added to Route 1 where Route 2 ends.']);
    assert.deepEqual((await symbols()).map((s) => [s.teeKind, s.auto]), [['straight', 'true']]);
  });

  test('tracing joins others at a place the hint names, and the route does not snap to itself', async () => {
    await setup();
    await press('t');
    const c = await at({ x: 350, y: 204 });
    await t.page.mouse.move(c.x, c.y, { steps: 4 });
    const text = await ev(() => { window.__app.overlay.flush(); return [...document.querySelectorAll('[data-layer=snap] [data-kind]')].map((n) => n.dataset.kind); });
    assert.deepEqual(text, ['line'], 'the circle marker for a place along a route');
    await t.page.mouse.click(c.x, c.y);
    const next = await at({ x: 350, y: 300 });
    await t.page.mouse.move(next.x, next.y, { steps: 4 });
    // Back near the point just placed: the route being drawn is not a snap target.
    const back = await at({ x: 350, y: 215 });
    await t.page.mouse.move(back.x, back.y, { steps: 4 });
    const kinds = await ev(() => { window.__app.overlay.flush(); return [...document.querySelectorAll('[data-layer=snap] [data-kind]')].length; });
    assert.equal(kinds, 0);
    await t.page.keyboard.press('Escape');
  });

  test('Alt and the Snap toggle switch route snapping off', async () => {
    await setup();
    await press('t');
    const c = await at({ x: 350, y: 203 });
    await t.page.mouse.move(c.x, c.y, { steps: 3 });
    await t.page.keyboard.down('Alt');
    await t.page.mouse.click(c.x, c.y);
    await t.page.keyboard.up('Alt');
    const c2 = await at({ x: 350, y: 300 });
    await t.page.mouse.dblclick(c2.x, c2.y);
    await t.page.waitForTimeout(WAIT);
    const b = (await routes())[1];
    assert.ok(Math.abs(b.points[0].y - 203) < 1e-3, `Alt: the point stayed where the pointer was (${b.points[0].y})`);
    assert.deepEqual(await counts(0), [2, 0, 0, 0]);
    await press('n');
    assert.equal(await ev(() => window.__app.snap.enabled), false);
    await trace([{ x: 400, y: 204 }, { x: 400, y: 300 }]);
    assert.ok(Math.abs((await routes())[2].points[0].y - 204) < 1e-3, 'Snap off: no route snapping');
    await press('n');
  });
});

describe('moving a branch', () => {
  test('moving its end away removes the tee and says so; moving it back adds it again', async () => {
    const id = await setup();
    await trace([{ x: 350, y: 201 }, { x: 350, y: 320 }]);
    assert.deepEqual(await counts(0), [2, 0, 1, 0]);
    await clearToasts();
    await press('v');
    const b = (await routes())[1];
    // Select the branch by clicking it, then drag its first end away.
    await click({ x: 350, y: 260 });
    assert.equal((await sel()).id, b.id);
    const from = await at(b.points[0]);
    const away = await at({ x: 420, y: 300 });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(away.x, away.y, { steps: 8 });
    await t.page.mouse.up();
    assert.deepEqual(await counts(0), [2, 0, 0, 0]);
    assert.deepEqual(await toasts(), ['Tee (straight) removed from Route 1: Route 2 no longer starts on it.']);
    assert.equal(await panelText(id), '2 × 90°');
    await clearToasts();
    const now = await at((await routes())[1].points[0]);
    const back = await at({ x: 330, y: 203 });
    await t.page.mouse.move(now.x, now.y);
    await t.page.mouse.down();
    await t.page.mouse.move(back.x, back.y, { steps: 8 });
    await t.page.mouse.up();
    assert.deepEqual((await routes())[1].points[0].y, 200, 'dragging snaps the corner onto the other route');
    assert.deepEqual(await counts(0), [2, 0, 1, 0]);
    assert.deepEqual(await toasts(), ['Tee (straight) added to Route 1 where Route 2 starts.']);
    await press('Control+z');
    assert.deepEqual(await counts(0), [2, 0, 0, 0], 'undo restores the counts');
    await press('Control+y');
    assert.deepEqual(await counts(0), [2, 0, 1, 0]);
  });

  test('a corner of the route being dragged never snaps to that same route', async () => {
    await setup(A, 'scan'); // a scan has no drawing lines, so a snap marker could only come from a route
    await trace([{ x: 350, y: 201 }, { x: 350, y: 320 }, { x: 450, y: 320 }]);
    await press('v');
    await click({ x: 350, y: 260 });
    const b = (await routes())[1];
    const from = await at(b.points[2]);
    const to = await at({ x: 351, y: 327 }); // next to its own second segment's start
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(to.x, to.y, { steps: 6 });
    const hit = await ev(() => { window.__app.overlay.flush(); return [...document.querySelectorAll('[data-layer=snap] [data-kind]')].length; });
    assert.equal(hit, 0, 'no snap marker on its own route');
    await t.page.mouse.up();
    const moved = (await routes())[1].points[2];
    assert.ok(Math.abs(moved.x - 351) < 1e-3 && Math.abs(moved.y - 327) < 1e-3, JSON.stringify(moved));
  });
});

describe('placing a tee where routes overlap', () => {
  async function overlapping() {
    const id = await setup();
    const other = await addRoute([{ x: 300, y: 206 }, { x: 420, y: 206 }, { x: 420, y: 100 }], { prefix: 'z', color: '#c2410c', name: 'Route 2' });
    await viewModes.wide(A);
    await t.page.locator('[data-tool=fitting]').click();
    return { id, other };
  }
  const rowOf = (id) => t.page.locator(`.route-row[data-route-id="${id}"]`);

  test('the tee goes to the selected route, whichever is nearer; with none selected, to the nearest', async () => {
    const { id, other } = await overlapping();
    const clickAt = async (p) => { await placeTee(p); await t.page.waitForTimeout(WAIT); };
    // Between the two routes, nearer to the first.
    await clickAt({ x: 360, y: 202 });
    assert.deepEqual((await routes()).map((r) => r.markers.length), [1, 0], 'nothing selected: the nearest');
    assert.deepEqual(await sel(), { type: 'route', id }, 'and with nothing selected it becomes the selection');
    await press('Control+z');
    await ev(() => window.__app.store.setSelection(null));
    // Select the second route from the side panel while the fitting tool is active: it stays active.
    await rowOf(other).locator(".route-name").click();
    assert.equal(await ev(() => window.__app.tools.active.id), 'fitting');
    assert.deepEqual(await sel(), { type: 'route', id: other });
    await clickAt({ x: 360, y: 202 });
    assert.deepEqual((await routes()).map((r) => r.markers.length), [0, 1], 'the selected route took it, though the first is nearer');
    assert.deepEqual(await sel(), { type: 'route', id: other }, 'placing does not change the selection');
    await press('Control+z');
    await rowOf(id).locator(".route-name").click();
    await clickAt({ x: 360, y: 198 });
    assert.deepEqual((await routes()).map((r) => r.markers.length), [1, 0]);
    assert.deepEqual(await sel(), { type: 'route', id });
  });

  test('the ghost has the colour of the target route and names it when more than one route is in reach', async () => {
    const { other } = await overlapping();
    const ghostInfo = () => ev(() => {
      window.__app.overlay.flush();
      const g = document.querySelector('[data-layer=fitting] .marker[data-state=ghost]');
      return { colour: g?.querySelector('circle:nth-of-type(2)')?.getAttribute('stroke'), label: document.querySelector('[data-layer=fitting] .label text')?.textContent ?? null };
    });
    await move({ x: 250, y: 203 });
    assert.equal((await ghostInfo()).label, null, 'one route in reach: no name');
    await move({ x: 360, y: 202 });
    const first = await ghostInfo();
    assert.equal(first.label, 'Route 1');
    await rowOf(other).locator(".route-name").click();
    await move({ x: 361, y: 202 });
    const second = await ghostInfo();
    assert.equal(second.label, 'Route 2');
    assert.notEqual(second.colour, first.colour);
    assert.equal(second.colour, '#c2410c');
  });

  test('removing a tee follows the same preference', async () => {
    const { id, other } = await overlapping();
    const c = await at({ x: 360, y: 202 });
    await placeTee({ x: 360, y: 202 }); // Route 1 is the nearest and becomes selected
    await t.page.waitForTimeout(WAIT);
    await ev((other) => window.__app.store.setSelection({ type: 'route', id: other }), other);
    await placeTee({ x: 360, y: 202 }); // the selected Route 2 has no tee here: a tee goes on it, though Route 1 is nearer
    await t.page.waitForTimeout(WAIT);
    assert.deepEqual((await routes()).map((r) => r.markers.length), [1, 1]);
    await ev((id) => window.__app.store.setSelection({ type: 'route', id }), id);
    await t.page.mouse.click(c.x, c.y);
    await t.page.waitForTimeout(WAIT);
    assert.deepEqual((await routes()).map((r) => r.markers.length), [0, 1], 'the selected route own tee was removed');
  });
});

describe('automatic tees on the drawing', () => {
  async function withJunction() {
    const id = await setup();
    const branch = await addRoute([{ x: 350, y: 200 }, { x: 350, y: 300 }], { prefix: 'b', color: '#00a152' });
    await viewModes.wide(A);
    return { id, branch };
  }

  test('the fitting tool places no second tee on an automatic one and says why; it cannot be dragged or deleted', async () => {
    const { id } = await withJunction();
    assert.deepEqual(await counts(0), [2, 0, 1, 0]);
    await ev((id) => window.__app.store.setSelection({ type: 'route', id }), id);
    await t.page.locator('[data-tool=fitting]').click();
    const c = await at({ x: 350, y: 200 });
    await t.page.mouse.move(c.x, c.y, { steps: 3 });
    assert.equal(await hint(), 'Counted automatically because Route 2 starts here.');
    await t.page.mouse.click(c.x, c.y);
    assert.deepEqual(await toasts(), ['Counted automatically because Route 2 starts here.']);
    assert.deepEqual((await routes())[0].markers, []);
    assert.deepEqual(await counts(0), [2, 0, 1, 0]);
    await press('v');
    await t.page.mouse.click(c.x, c.y);
    assert.equal((await sel()).type, 'route', 'the select tool gets the route: an automatic tee is not a thing to pick');
    await t.page.mouse.move(c.x, c.y);
    await t.page.mouse.down();
    await t.page.mouse.move(c.x + 60, c.y + 2, { steps: 5 });
    await t.page.mouse.up();
    assert.deepEqual((await routes())[0].markers, []);
    await press('Delete');
    assert.equal((await routes()).length, 1 + 1, 'Delete took the route, not a tee');
  });

  test('automatic tees are lighter than hand-placed ones, and the two kinds look different', async () => {
    const { id } = await withJunction();
    await addRoute([{ x: 500, y: 200 }, { x: 560, y: 150 }], { prefix: 'c', color: '#7c3aed' });
    await ev((id) => window.__app.store.setSelection({ type: 'route', id }), id);
    await t.page.locator('[data-tool=fitting]').click();
    await t.page.waitForTimeout(WAIT);
    await placeTee({ x: 650, y: 400 });
    const tees = (await symbols()).filter((s) => s.routeId === id);
    assert.deepEqual(tees.map((s) => [s.teeKind, s.auto]).sort(), [['branch', 'true'], ['straight', 'false'], ['straight', 'true']]);
    const style = await ev(() => [...document.querySelectorAll('[data-layer=fittings] .marker')].map((g) => ({
      auto: g.dataset.auto, kind: g.dataset.teeKind, opacity: Number(g.getAttribute('opacity') ?? 1), r: Number(g.querySelector('circle').getAttribute('r')),
    })));
    const hand = style.find((s) => s.auto === 'false');
    for (const s of style.filter((x) => x.auto === 'true')) {
      assert.ok(s.opacity < hand.opacity && s.r < hand.r, 'automatic ones are slightly lighter and smaller');
    }
  });

  test('a tee placed by hand at an automatic junction counts once', async () => {
    const { id, branch } = await withJunction();
    await ev((id) => window.__app.store.setSelection({ type: 'route', id }), id);
    await ev(async ({ id }) => {
      const { addMarker } = await import('./js/core/fittings.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Place tee', (d) => {
        const routes = d.pages[store.activePageIndex].routes;
        const i = routes.findIndex((r) => r.id === id);
        routes[i] = addMarker(routes[i], 'tee', { pointId: 'q0', t: 0.5015 });
      });
    }, { id });
    assert.deepEqual(await counts(0), [2, 0, 1, 0]);
    assert.ok(branch);
    assert.equal((await symbols()).filter((s) => s.routeId === id).length, 1);
  });
});

describe('a scan', () => {
  test('tracing on a scan snaps to routes already drawn, with a hint, and obeys Alt', async () => {
    await openFixtures(t, 'scan');
    await setScale(100);
    const pts = [{ x: 150, y: 150 }, { x: 350, y: 150 }, { x: 350, y: 300 }];
    await addRoute(pts);
    await viewModes.route(pts);
    await ev(() => window.__app.snap.whenReady());
    assert.equal(await ev(() => window.__app.snap.status), 'none', 'no lines on a scan');
    await press('t');
    const near = await at({ x: 352, y: 152 }); // 2.8 pt from the corner
    await t.page.mouse.move(near.x, near.y, { steps: 4 });
    assert.deepEqual((await drawn('[data-layer=snap] [data-kind]')).map((s) => s.kind), ['end'], 'the square for an end or corner');
    const hintText = await ev(() => [...document.querySelectorAll('[data-layer=trace] .label text')].map((n) => n.textContent));
    assert.deepEqual(hintText, ['joins Route 1']);
    await t.page.keyboard.down('Alt');
    await t.page.mouse.move(near.x + 1, near.y, { steps: 2 });
    assert.deepEqual(await drawn('[data-layer=snap] [data-kind]'), [], 'Alt: no snap marker');
    await t.page.keyboard.up('Alt');
    await t.page.mouse.move(near.x, near.y, { steps: 2 });
    await t.page.mouse.click(near.x, near.y);
    const end = await at({ x: 270, y: 230 });
    await t.page.mouse.dblclick(end.x, end.y);
    await t.page.waitForTimeout(WAIT);
    const b = (await routes())[1];
    assert.deepEqual([b.points[0].x, b.points[0].y], [350, 150], 'exactly on the corner of Route 1');
    assert.deepEqual(await counts(0), [0, 0, 0, 1]);
    assert.deepEqual(await toasts(), ['Tee (branch) added to Route 1 where Route 2 starts.']);
  });
});

describe('save and reload', () => {
  test('nothing derived is stored: the file has no tee for a junction and loads back with the same counts', async () => {
    await setup();
    await addRoute([{ x: 350, y: 200 }, { x: 350, y: 300 }], { prefix: 'b' });
    await addRoute([{ x: 500, y: 200 }, { x: 560, y: 150 }], { prefix: 'c' });
    const before = [await counts(0), await counts(1), await counts(2)];
    assert.deepEqual(before, [[1, 0, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]]);
    const text = await ev(async () => {
      const { serialise } = await import('./js/core/project.js');
      return serialise(window.__app.store.project);
    });
    assert.match(text, /Route "Route 1": [\d.]+ m, 1 × 90°, 1 tee \(straight\), 1 tee \(branch\)/);
    assert.match(text, /1 × 90° elbow, 0 × 45° elbows, 1 tee \(straight\), 1 tee \(branch\)/);
    assert.doesNotMatch(text, /"kind": "tee"/, 'no marker was stored for an automatic tee');
    const after = await ev(async (text) => {
      const { parse } = await import('./js/core/project.js');
      const { routeSummary } = await import('./js/core/totals.js');
      const { store } = window.__app;
      const parsed = parse(text);
      store.replaceDocumentData(store.activeDocId, parsed.documents[0].pages);
      const page = store.activePage();
      return page.routes.map((r) => { const s = routeSummary(page, r); return [s.count90, s.count45, s.teesStraight, s.teesBranch]; });
    }, text);
    assert.deepEqual(after, before);
  });
});

describe('after the review', () => {
  test('tracing beside a route that was already traced stays on the pipe under the pointer', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await ev(() => window.__app.snap.whenReady());
    // Two walls of one pipe, 2.8 pt apart: trace the upper one, then the lower one with the pointer on it.
    const wall = await ev(() => {
      const s = window.__app.snap.segments();
      const flat = [];
      for (let i = 0; i < s.length; i += 4) {
        if (Math.abs(s[i + 1] - s[i + 3]) < 0.01 && Math.abs(s[i + 2] - s[i]) > 300) flat.push({ y: s[i + 1], x1: Math.min(s[i], s[i + 2]), x2: Math.max(s[i], s[i + 2]) });
      }
      return flat.find((a) => flat.some((b) => Math.abs(b.y - a.y - 2.84) < 0.05 && Math.abs(b.x1 - a.x1) < 5)) ?? null;
    });
    assert.ok(wall, 'the fixture has a pipe wall here');
    const gap = 2.84;
    const x = wall.x1 + 120;
    await ev((r) => window.__app.viewport.fitRect(r), { x: x - 40, y: wall.y - 80, width: 400, height: 160 });
    await addRoute([{ x, y: wall.y }, { x: x + 200, y: wall.y }]);
    await trace([{ x: x + 20, y: wall.y + gap }, { x: x + 180, y: wall.y + gap }]);
    const second = (await routes())[1];
    for (const p of second.points) assert.ok(Math.abs(p.y - wall.y) > 1, `the second route stayed off Route 1 (y ${p.y} against ${wall.y})`);
    assert.ok(!(await toasts()).some((m) => /^Tee/.test(m)), 'no junction was made');
  });

  test('a branch end 6 pt short of the main says so; Join moves it onto the main in one undo step', async () => {
    const id = await setup();
    await press('t');
    const c = await at({ x: 350, y: 206 });
    await t.page.keyboard.down('Alt');
    await t.page.mouse.click(c.x, c.y);
    const e = await at({ x: 350, y: 320 });
    await t.page.mouse.dblclick(e.x, e.y);
    await t.page.keyboard.up('Alt');
    await t.page.waitForTimeout(WAIT);
    assert.deepEqual(await counts(0), [2, 0, 0, 0]);
    assert.deepEqual(await toasts(), ['Route 2 stops just short of Route 1, so no tee is counted.']);
    await t.page.locator('#toasts .toast button', { hasText: 'Join' }).click();
    await t.page.waitForTimeout(100);
    const b = (await routes())[1];
    assert.ok(Math.abs(b.points[0].x - 350) < 1e-3 && Math.abs(b.points[0].y - 200) < 1e-3, 'on the main');
    assert.deepEqual(await counts(0), [2, 0, 1, 0]);
    assert.ok((await toasts()).includes('Tee (straight) added to Route 1 where Route 2 starts.'));
    await press('Control+z');
    assert.ok(Math.abs((await routes())[1].points[0].y - 206) < 1e-3, 'one undo step puts the end back');
    assert.deepEqual(await counts(0), [2, 0, 0, 0]);
    assert.equal(id, (await routes())[0].id);
  });

  test('moving an end to within 10 px of a route says so; far away says nothing', async () => {
    await setup();
    await addRoute([{ x: 350, y: 300 }, { x: 350, y: 380 }], { prefix: 'b' });
    await press('Escape');
    await ev(() => window.__app.store.setSelection({ type: 'route', id: window.__app.store.activePage().routes[1].id }));
    const from = await at({ x: 350, y: 300 });
    const to = await at({ x: 350, y: 205 });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.keyboard.down('Alt'); // Alt after the press: a press with Alt would delete the corner
    await t.page.mouse.move(to.x, to.y, { steps: 8 });
    await t.page.mouse.up();
    await t.page.keyboard.up('Alt');
    await t.page.waitForTimeout(WAIT);
    assert.deepEqual(await toasts(), ['Route 2 stops just short of Route 1, so no tee is counted.']);
  });

  test('Shift-locked branch aimed 2 px off a corner of the main ends exactly on it: one tee (branch), the hint shows while locked', async () => {
    await setup();
    await press('t');
    const start = await at({ x: 500, y: 110 });
    await t.page.mouse.click(start.x, start.y);
    const corner = await at({ x: 500, y: 200 });
    await t.page.keyboard.down('Shift');
    await t.page.mouse.move(corner.x + 2, corner.y - 3, { steps: 6 });
    const hint = await ev(() => { window.__app.overlay.flush(); return [...document.querySelectorAll('[data-layer=trace] .label text')].map((n) => n.textContent); });
    assert.ok(hint.includes('joins Route 1'), `the hint shows while locked: ${JSON.stringify(hint)}`);
    await t.page.mouse.dblclick(corner.x + 2, corner.y - 3);
    await t.page.keyboard.up('Shift');
    await t.page.waitForTimeout(WAIT);
    const b = (await routes())[1];
    assert.deepEqual([b.points[1].x, b.points[1].y], [500, 200], 'exactly on the corner');
    assert.deepEqual(await counts(0), [1, 0, 0, 1], 'one tee (branch) instead of the elbow, no tee (straight)');
  });

  test('a tee placed on the selected branch at its junction end is refused: the passing route says it is counted already', async () => {
    const id = await setup();
    await trace([{ x: 350, y: 200 }, { x: 350, y: 300 }]);
    await clearToasts();
    const branch = (await routes())[1];
    assert.deepEqual(await sel(), { type: 'route', id: branch.id }, 'the new branch is selected');
    const before = await ev(async () => (await import('./js/core/totals.js')).pageTotals(window.__app.store.activePage()).teesStraight);
    await t.page.locator('[data-tool=fitting]').click();
    const c = await at({ x: 350, y: 200 });
    await t.page.mouse.move(c.x, c.y + 3, { steps: 3 });
    await t.page.mouse.click(c.x, c.y + 3);
    await t.page.waitForTimeout(WAIT);
    assert.deepEqual((await routes()).map((r) => r.markers.length), [0, 0], 'no second tee');
    assert.deepEqual(await toasts(), ['Counted automatically because Route 2 starts here.']);
    assert.equal(await ev(async () => (await import('./js/core/totals.js')).pageTotals(window.__app.store.activePage()).teesStraight), before);
    assert.equal(id, (await routes())[0].id);
  });

  test('continuing a pipe with a second route that starts a little before the first ends gives no tee on either', async () => {
    await setup([{ x: 200, y: 200 }, { x: 600, y: 200 }]);
    await trace([{ x: 560, y: 200 }, { x: 800, y: 200 }]); // snaps to the end 40 pt back? it is 40 pt away: no
    const rows = await ev(async () => {
      const { routeFittings } = await import('./js/core/junctions.js');
      const page = window.__app.store.activePage();
      return page.routes.map((r) => { const f = routeFittings(page, r); return [f.teesStraight, f.teesBranch]; });
    });
    assert.deepEqual(rows, [[0, 0], [0, 0]]);
  });

  test('deleting a branch says how many tees the main loses, with Undo; deleting the main says nothing', async () => {
    await setup();
    await addRoute([{ x: 350, y: 200 }, { x: 350, y: 300 }], { prefix: 'b' });
    await addRoute([{ x: 420, y: 200 }, { x: 420, y: 300 }], { prefix: 'c' });
    await clearToasts();
    assert.deepEqual(await counts(0), [2, 0, 2, 0]);
    await ev(() => window.__app.store.setSelection({ type: 'route', id: window.__app.store.activePage().routes[1].id }));
    await t.page.locator('[data-tool=fitting]').click();
    await press('Escape');
    await press('Delete');
    assert.deepEqual(await toasts(), ['1 tee on Route 1 is no longer counted.']);
    assert.deepEqual(await counts(0), [2, 0, 1, 0]);
    await t.page.locator('#toasts .toast button', { hasText: 'Undo' }).click();
    assert.deepEqual(await counts(0), [2, 0, 2, 0]);
    await clearToasts();
    await ev(() => window.__app.store.setSelection({ type: 'route', id: window.__app.store.activePage().routes[0].id }));
    await press('Delete');
    assert.deepEqual(await toasts(), []);
  });

  test('a main traced as two routes with a branch between them keeps one tee; splitting at the junction keeps it too', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    const main = [{ x: 200, y: 200 }, { x: 600, y: 200 }];
    await viewModes.wide(main);
    await addRoute(main);
    await addRoute([{ x: 400, y: 200 }, { x: 400, y: 300 }], { prefix: 'b' });
    assert.deepEqual(await counts(0), [0, 0, 1, 0]);
    await ev(({ id }) => window.__app.store.setSelection({ type: 'route', id }), { id: (await routes())[0].id });
    await t.page.locator('.rd-split').click();
    const c = await at({ x: 400, y: 200 });
    await t.page.mouse.move(c.x, c.y, { steps: 4 });
    await t.page.mouse.click(c.x, c.y);
    await t.page.waitForTimeout(WAIT);
    const rows = await ev(async () => {
      const { pageTotals } = await import('./js/core/totals.js');
      const p = pageTotals(window.__app.store.activePage());
      return [window.__app.store.activePage().routes.length, p.teesStraight, p.teesBranch];
    });
    assert.deepEqual(rows, [3, 1, 0], 'three routes, still one tee (straight)');
  });
});

describe('joined corners', () => {
  const main = [{ x: 200, y: 200 }, { x: 500, y: 200 }, { x: 500, y: 400 }];
  const branch = [{ x: 500, y: 200 }, { x: 800, y: 200 }];
  const TO = { x: 560, y: 140 };
  const pts = async () => (await routes()).map((r) => r.points.map((p) => [Math.round(p.x), Math.round(p.y)]));
  const hintNow = async () => { await ev(() => window.__app.whenIdle()); return hint(); };

  async function joined() {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await viewModes.wide([...main, ...branch]);
    return [await addRoute(main, { prefix: 'm' }), await addRoute(branch, { prefix: 'b', color: '#c2410c' })];
  }
  /** Picks a route at a place of its own, then drags the corner where the two are joined. */
  async function dragCorner(pick, { ctrl = false } = {}) {
    await click(pick);
    const from = await at(main[1]);
    const to = await at(TO);
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(to.x, to.y, { steps: 8 });
    if (ctrl) {
      await t.page.keyboard.down('Control');
      await t.page.mouse.move(to.x + 1, to.y);
      await t.page.mouse.move(to.x, to.y);
    }
  }
  const release = async () => {
    await t.page.mouse.up();
    await t.page.keyboard.up('Control');
  };
  const moved = [Math.round(TO.x), Math.round(TO.y)];

  for (const [from, pick] of [['the main', { x: 300, y: 200 }], ['the branch', { x: 700, y: 200 }]]) {
    test(`dragging the corner from ${from} moves both, with the tee, as one undo step; Esc cancels`, async () => {
      await joined();
      const before = await pts();
      const fittings = [await counts(0), await counts(1)];
      await dragCorner(pick);
      assert.match(await hintNow(), /Joined routes move too/);
      const tee = (await symbols())[0];
      assert.ok(tee, 'the tee is drawn during the drag');
      const box = await t.page.locator('[data-layer=fittings] .marker').first().boundingBox();
      const aim = await at(TO);
      assert.ok(Math.hypot(box.x + box.width / 2 - aim.x, box.y + box.height / 2 - aim.y) < 3, 'the tee moves with the corner');
      assert.equal(await ev(() => document.querySelectorAll('[data-layer=routes] g[data-state=draft]').length), 2);
      await press('Escape');
      await t.page.mouse.up();
      assert.deepEqual(await pts(), before);

      await dragCorner(pick);
      await release();
      const [a, b] = await pts();
      assert.deepEqual([a[1], b[0]], [moved, moved]);
      const raw = await routes();
      assert.deepEqual([raw[0].points[1].x, raw[0].points[1].y], [raw[1].points[0].x, raw[1].points[0].y], 'exactly the same place');
      assert.deepEqual([await counts(0), await counts(1)], fittings);
      assert.match(await hintNow(), /Routes joined here move together/);
      await press('Control+z');
      assert.deepEqual(await pts(), before);
    });
  }

  test('pressing or letting go of Ctrl without moving the mouse changes what is shown, and that is what is placed', async () => {
    await joined();
    const before = await pts();
    const shown = () => ev(async () => { await window.__app.whenIdle(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return document.querySelectorAll('[data-layer=routes] g[data-state=draft]').length; });
    await dragCorner({ x: 700, y: 200 });
    assert.equal(await shown(), 2);
    await t.page.keyboard.down('Control');
    assert.equal(await shown(), 1);
    await t.page.keyboard.up('Control');
    assert.equal(await shown(), 2);
    await t.page.keyboard.down('Control');
    await release();
    const [a, b] = await pts();
    assert.deepEqual(a, before[0]);
    assert.deepEqual(b[0], moved);
  });

  test('a branch partway along a pipe follows when a corner of the pipe moves or a + is pulled out of it; Ctrl leaves it; one undo step', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    const spur = [{ x: 350, y: 200 }, { x: 350, y: 500 }];
    await viewModes.wide([...main, ...spur]);
    await addRoute(main, { prefix: 'm' });
    await addRoute(spur, { prefix: 's', color: '#c2410c' });
    const before = await pts();
    const fittings = [await counts(0), await counts(1)];
    await dragCorner({ x: 250, y: 200 });
    assert.match(await hintNow(), /Joined routes move too/);
    await release();
    const [a, b] = await pts();
    assert.deepEqual(a[1], moved);
    assert.deepEqual(b, [[380, 170], [350, 500]]);
    assert.deepEqual([await counts(0), await counts(1)], fittings);
    await press('Control+z');
    assert.deepEqual(await pts(), before);

    await dragCorner({ x: 250, y: 200 }, { ctrl: true });
    await release();
    assert.deepEqual((await pts())[1], before[1]);
    await press('Control+z');
    assert.deepEqual(await pts(), before);

    await click({ x: 250, y: 200 });
    const long = [{ x: 500, y: 300 }, { x: 420, y: 300 }]; // the + of the second piece: nothing is joined there
    const top = [{ x: 350, y: 200 }, { x: 350, y: 140 }];
    for (const [[from, to], follows] of [[long, false], [top, true]]) {
      const [p, q] = [await at(from), await at(to)];
      await t.page.mouse.move(p.x, p.y);
      await t.page.mouse.down();
      await t.page.mouse.move(q.x, q.y, { steps: 6 });
      await t.page.mouse.up();
      const now = await pts();
      assert.equal(now[0].length, 4);
      assert.deepEqual(now[1], follows ? [[350, 140], [350, 500]] : before[1]);
      await press('Control+z');
      assert.deepEqual(await pts(), before);
      await click({ x: 250, y: 200 });
    }
  });

  test('closing the file during a corner drag ends it without an error', async () => {
    await joined();
    await dragCorner({ x: 300, y: 200 });
    await ev(() => { const s = window.__app.store; s.removeDocument(s.activeDocId); });
    await t.page.mouse.up();
    assert.deepEqual(t.problems, []);
  });

  test('Ctrl held during the drag takes only the selected route off the corner', async () => {
    await joined();
    const before = await pts();
    await dragCorner({ x: 700, y: 200 }, { ctrl: true });
    await release();
    const [a, b] = await pts();
    assert.deepEqual(a, before[0]);
    assert.deepEqual(b[0], moved);
    assert.doesNotMatch(await hintNow(), /joined/i);
  });
});

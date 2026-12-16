// End-to-end tests for Task 6: tracing routes with the real mouse and keyboard, and editing them.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { appState, dropWaiting, launchApp, openFixtures } from './helpers.mjs';
import { driver, fixtureRoute, metresIn } from './route-helpers.mjs';

const t = {};
const { ev, routes, state, at, click, move, dblclick, press, setScale, viewModes, labelText } = driver(t);
before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1280, height: 760 } }));
  await t.page.evaluate(() => { window.__realSnapQuery = window.__app.snap.query; });
});
after(() => t.close());
afterEach(async () => {
  await t.page.keyboard.up('Shift');
  await t.page.evaluate(() => {
    const { store, tools, snap } = window.__app;
    snap.query = window.__realSnapQuery;
    tools.use('select');
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
    document.getElementById('toasts').replaceChildren();
  });
  await dropWaiting(t, () => t.page.evaluate(() => { window.__realSnapQuery = window.__app.snap.query; }));
  await t.page.evaluate(() => window.__app.whenIdle());
});

// ------------------------------------------------------------------ known routes

describe('tracing the generated routes', () => {
  const cases = [
    ['a1-landscape-1-100', 'landscape'],
    ['a4-rotated-90', 'rotated page'],
    ['negative-origin', 'negative origin'],
    ['userunit', 'UserUnit 2'],
  ];
  for (const [name, what] of cases) {
    for (const mode of ['fit', 'route', 'wide']) {
      test(`${what}, view "${mode}": clicks give the true length`, async () => {
        await openFixtures(t, name);
        const route = fixtureRoute(name);
        await setScale(route.n);
        await viewModes[mode](route.points);
        await press('t');
        assert.equal((await state()).tool, 'trace');
        for (const p of route.points.slice(0, -1)) await click(p);
        await dblclick(route.points.at(-1));

        const stored = await routes();
        assert.equal(stored.length, 1);
        assert.equal(stored[0].points.length, route.points.length, 'no corner was added twice');
        const tolerancePt = 1.5 / (await state()).viewport.scale + 0.01;
        stored[0].points.forEach((p, i) => {
          assert.ok(Math.hypot(p.x - route.points[i].x, p.y - route.points[i].y) <= tolerancePt, `corner ${i} is where it was clicked`);
        });
        const length = await ev(async () => {
          const { routeSummary } = await import('./js/core/totals.js');
          const { store } = window.__app;
          return routeSummary(store.activePage(), store.activePage().routes[0]).metres;
        });
        // each corner is within about a pixel of the true place, so allow what that means in real metres
        const allowance = (route.points.length * 1.5 * route.n * 25.4 / 72) / (await state()).viewport.scale / 1000 + 0.01;
        assert.ok(Math.abs(length - route.lengthM) <= allowance, `${length} m against ${route.lengthM} m (allowed ${allowance.toFixed(3)})`);
        assert.equal(stored[0].scaleId, (await state()).page.activeScaleId);

        const label = (await labelText())[0];
        assert.match(label, /^Route 1 · /);
        assert.ok(Math.abs(metresIn(label) - length) < 0.006, `label ${label}`);
        assert.ok(Math.abs(metresIn(await t.page.locator('.route-row .route-length').innerText()) - length) < 0.006, 'panel length');
        assert.equal((await state()).tool, 'trace', 'ready for the next route');
        assert.deepEqual(t.problems, []);
      });
    }
  }
});

describe('finishing a route', () => {
  const pts = [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 250 }];
  for (const how of ['double-click', 'Enter', 'right-click']) {
    test(`${how} finishes, adds no duplicate corner and stays in the trace tool`, async () => {
      await openFixtures(t, 'a1-landscape-1-100');
      await press('t');
      await click(pts[0]);
      await click(pts[1]);
      if (how === 'double-click') await dblclick(pts[2]);
      else {
        await click(pts[2]);
        if (how === 'Enter') await press('Enter');
        else {
          const c = await at(pts[2]);
          await t.page.mouse.click(c.x + 40, c.y + 30, { button: 'right' });
        }
      }
      const stored = await routes();
      assert.equal(stored.length, 1);
      assert.equal(stored[0].points.length, 3);
      assert.equal((await state()).tool, 'trace');
      assert.equal(await ev(() => window.__app.store.undoLabel()), 'Trace route');
      assert.equal(await t.page.locator('.route-row').count(), 1);
      // the next route can start right away and gets the next name and colour
      await click({ x: 400, y: 400 });
      await click({ x: 500, y: 400 });
      await press('Enter');
      const two = await routes();
      assert.deepEqual(two.map((r) => r.name), ['Route 1', 'Route 2']);
      assert.notEqual(two[0].color, two[1].color);
    });
  }

  test('a double-click starts only one corner, and clicking the same spot twice adds nothing', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    await dblclick({ x: 200, y: 200 });
    await press('Enter');
    assert.equal((await routes()).length, 0, 'one corner is not a route');
    await click({ x: 400, y: 200 });
    await click({ x: 400, y: 200 });
    await press('Enter');
    const [r] = await routes();
    assert.equal(r.points.length, 2, 'the repeated click added no corner');
  });

  test('the route follows the unit it is read in: paper millimetres with no scale, then metres once a scale is set', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    await click({ x: 100, y: 100 });
    await move({ x: 700, y: 100 });
    assert.match(await ev(() => { window.__app.overlay.flush(); return document.querySelector('[data-layer=trace]').textContent; }), /211\.7 mm.*Total 211\.7 mm, no scale/);
    await click({ x: 700, y: 100 });
    await press('Enter');
    assert.match((await labelText())[0], /^Route 1 · 211\.7 mm, no scale$/);
    await setScale(100);
    assert.match((await labelText())[0], /^Route 1 · 21\.17 m$/);
  });
});

describe('taking a route back', () => {
  async function drawThree() {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    for (const p of [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 250 }]) await click(p);
  }
  const draftLayerText = () => ev(() => { window.__app.overlay.flush(); return document.querySelector('[data-layer=trace]').textContent; });

  test('Backspace and Ctrl+Z remove the last corner while drawing, and the store is untouched', async () => {
    await drawThree();
    await move({ x: 300, y: 300 });
    await press('Backspace');
    assert.match(await draftLayerText(), /Total 141\.1 mm/);
    await press('Control+z');
    await move({ x: 310, y: 300 });
    assert.match(await draftLayerText(), /Total 10\d\.\d mm/);
    await press('Backspace');
    assert.equal((await routes()).length, 0);
    assert.equal(await ev(() => window.__app.store.canUndo()), false, 'nothing was committed');
    await click({ x: 100, y: 100 });
    await click({ x: 200, y: 100 });
    await press('Enter');
    assert.equal((await routes())[0].points.length, 2);
  });

  test('Esc discards the route and the toast brings it back; Ctrl+Z does too', async () => {
    await drawThree();
    await press('Escape');
    assert.equal((await routes()).length, 0);
    assert.equal((await state()).tool, 'trace');
    assert.match((await state()).toasts[0], /Route cancelled\.\s*Undo/);
    await t.page.locator('.toast-action').click();
    await press('Enter');
    assert.equal((await routes())[0].points.length, 3);
    // the same through the keyboard
    await click({ x: 100, y: 400 });
    await click({ x: 200, y: 400 });
    await click({ x: 200, y: 450 });
    await press('Escape');
    await press('Control+z');
    await press('Enter');
    assert.equal((await routes()).length, 2);
    assert.equal(await ev(() => window.__app.store.undoLabel()), 'Trace route', 'the restored route is one undo step');
  });

  test('Esc with one corner just cancels; Esc with nothing going on returns to Select', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    await click({ x: 100, y: 100 });
    await press('Escape');
    assert.deepEqual((await state()).toasts, []);
    assert.equal((await state()).tool, 'trace');
    await press('Escape');
    assert.equal((await state()).tool, 'select');
  });
});

describe('Shift and snapping', () => {
  test('Shift locks to the page axes and to 45 degrees', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    await click({ x: 100, y: 100 });
    await t.page.keyboard.down('Shift');
    await click({ x: 300, y: 112 }); // nearly horizontal
    await click({ x: 340, y: 168 }); // near 45 degrees down from there
    await t.page.keyboard.up('Shift');
    await press('Enter');
    const [r] = await routes();
    assert.ok(Math.abs(r.points[1].y - 100) < 1e-3, 'horizontal');
    const dx = r.points[2].x - r.points[1].x;
    const dy = r.points[2].y - r.points[1].y;
    assert.ok(Math.abs(dx - dy) < 1e-3 && dx > 0, '45 degrees');
  });

  test('Shift also follows the direction of the previous segment when it is closer', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    await click({ x: 100, y: 100 });
    await click({ x: 250, y: 160 }); // an odd angle, about 21.8 degrees
    await t.page.keyboard.down('Shift');
    await click({ x: 400, y: 222 }); // carries on at nearly the same angle
    await t.page.keyboard.up('Shift');
    await press('Enter');
    const [r] = await routes();
    const a1 = Math.atan2(r.points[1].y - r.points[0].y, r.points[1].x - r.points[0].x);
    const a2 = Math.atan2(r.points[2].y - r.points[1].y, r.points[2].x - r.points[1].x);
    assert.ok(Math.abs(a1 - a2) < 1e-6, 'same direction as the segment before');
  });

  test('a snap hit pulls the corner to it, and with Shift only along the locked direction', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    // a stand-in snap engine: one end point at (300, 200)
    await ev(() => {
      window.__app.snap.query = (pt, r) => (Math.hypot(pt.x - 300, pt.y - 200) <= r ? { x: 300, y: 200, kind: 'end' } : null);
    });
    await press('t');
    await click({ x: 100, y: 100 });
    await click({ x: 302, y: 201 });
    await t.page.keyboard.down('Shift');
    await click({ x: 480, y: 203 });
    await t.page.keyboard.up('Shift');
    await press('Enter');
    const [r] = await routes();
    assert.ok(Math.hypot(r.points[1].x - 300, r.points[1].y - 200) < 1e-3, 'on the hit');
    assert.ok(Math.abs(r.points[2].y - 200) < 1e-3, 'locked horizontal');
    // Shift plus a hit: the corner stays on the locked line and takes its distance from the hit
    await ev(() => {
      window.__app.snap.query = (pt, r) => (Math.hypot(pt.x - 600, pt.y - 304) <= r ? { x: 600, y: 304, kind: 'end' } : null);
    });
    await click({ x: 300, y: 300 });
    await t.page.keyboard.down('Shift');
    await click({ x: 598, y: 305 });
    await t.page.keyboard.up('Shift');
    await press('Enter');
    const last = (await routes()).at(-1);
    assert.ok(Math.abs(last.points[1].y - 300) < 1e-3 && Math.abs(last.points[1].x - 600) < 1e-3, JSON.stringify(last.points));
  });
});

describe('zooming and panning while tracing', () => {
  test('the route survives zoom and pan, and corners land where the pointer is', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    const a = { x: 200, y: 200 };
    const b = { x: 500, y: 200 };
    await click(a);
    await click(b);
    await ev(() => { const { viewport } = window.__app; viewport.zoomAt({ x: 400, y: 300 }, 3); viewport.panBy(-120, 40); });
    const before = await ev(() => window.__app.viewport.scale);
    const c = await ev(() => window.__app.viewport.toPage({ x: 450, y: 320 }));
    await click(c);
    await move(await ev(() => window.__app.viewport.toPage({ x: 500, y: 360 })));
    await ev(() => window.__app.viewport.fit());
    await press('Enter');
    const [r] = await routes();
    assert.equal(r.points.length, 3);
    assert.ok(before > 0);
    assert.ok(Math.hypot(r.points[0].x - a.x, r.points[0].y - a.y) < 0.01);
    assert.ok(Math.hypot(r.points[1].x - b.x, r.points[1].y - b.y) < 0.01);
    assert.ok(Math.hypot(r.points[2].x - c.x, r.points[2].y - c.y) < 0.05);
  });

  test('moving the pointer to the edge of the stage does not scroll the view', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ev(() => window.__app.viewport.zoomAt({ x: 100, y: 100 }, 4));
    await press('t');
    await click({ x: 50, y: 50 });
    const box = await t.page.locator('#stage').boundingBox();
    const before = await ev(() => ({ ...window.__app.viewport }).tx);
    await t.page.mouse.move(box.x + box.width - 2, box.y + box.height - 2, { steps: 4 });
    await t.page.waitForTimeout(150);
    assert.equal(await ev(() => window.__app.viewport.tx), before);
  });
});

describe('leaving a route unfinished', () => {
  const trace2 = async () => {
    await press('t');
    await click({ x: 100, y: 100 });
    await click({ x: 300, y: 100 });
  };

  test('switching page finishes a route with two corners on the page it was drawn on', async () => {
    await openFixtures(t, 'mixed-sizes');
    await trace2();
    await ev(() => { const { store } = window.__app; store.setActive(store.activeDocId, 1); });
    const s = await state();
    assert.equal(s.activePageIndex, 1);
    assert.match(s.toasts.join(' '), /unfinished route was kept as .Route 1./);
    const kept = await ev(() => { const { store } = window.__app; return store.activeDoc().pages[0].routes.map((r) => r.points.length); });
    assert.deepEqual(kept, [2]);
    assert.equal((await routes()).length, 0, 'nothing leaks onto the new page');
    assert.equal(await ev(() => window.__app.store.selection), null);
    assert.equal((await state()).tool, 'trace');
    // a corner on the new page starts a fresh route there
    await click({ x: 100, y: 100 });
    await click({ x: 200, y: 100 });
    await press('Enter');
    assert.equal((await routes()).length, 1);
  });

  test('switching tool does the same; one corner is simply dropped', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await trace2();
    await press('v');
    assert.equal((await routes()).length, 1);
    assert.match((await state()).toasts.join(' '), /kept as/);
    await press('t');
    await click({ x: 100, y: 300 });
    await press('v');
    assert.equal((await routes()).length, 1);
    assert.equal(await t.page.locator('.toast').count(), 1, 'no second message');
  });

  test('closing the tab asks first, and leaves the route in progress alone', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await trace2();
    const asked = () => ev(() => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    });
    assert.equal(await asked(), true);
    assert.equal((await routes()).length, 0, 'nothing was committed behind the question');
    await press('Enter');
    assert.equal((await routes()).length, 1, 'the route is still there to finish');
    assert.equal(await asked(), true, 'asks because the project has changed');
  });

  test('closing the file asks first when a route is in progress, even in a file with no data', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await trace2();
    await click({ x: 300, y: 300 });
    await t.page.locator('.tab-close').click();
    assert.match(await t.page.locator('dialog[open]').innerText(), /not finished/);
    await t.page.getByRole('button', { name: 'Cancel' }).click();
    assert.equal((await state()).documents.length, 1);
    await press('Enter');
    assert.equal((await routes()).length, 1, 'keeping the file keeps the route');
    // and with a new unfinished route, agreeing drops it without errors
    await click({ x: 100, y: 400 });
    await click({ x: 300, y: 400 });
    await t.page.locator('.tab-close').click();
    await t.page.locator('dialog[open] .btn-danger').click();
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 0);
    assert.deepEqual(t.problems, []);
  });
});

describe('undo and redo', () => {
  test('every change is one labelled step', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    await click({ x: 100, y: 100 });
    await click({ x: 300, y: 100 });
    await press('Enter');
    const labels = () => ev(() => ({ undo: window.__app.store.undoLabel(), redo: window.__app.store.redoLabel() }));
    assert.deepEqual(await labels(), { undo: 'Trace route', redo: null });
    await press('Control+z');
    assert.equal((await routes()).length, 0);
    assert.equal(await t.page.locator('.route-row').count(), 0);
    assert.deepEqual(await labels(), { undo: null, redo: 'Trace route' });
    await press('Control+y');
    assert.equal((await routes()).length, 1);
    assert.equal(await t.page.locator('.route-row').count(), 1);
    assert.match(await t.page.locator('#btn-undo').getAttribute('title'), /Undo Trace route/);
  });
});

describe('double-click, Shift and history while drawing', () => {
  const corners = async () => (await routes()).map((r) => r.points.map((p) => [Math.round(p.x), Math.round(p.y)]));

  test('Shift + double-click does not add a corner that was never clicked', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    await click({ x: 200, y: 200 });
    await t.page.keyboard.down('Shift');
    await dblclick({ x: 500, y: 225 });
    await t.page.keyboard.up('Shift');
    assert.deepEqual(await corners(), [[[200, 200], [500, 200]]]);
  });

  test('a double-click next to a snap hit adds one corner, not two', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ev(() => {
      let calls = 0;
      window.__app.snap.query = (pt) => (calls++ % 2 === 0 ? { x: 500, y: 200, kind: 'end' } : null);
    });
    await press('t');
    await click({ x: 200, y: 200 });
    await dblclick({ x: 508, y: 204 });
    assert.equal((await routes())[0].points.length, 2);
  });

  test('Shift held while another tool was active does not stick when trace starts again', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    await t.page.keyboard.down('Shift');
    await press('v');
    await t.page.keyboard.up('Shift');
    await press('t');
    await click({ x: 100, y: 100 });
    await click({ x: 500, y: 460 });
    await press('Enter');
    const [r] = await routes();
    assert.ok(Math.hypot(r.points[1].x - 500, r.points[1].y - 460) < 0.05, JSON.stringify(r.points[1]));
  });

  test('the Undo and Redo buttons take corners off and put them back while drawing; finished routes are safe', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    await click({ x: 100, y: 100 });
    await click({ x: 300, y: 100 });
    await press('Enter');
    await click({ x: 100, y: 300 });
    await click({ x: 300, y: 300 });
    await click({ x: 300, y: 500 });
    await t.page.locator('#btn-undo').click();
    assert.equal((await routes()).length, 1, 'the finished route stays');
    assert.equal(await t.page.locator('#btn-redo').isDisabled(), false);
    assert.match(await t.page.locator('#btn-undo').getAttribute('title'), /Undo last corner/);
    await t.page.locator('#btn-redo').click();
    await press('Enter');
    assert.deepEqual(await corners(), [[[100, 100], [300, 100]], [[100, 300], [300, 300], [300, 500]]]);
    await t.page.locator('#btn-undo').click();
    assert.equal((await routes()).length, 1, 'now Undo is the store again: the second route goes');
  });

  test('Ctrl+Y puts back a corner taken off with Ctrl+Z, and a new corner ends redo', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    await click({ x: 100, y: 100 });
    await click({ x: 300, y: 100 });
    await click({ x: 300, y: 300 });
    await press('Control+z');
    await press('Control+y');
    await press('Control+z');
    await click({ x: 500, y: 100 });
    await press('Control+y');
    await press('Enter');
    assert.deepEqual(await corners(), [[[100, 100], [300, 100], [500, 100]]]);
    assert.equal(await ev(() => window.__app.store.canRedo()), false);
  });

  test('undo while carrying on a route cannot change the stored route under it', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ev(async () => {
      const { createRoute, createRoutePt } = await import('./js/core/model.js');
      const { store } = window.__app;
      const pts = [{ x: 200, y: 200 }, { x: 400, y: 200 }];
      store.commit(store.activeDocId, 'Add route', (d) => d.pages[0].routes.push(createRoute({ name: 'R', color: '#00a152', points: pts.map((p, i) => createRoutePt({ id: `q${i}`, ...p })) })));
      store.commit(store.activeDocId, 'Extend route', (d) => d.pages[0].routes[0].points.push(createRoutePt({ id: 'q2', x: 400, y: 400 })));
    });
    await press('v');
    await click({ x: 300, y: 200 });
    await dblclick({ x: 400, y: 400 });
    await click({ x: 600, y: 400 });
    await t.page.locator('#btn-undo').click();
    await click({ x: 600, y: 600 });
    await press('Enter');
    assert.deepEqual(await corners(), [[[200, 200], [400, 200], [400, 400], [600, 600]]]);
  });

  test('Esc, then starting another route, removes the toast whose Undo would do nothing', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await press('t');
    for (const p of [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 300 }]) await click(p);
    await press('Escape');
    assert.equal(await t.page.locator('.toast-action').count(), 1);
    await click({ x: 500, y: 500 });
    assert.equal(await t.page.locator('.toast-action').count(), 0);
  });
});

describe('what the route covers', () => {
  test('a dark pipe stays visible under a finished route and one being drawn', async () => {
    await openFixtures(t, 'a3-portrait-single-line');
    const route = fixtureRoute('a3-portrait-single-line');
    const [a, b] = route.points; // a vertical black single line
    await ev(({ a, b }) => {
      const { viewport } = window.__app;
      const w = viewport.stageWidth / 2.67;
      viewport.fitRect({ x: a.x - w / 2, y: (a.y + b.y) / 2 - w / 3, width: w, height: w * 0.66 });
    }, { a, b });
    const scale = await ev(() => window.__app.viewport.scale);
    assert.ok(scale > 2.2 && scale < 3.4, `about 200% (${scale})`);
    await press('t');
    await click(a);
    await click(b);
    const middle = { x: a.x, y: (a.y + b.y) / 2 };
    const darkest = async () => {
      const c = await at(middle);
      const png = await t.page.screenshot({ clip: { x: c.x - 6, y: c.y - 6, width: 12, height: 12 } });
      return ev(async (b64) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const cv = new OffscreenCanvas(img.width, img.height);
        const cx = cv.getContext('2d');
        cx.drawImage(img, 0, 0);
        const d = cx.getImageData(0, 0, img.width, img.height).data;
        let min = 255;
        for (let i = 0; i < d.length; i += 4) min = Math.min(min, 0.3 * d[i] + 0.6 * d[i + 1] + 0.1 * d[i + 2]);
        return min;
      }, png.toString('base64'));
    };
    await move({ x: a.x + 80, y: middle.y });
    const drawing = await darkest();
    await press('Enter');
    await move({ x: a.x + 80, y: middle.y + 90 });
    const finished = await darkest();
    assert.ok(drawing < 70, `pipe shows while drawing (${drawing})`);
    assert.ok(finished < 70, `pipe shows under the finished route (${finished})`);
  });
});

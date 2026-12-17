// End-to-end tests for Task 17 fixes: a click near a tee means that tee, messages go when the page changes and are not
// repeated. Real mouse clicks and key presses throughout.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, openFixtures } from './helpers.mjs';
import { driver } from './route-helpers.mjs';

const t = {};
const { ev, routes, at, click, press, setScale, addRoute, viewModes } = driver(t);
before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1400, height: 800 } }));
});
after(async () => {
  assert.deepEqual(t.problems, [], 'no console errors or failed requests');
  await t.close();
});
afterEach(async () => {
  await ev(() => {
    const { store, tools } = window.__app;
    tools.use('select');
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
    document.getElementById('toasts').replaceChildren();
  });
  await ev(() => window.__app.whenIdle());
});

const MAIN = [{ x: 200, y: 200 }, { x: 800, y: 200 }];
const WAIT = 560; // past the double-click windows of the tools
const toasts = () => ev(() => [...document.querySelectorAll('#toasts .toast')].map((n) => n.firstChild.textContent));
const hint = () => t.page.locator('#status-hint').innerText();
const markers = () => ev(() => window.__app.store.activePage().routes.map((r) => r.markers.length));
const ring = () => ev(() => { window.__app.overlay.flush(); return document.querySelectorAll('[data-layer=fitting] circle').length; });

/** Real mouse: pointer to a page point plus a screen offset, then a click. */
async function clickNear(p, dx = 0, dy = 0) {
  const c = await at(p);
  await t.page.mouse.move(c.x + dx, c.y + dy, { steps: 3 });
  await t.page.mouse.click(c.x + dx, c.y + dy);
  await t.page.waitForTimeout(WAIT);
}
async function hoverNear(p, dx, dy) {
  const c = await at(p);
  await t.page.mouse.move(c.x + dx, c.y + dy, { steps: 3 });
}
async function junction() {
  await openFixtures(t, 'a1-landscape-1-100');
  await setScale(100);
  await viewModes.wide([...MAIN, { x: 500, y: 400 }]);
  await addRoute(MAIN);
  await press('t');
  await click({ x: 500, y: 200 });
  await t.page.mouse.dblclick(...Object.values(await at({ x: 500, y: 330 })));
  await t.page.waitForTimeout(WAIT);
  await ev(() => document.getElementById('toasts').replaceChildren());
  await press('f');
}

describe('a click near a tee means that tee', () => {
  test('beside an automatic tee, on the branch or the main, nothing is placed; hint and ring show it first', async () => {
    await junction();
    assert.equal((await routes()).length, 2);
    for (const [dx, dy] of [[0, 9], [9, 0], [-9, 0], [0, 12]]) {
      await hoverNear({ x: 500, y: 200 }, dx, dy);
      assert.match(await hint(), /^Counted automatically because Route 2 starts here\. Zoom in to place another tee here\.$/);
      assert.ok((await ring()) > 0, 'a ring marks the tee before the click');
      await clickNear({ x: 500, y: 200 }, dx, dy);
      assert.deepEqual(await markers(), [0, 0], `nothing placed at ${dx},${dy}`);
      assert.deepEqual(await toasts(), ['Counted automatically because Route 2 starts here.']);
    }
  });

  test('the selected branch is not the target within reach of its own end at a junction', async () => {
    await junction();
    await ev(() => { const { store } = window.__app; store.setSelection({ type: 'route', id: store.activePage().routes[1].id }); });
    await clickNear({ x: 500, y: 200 }, 0, 10);
    assert.deepEqual(await markers(), [0, 0]);
  });

  test('beside a tee placed by hand, a click removes it and never adds a second one', async () => {
    await junction();
    await clickNear({ x: 700, y: 200 });
    assert.deepEqual(await markers(), [1, 0]);
    await hoverNear({ x: 700, y: 200 }, 10, 0);
    assert.match(await hint(), /^Click to remove this tee\. Zoom in to place another tee here\.$/);
    await clickNear({ x: 700, y: 200 }, 10, 0);
    assert.deepEqual(await markers(), [0, 0]);
  });

  test('zoomed in so the symbols are apart, a second tee can be placed', async () => {
    await junction();
    await clickNear({ x: 700, y: 200 });
    await viewModes.route([{ x: 690, y: 190 }, { x: 740, y: 210 }]);
    await clickNear({ x: 730, y: 200 });
    assert.deepEqual(await markers(), [2, 0]);
  });

  test('away from a tee the selected-route rule still holds', async () => {
    await junction();
    await clickNear({ x: 650, y: 200 });
    assert.deepEqual(await markers(), [1, 0]);
  });

  test('clicking an automatic tee three times shows one message', async () => {
    await junction();
    for (let i = 0; i < 3; i++) await clickNear({ x: 500, y: 200 }, 0, 6);
    assert.deepEqual(await toasts(), ['Counted automatically because Route 2 starts here.']);
  });
});

describe('messages follow the page', () => {
  test('a scale message goes when the page changes', async () => {
    await openFixtures(t, 'mixed-sizes');
    await t.page.locator('#panel-scale input').fill('100');
    await t.page.locator('#panel-scale').getByRole('button', { name: 'Set' }).click();
    assert.deepEqual(await toasts(), ['Scale 1:100 set for this page.']);
    await press('PageDown');
    await t.page.waitForTimeout(100);
    assert.deepEqual(await toasts(), []);
  });
});

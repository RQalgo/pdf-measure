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
/** Places a tee with two real clicks: one near the route to pin it, one 40 px below to say which way it points. */
async function placeNear(p, dx = 0, dy = 0) {
  const c = await at(p);
  await t.page.mouse.move(c.x + dx, c.y + dy, { steps: 3 });
  await t.page.mouse.click(c.x + dx, c.y + dy);
  await t.page.mouse.move(c.x + dx, c.y + dy + 40, { steps: 3 });
  await t.page.mouse.click(c.x + dx, c.y + dy + 40);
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
  await t.page.locator('[data-tool=fitting]').click();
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
    await placeNear({ x: 700, y: 200 });
    assert.deepEqual(await markers(), [1, 0]);
    await hoverNear({ x: 700, y: 200 }, 10, 0);
    assert.match(await hint(), /^Click to remove this tee\. Zoom in to place another tee here\.$/);
    await clickNear({ x: 700, y: 200 }, 10, 0);
    assert.deepEqual(await markers(), [0, 0]);
  });

  test('zoomed in so the symbols are apart, a second tee can be placed', async () => {
    await junction();
    await placeNear({ x: 700, y: 200 });
    await viewModes.route([{ x: 690, y: 190 }, { x: 740, y: 210 }]);
    await placeNear({ x: 730, y: 200 });
    assert.deepEqual(await markers(), [2, 0]);
  });

  test('away from a tee the selected-route rule still holds', async () => {
    await junction();
    await placeNear({ x: 650, y: 200 });
    assert.deepEqual(await markers(), [1, 0]);
  });

  test('clicking an automatic tee three times shows one message', async () => {
    await junction();
    for (let i = 0; i < 3; i++) await clickNear({ x: 500, y: 200 }, 0, 6);
    assert.deepEqual(await toasts(), ['Counted automatically because Route 2 starts here.']);
  });
});

describe('a tee on another route', () => {
  /** A pipe beside Route 1, `px` screen pixels below it. */
  async function neighbour(px) {
    const scale = await ev(() => window.__app.viewport.scale);
    const id = await addRoute([{ x: 200, y: 200 + px / scale }, { x: 800, y: 200 + px / scale }], { prefix: 'n', name: 'Pipe B' });
    return { id, y: 200 + px / scale };
  }
  const select = (id) => ev((id) => window.__app.store.setSelection({ type: 'route', id }), id);

  test('an automatic tee of Route 1 does not stop a tee on the selected pipe beside it', async () => {
    await junction();
    const b = await neighbour(5);
    await select(b.id);
    await hoverNear({ x: 500, y: b.y }, 0, 0);
    assert.equal(await hint(), 'Click a route to place a tee, then click where its branch points. Click a tee to remove it. Esc leaves the tool.');
    await placeNear({ x: 500, y: b.y });
    assert.deepEqual(await markers(), [0, 0, 1], 'the tee went on the selected pipe');
  });

  test('a hand tee of Route 1 does not take the click from the selected pipe beside it', async () => {
    await junction();
    await placeNear({ x: 700, y: 200 });
    assert.deepEqual(await markers(), [1, 0]);
    const b = await neighbour(10);
    await select(b.id);
    await placeNear({ x: 700, y: b.y });
    assert.deepEqual(await markers(), [1, 0, 1]);
  });

  test('with nothing selected the zone stays: the click removes the neighbour tee', async () => {
    await junction();
    await placeNear({ x: 700, y: 200 });
    const b = await neighbour(10);
    await ev(() => window.__app.store.setSelection(null));
    await clickNear({ x: 700, y: b.y });
    assert.deepEqual(await markers(), [0, 0, 0]);
  });

  test('the zoom-in hint shows only when zooming in would separate the pointer from the tee', async () => {
    await junction();
    await hoverNear({ x: 500, y: 200 }, 0, 0);
    assert.equal(await hint(), 'Counted automatically because Route 2 starts here.', 'on the tee itself');
    await hoverNear({ x: 500, y: 200 }, 8, 0);
    assert.match(await hint(), /Zoom in to place another tee here\.$/);
    await placeNear({ x: 700, y: 200 });
    await hoverNear({ x: 700, y: 200 }, 0, 0);
    assert.equal(await hint(), 'Click to remove this tee.');
  });
});

describe('messages follow the page', () => {
  test('a scale message goes when the page changes', async () => {
    await openFixtures(t, 'mixed-sizes');
    await t.page.locator('#panel-scale input').click();
    await t.page.keyboard.type('100');
    await t.page.keyboard.press('Enter');
    assert.deepEqual(await toasts(), ['Scale 1:100 set for this page.']);
    await press('PageDown');
    await t.page.waitForTimeout(100);
    assert.deepEqual(await toasts(), []);
  });
});

describe('toasts', () => {
  test('an Undo message for a route deleted on another page stays when the page changes, and its Undo works', async () => {
    await openFixtures(t, 'mixed-sizes');
    await setScale(100, 0);
    await ev(() => { const { store } = window.__app; store.setActive(store.activeDocId, 1); });
    await setScale(100, 1);
    await addRoute([{ x: 200, y: 200 }, { x: 500, y: 200 }]);
    await ev(() => { const { store } = window.__app; store.setActive(store.activeDocId, 0); });
    await t.page.locator('.route-row .route-delete').first().click();
    await t.page.waitForTimeout(200);
    assert.deepEqual((await toasts()).map((x) => x.replace(/\s.*$/, '')), ['Deleted']);
    await press('PageDown');
    await t.page.waitForTimeout(100);
    assert.equal((await toasts()).length, 1, 'still there on the next page');
    await t.page.locator('#toasts .toast-action', { hasText: 'Undo' }).click();
    await t.page.waitForTimeout(200);
    assert.equal(await ev(() => window.__app.store.activePage().routes.length), 1, 'the route is back');
  });

  test('an error shown twice is one message, and the new one is a fresh alert', async () => {
    await ev(() => {
      const { toast } = window.__app;
      window.__mark = null;
      toast.error('The drawing could not be drawn.');
      window.__mark = document.querySelector('#toasts .toast');
      toast.error('The drawing could not be drawn.');
    });
    assert.equal(await ev(() => document.querySelectorAll('#toasts .toast').length), 1);
    assert.equal(await ev(() => document.querySelector('#toasts .toast') !== window.__mark), true, 'a new node, so it is announced again');
    assert.equal(await ev(() => document.querySelector('#toasts .toast').getAttribute('role')), 'alert');
  });

  test('an error stays when the page changes', async () => {
    await openFixtures(t, 'mixed-sizes');
    await ev(() => window.__app.toast.error('Something went wrong here.'));
    await press('PageDown');
    await t.page.waitForTimeout(100);
    assert.deepEqual(await toasts(), ['Something went wrong here.']);
  });
});

import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, rgb } from 'pdf-lib';
import { FIXTURES, appState, launchApp, openFixtures, waitIdle } from './helpers.mjs';

const length = (r) => r.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - r[i].x, q.y - r[i].y), 0);
const pagePoints = (route) => route.points.map(({ x, y }) => ({ x, y }));

let t;
before(async () => { t = await launchApp({ viewport: { width: 1280, height: 800 } }); });
after(async () => { await t.close(); });

/** Shows a page point in the middle and clicks it. */
async function clickAt(p) {
  await t.page.evaluate((p) => window.__app.viewport.fitRect({ x: p.x - 100, y: p.y - 60, width: 200, height: 120 }), p);
  await waitIdle(t);
  const at = await t.page.evaluate((p) => {
    const s = window.__app.viewport.toScreen(p), b = document.getElementById('stage').getBoundingClientRect();
    return { x: s.x + b.x, y: s.y + b.y };
  }, p);
  await t.page.mouse.click(at.x, at.y);
}
const button = (n) => t.page.locator(`[data-tool=auto-${n}]`);
const bar = () => t.page.locator('.auto-bar');
const finished = () => t.page.waitForFunction(() => window.__app.tools.active.id === 'select', null, { timeout: 30000 });
const toastWith = (text) => t.page.locator('.toast', { hasText: text }).waitFor({ timeout: 30000 });
/** The overlay is drawn a moment after a change. */
const rings = (n) => t.page.waitForFunction((n) => document.querySelectorAll('.auto-mark').length === n, n, { timeout: 5000 });
const routes = async () => (await appState(t)).page.routes;

async function auto(n, p) {
  await button(n).click();
  await clickAt(p);
  await finished();
  return routes();
}
async function show(name) {
  if (!(await appState(t)).documents.some((d) => d.name === FIXTURES[name].file)) await openFixtures(t, name);
  await t.page.evaluate((file) => window.__app.store.setActive(window.__app.store.project.documents.find((d) => d.name === file).id, 0), FIXTURES[name].file);
  await waitIdle(t);
}
/** A point on the longest straight piece of a route, off its middle. */
function onRoute(points) {
  let best = 1;
  for (let i = 1; i < points.length; i++) if (length(points.slice(i - 1, i + 1)) > length(points.slice(best - 1, best + 1))) best = i;
  const [a, b] = [points[best - 1], points[best]];
  return { x: a.x * 0.45 + b.x * 0.55, y: a.y * 0.45 + b.y * 0.55 };
}

describe('known routes on the generated drawings', () => {
  for (const name of ['a1-landscape-1-100', 'a3-portrait-single-line', 'dashed-pipes', 'double-no-centreline', 'a4-rotated-90', 'negative-origin', 'curves-and-transforms', 'userunit']) {
    test(name, async () => {
      await show(name);
      for (const known of FIXTURES[name].pages[0].routes) {
        for (const n of [1, 2]) {
          const found = await auto(n, onRoute(known.points));
          assert.equal(found.length, 1, `${known.name}, method ${n}`);
          const got = length(pagePoints(found[0])), want = length(known.points);
          assert.ok(Math.abs(got - want) < 3.2, `${known.name}, method ${n}: ${got.toFixed(1)}, not ${want.toFixed(1)}`);
          await t.page.keyboard.press('Control+z');
          assert.equal((await routes()).length, 0, 'one undo takes all of it back');
        }
      }
    });
  }

  test('from the picture alone', async () => {
    await show('a3-portrait-single-line');
    const known = FIXTURES['a3-portrait-single-line'].pages[0].routes[0];
    const found = await auto(3, onRoute(known.points));
    assert.equal(found.length, 1);
    assert.ok(Math.abs(length(pagePoints(found[0])) - length(known.points)) < 2);
    await t.page.keyboard.press('Control+z');
  });
});

describe('the buttons, the bar and the messages', () => {
  /** A blue main of 400 pt with a branch of 100 pt, and further on, behind a black valve, 150 pt more. All invented. */
  async function sheet() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([842, 595]);
    const blue = rgb(0, 0.3, 0.8), black = rgb(0, 0, 0);
    const line = (x0, y0, x1, y1, color = blue, thickness = 0.8) => page.drawLine({ start: { x: x0, y: 595 - y0 }, end: { x: x1, y: 595 - y1 }, color, thickness });
    line(100, 300, 500, 300);
    line(250, 300, 250, 200);
    line(510, 300, 660, 300);
    for (const [a, b] of [[500, 510], [510, 500]]) {
      line(a, 296, b, 304, black, 0.3);
      line(a, 296, a, 304, black, 0.3);
    }
    return { name: 'Invented pipes.pdf', buffer: Buffer.from(await doc.save()) };
  }
  const MAIN = { x: 180, y: 300 };

  before(async () => { await openFixtures(t, await sheet()); });
  beforeEach(async () => {
    await t.page.evaluate(() => {
      const { store, tools } = window.__app;
      store.setActive(store.project.documents.find((d) => d.name === 'Invented pipes.pdf').id, 0);
      tools.use('select');
      while (store.activePage().routes.length && store.canUndo()) store.undo();
      document.querySelectorAll('#toasts .toast').forEach((n) => n.click());
    });
    await waitIdle(t);
    assert.equal((await routes()).length, 0);
  });

  test('three buttons right of Trace, each with its number; one click traces, then the tool is off again', async () => {
    const order = await t.page.locator('#topbar-tools [data-tool]').evaluateAll((all) => all.map((b) => b.dataset.tool));
    assert.deepEqual(order.slice(0, 5), ['select', 'trace', 'auto-1', 'auto-2', 'auto-3']);
    assert.deepEqual(await t.page.locator('.tool-number').allInnerTexts(), ['1', '2', '3']);
    assert.equal(await bar().isVisible(), false);
    await button(2).click();
    assert.equal(await button(2).getAttribute('aria-pressed'), 'true');
    assert.match(await bar().innerText(), /Auto-trace 2/);
    await clickAt(MAIN);
    await finished();
    const found = await routes();
    assert.deepEqual(found.map((r) => Math.round(length(pagePoints(r)))), [560, 100], 'over the valve, with the branch');
    await toastWith('Auto-trace 2: 2 routes');
    const state = await t.page.evaluate(() => window.__app.store.selection);
    assert.deepEqual([state.type, state.id], ['route', found[0].id], 'the main is selected');
    assert.equal(await bar().isVisible(), false);
    // The next click selects as usual; it traces nothing.
    await clickAt({ x: 700, y: 500 });
    assert.equal((await routes()).length, 2);
    assert.match(await t.page.locator('#panel-totals').innerText(), /1 tee \(straight\)/);
  });

  test('Safe stops at the valve in another colour and rings the spot; Aggressive goes on; the choice stays', async () => {
    await auto(1, MAIN);
    assert.deepEqual((await routes()).map((r) => Math.round(length(pagePoints(r)))), [400, 100]);
    await toastWith('It stopped at 1 unclear spot.');
    assert.match(await bar().innerText(), /1 unclear spot/);
    await rings(1);
    await bar().getByRole('button', { name: 'Next spot' }).click();
    const middle = await t.page.evaluate(() => {
      const { viewport } = window.__app;
      return viewport.toPage({ x: viewport.stageWidth / 2, y: viewport.stageHeight / 2 });
    });
    assert.ok(Math.hypot(middle.x - 505, middle.y - 300) < 3, 'the view goes to the spot');
    await t.page.keyboard.press('Control+z');
    assert.equal(await bar().isVisible(), false, 'undone: the rings go too');
    await rings(0);

    await button(1).click();
    await bar().getByRole('button', { name: 'Aggressive' }).click();
    await clickAt(MAIN);
    await finished();
    assert.deepEqual((await routes()).map((r) => Math.round(length(pagePoints(r)))), [560, 100]);
    await button(3).click();
    assert.equal(await bar().getByRole('button', { name: 'Aggressive' }).getAttribute('aria-pressed'), 'true');
    await bar().getByRole('button', { name: 'Safe' }).click();
    await t.page.keyboard.press('Escape');
    assert.equal((await appState(t)).tool, 'select');
  });

  test('Clear takes the rings away and leaves the routes', async () => {
    await auto(1, MAIN);
    await bar().getByRole('button', { name: 'Take the rings away' }).click();
    assert.equal(await bar().isVisible(), false);
    await rings(0);
    assert.equal((await routes()).length, 2);
  });

  test('a pipe that has its routes is not traced twice', async () => {
    await auto(2, MAIN);
    await button(2).click();
    await clickAt(MAIN);
    await toastWith('This pipe already has routes');
    assert.equal((await routes()).length, 2);
    assert.equal((await appState(t)).tool, 'auto-2', 'the tool waits for another click');
  });

  test('a click on empty paper says so, and the tool stays on', async () => {
    await button(1).click();
    await clickAt({ x: 700, y: 500 });
    await toastWith('No pipe found here');
    assert.equal((await appState(t)).tool, 'auto-1');
  });

  test('Cancel and Escape stop it, and the next click works', async () => {
    for (const stop of [() => bar().getByRole('button', { name: 'Cancel' }).click(), () => t.page.keyboard.press('Escape')]) {
      // A page that never gives its lines, so that there is something to stop.
      await t.page.evaluate(() => {
        const { store } = window.__app;
        const real = Worker.prototype.postMessage;
        window.__realPost = real;
        Worker.prototype.postMessage = function post(data, ...rest) {
          if (data?.type !== 'trace') real.call(this, data, ...rest);
        };
        return store.activeDocId;
      });
      await button(1).click();
      await clickAt(MAIN);
      await bar().getByText('Tracing').waitFor();
      await stop();
      await bar().getByText('Click a pipe').waitFor();
      await t.page.evaluate(() => { Worker.prototype.postMessage = window.__realPost; });
      assert.equal((await routes()).length, 0);
      await clickAt(MAIN);
      await finished();
      assert.equal((await routes()).length, 2);
      await t.page.keyboard.press('Control+z');
    }
  });

  test('a scan has no lines: methods 1 and 2 point to method 3', async () => {
    await show('scan');
    await button(1).click();
    await clickAt({ x: 119, y: 300 });
    await toastWith('try Auto-trace 3');
    await t.page.keyboard.press('Escape');
  });

  test('another page while a tool is on: the next click traces there', async () => {
    await button(1).click();
    await show('a3-portrait-single-line');
    const known = FIXTURES['a3-portrait-single-line'].pages[0].routes[0];
    await clickAt(onRoute(known.points));
    await finished();
    assert.equal((await routes()).length, 1);
    await t.page.keyboard.press('Control+z');
  });

  test('no errors on the way', () => assert.deepEqual(t.problems, []));
});

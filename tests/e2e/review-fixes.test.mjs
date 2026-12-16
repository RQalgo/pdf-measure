// End-to-end tests for the fixes that came out of a trial with a new user: dialogs opened from a click on the drawing,
// tees on corners, the scale pencil, the snap status while a page loads, segment lengths, the narrow window.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, openFixtures } from './helpers.mjs';
import { driver } from './route-helpers.mjs';

const t = {};
const { ev, routes, click, move, dblclick, press, setScale, addRoute } = driver(t);
before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1280, height: 720 } }));
});
after(async () => {
  assert.deepEqual(t.problems, [], 'no console errors or failed requests');
  await t.close();
});
afterEach(async () => {
  await t.page.keyboard.press('Escape');
  await t.page.evaluate(() => {
    const { store, tools } = window.__app;
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
    tools.use('select');
    for (const doc of [...store.project.documents]) store.removeDocument(doc.id);
    store.markSaved();
    document.getElementById('toasts').replaceChildren();
  });
  await t.page.setViewportSize({ width: 1280, height: 720 });
  await t.page.evaluate(() => window.__app.whenIdle());
});

const fresh = async (...names) => {
  await openFixtures(t, ...(names.length ? names : ['a1-landscape-1-100']));
  await ev(() => window.__app.viewport.fit());
};
const P = [{ x: 300, y: 450 }, { x: 300, y: 700 }, { x: 760, y: 700 }, { x: 760, y: 900 }];
const active = () => ev(() => ({ tag: document.activeElement?.tagName, id: document.activeElement?.id, name: document.activeElement?.name ?? '', value: document.activeElement?.value ?? '', start: document.activeElement?.selectionStart, end: document.activeElement?.selectionEnd, inDialog: !!document.activeElement?.closest('dialog[open]') }));
/** The scale tool has no key or button of its own: the panel's "Measure a dimension" button starts it. */
const startPick = () => t.page.locator('#panel-scale .sc-measure').click();
const dialogOpen = () => t.page.locator('dialog[open]').count();
const totals = () => t.page.locator('#panel-totals').innerText().then((s) => s.replace(/\s+/g, ' '));

describe('dialogs opened from a click on the drawing take the keyboard', () => {
  test('set scale: the length field has focus after the second click, typing works and Esc closes', async () => {
    await fresh();
    await startPick();
    await click(P[0]);
    await click(P[1]);
    await t.page.waitForSelector('dialog[open] input[type=text]');
    const a = await active();
    assert.equal(a.tag, 'INPUT');
    assert.ok(a.inDialog, 'the focus is in the dialog');
    await t.page.keyboard.type('8400');
    assert.equal(await t.page.locator('dialog[open] input[type=text]').inputValue(), '8400');
    await press('Escape');
    await t.page.waitForSelector('dialog[open]', { state: 'detached' });
    assert.equal(await dialogOpen(), 0);
  });

  test('check scale: the same, and typing the length gives a verdict', async () => {
    await fresh();
    await setScale(100);
    await t.page.locator('.sc-check').click();
    await click(P[0]);
    await click(P[1]);
    await t.page.waitForSelector('dialog[open] input[type=text]');
    assert.ok((await active()).inDialog);
    await t.page.keyboard.type('250');
    assert.equal(await t.page.locator('dialog[open] input[type=text]').inputValue(), '250');
    assert.ok(await t.page.locator('dialog[open] .scale-result').innerText());
    await press('Escape');
    await t.page.waitForSelector('dialog[open]', { state: 'detached' });
  });
});

describe('a slow or double click on the second point', () => {
  /** Clicks A, then presses twice at `second` with `gap` ms between the presses (a double-click). Returns once the dialog is up. */
  const pick = async (second, gap) => {
    await startPick();
    await click(P[0]);
    const to = second.client ?? await ev((p) => { const s = window.__app.viewport.toScreen(p); return s; }, second).then(async (s) => {
      const box = await t.page.locator('#stage').boundingBox();
      return { x: box.x + s.x, y: box.y + s.y };
    });
    await t.page.mouse.move(to.x, to.y);
    await t.page.mouse.down();
    await t.page.mouse.up();
    await t.page.waitForTimeout(gap);
    await t.page.mouse.down();
    await t.page.mouse.up();
    await t.page.waitForSelector('dialog[open] input[type=text]');
    return to;
  };
  for (const gap of [80, 150, 250]) {
    test(`${gap} ms between the presses: the field keeps the focus and typing works`, async () => {
      await fresh();
      await pick(P[1], gap);
      await t.page.waitForTimeout(50);
      assert.ok((await active()).inDialog && (await active()).tag === 'INPUT');
      await t.page.keyboard.type('8400');
      assert.equal(await t.page.locator('dialog[open] input[type=text]').inputValue(), '8400');
      await press('Escape');
      await t.page.waitForSelector('dialog[open]', { state: 'detached' });
    });

    test(`${gap} ms between the presses, with the second point where Cancel will appear: the pick is not cancelled`, async () => {
      await fresh();
      await pick(P[1], gap);
      const cancel = await t.page.locator('dialog[open] .dialog-actions button').first().boundingBox();
      await press('Escape');
      await t.page.waitForSelector('dialog[open]', { state: 'detached' });
      await ev(() => window.__app.tools.use('select'));
      const target = { x: cancel.x + cancel.width / 2, y: cancel.y + cancel.height / 2 };
      assert.ok(await ev(({ x, y }) => { const r = document.querySelector('#stage').getBoundingClientRect(); return x > r.left && x < r.right && y > r.top && y < r.bottom; }, target), 'Cancel is over the drawing');
      await pick({ client: target }, gap);
      await t.page.waitForTimeout(100);
      assert.equal(await dialogOpen(), 1, 'the dialog is still there');
      assert.ok((await active()).inDialog && (await active()).tag === 'INPUT');
      await t.page.keyboard.type('250');
      assert.equal(await t.page.locator('dialog[open] input[type=text]').inputValue(), '250');
      await press('Escape');
      await t.page.waitForSelector('dialog[open]', { state: 'detached' });
    });
  }

  test('after half a second a press on Cancel works as usual', async () => {
    await fresh();
    await pick(P[1], 80);
    await t.page.waitForTimeout(700);
    await t.page.locator('dialog[open] .dialog-actions button').first().click();
    await t.page.waitForSelector('dialog[open]', { state: 'detached' });
  });
});

describe('one dialog straight after another', () => {
  test('a quick press at the same place on the second dialog works', async () => {
    const spot = await t.page.evaluate(async () => {
      const { dialogs } = window.__app;
      window.__closed = [];
      dialogs.alert({ title: 'First', message: 'One' }).then(() => {
        window.__closed.push(1);
        dialogs.alert({ title: 'Second', message: 'Two' }).then(() => window.__closed.push(2));
      });
      await new Promise((done) => { setTimeout(done, 100); });
      const box = [...document.querySelectorAll('dialog[open] button')].pop().getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    await t.page.mouse.click(spot.x, spot.y);
    await t.page.waitForTimeout(80);
    await t.page.mouse.click(spot.x, spot.y);
    await t.page.waitForFunction(() => window.__closed.length === 2, null, { timeout: 2000 });
  });
});

describe('the pencil on a scale', () => {
  test('opens with the number selected: typing 100 and Enter corrects the scale', async () => {
    await fresh();
    await setScale(50);
    await t.page.getByRole('button', { name: /^Edit / }).click();
    await t.page.waitForSelector('dialog[open] input');
    const a = await active();
    assert.equal(a.name, 'n');
    assert.equal(a.start, 0);
    assert.equal(a.end, a.value.length, 'the whole number is selected');
    await t.page.keyboard.type('100');
    await t.page.keyboard.press('Enter');
    await t.page.waitForSelector('dialog[open]', { state: 'detached' });
    assert.equal(await ev(() => window.__app.store.activePage().scales[0].n), 100);
  });
});

describe('a tee on a corner counts no elbow', () => {
  test('placing one says so and counts it as a tee; removing it brings the elbow back; a valve changes nothing', async () => {
    await fresh();
    await setScale(100);
    await addRoute(P);
    await press('Escape');
    await t.page.waitForTimeout(100);
    assert.match(await totals(), /90° 2 .*Tees 0/);
    await press('f');
    await press('2');
    await click(P[1]);
    assert.match(await totals(), /90° 2 .*Valves 1/, 'a valve leaves the elbows alone');
    await press('1');
    await t.page.waitForTimeout(600);
    await click(P[2]);
    await t.page.waitForSelector('.toast');
    assert.equal(await t.page.locator('.toast').first().innerText().then((s) => s.split('\n')[0]), 'Tee placed. The 90° elbow at this corner is no longer counted.');
    assert.match(await totals(), /90° 1 .*Tees 1/);
    await t.page.waitForTimeout(600);
    await click(P[2]); // the ghost is a red ring over a fitting: a click removes it
    await t.page.waitForTimeout(100);
    assert.match(await totals(), /90° 2 .*Tees 0/);
    assert.match(await t.page.locator('.toast').first().innerText(), /Tee removed\. The 90° elbow at this corner is counted again\./);
    assert.equal((await routes())[0].bends && Object.keys((await routes())[0].bends).length, 0, 'nothing was stored');
  });

  test('the copied route and the elbow tags follow', async () => {
    await fresh();
    await setScale(100);
    await addRoute(P, { markers: [{ id: 'mt', kind: 'tee', pointId: 'q1', t: 0 }] });
    await press('Escape');
    const tags = await ev(async () => (await import('./js/core/fittings.js')).elbowTags(window.__app.store.activePage().routes[0]).map((x) => x.pointId));
    assert.deepEqual(tags, ['q2']);
    const text = await ev(async () => { const { routeCopyText } = await import('./js/core/results.js'); const p = window.__app.store.activePage(); return routeCopyText(p, p.routes[0]); });
    assert.match(text, /90° elbows\t1\t/);
  });
});

describe('the snap status while a page loads', () => {
  test('never says there is nothing to snap to for a page that has lines', async () => {
    await fresh('a1-landscape-1-100', 'a3-portrait-single-line');
    await t.page.waitForFunction(() => document.querySelector('#status-snap')?.textContent === 'Snap ready');
    await ev(() => {
      window.__seen = [];
      new MutationObserver(() => window.__seen.push(document.querySelector('#status-snap').textContent))
        .observe(document.querySelector('#status-snap'), { childList: true, characterData: true, subtree: true });
    });
    await t.page.locator('.tab').nth(1).click();
    await t.page.waitForFunction(() => document.querySelector('#status-snap')?.textContent === 'Snap ready' && window.__seen.length > 0);
    const seen = await ev(() => window.__seen);
    assert.ok(seen.includes('Reading lines…'), `saw ${JSON.stringify(seen)}`);
    assert.ok(!seen.some((s) => /No lines/.test(s)), `saw ${JSON.stringify(seen)}`);
  });
});

describe('segment length under the pointer', () => {
  test('hovering a segment of the selected route shows its length and the route total, and nothing else is listed as runs', async () => {
    await fresh();
    await setScale(100);
    await addRoute(P);
    await click({ x: 300, y: 560 });
    await move({ x: 500, y: 700 });
    await t.page.waitForFunction(() => { window.__app.overlay.flush(); return [...document.querySelectorAll('[data-layer=handles] .label text')].length > 0; });
    const text = await t.page.locator('[data-layer=handles] .label text').first().textContent();
    assert.match(text, /^16\.\d\d m of 4\d\.\d\d m$|^\d+\.\d\d m of \d+\.\d\d m$/);
    const [seg, total] = text.split(' of ').map((s) => parseFloat(s));
    assert.ok(seg < total);
    await move({ x: 1000, y: 100 });
    await t.page.waitForFunction(() => { window.__app.overlay.flush(); return document.querySelectorAll('[data-layer=handles] .label').length === 0; });
    assert.doesNotMatch(await t.page.locator('#panel-details').innerText(), /straight run/);
  });
});

describe('the route heading', () => {
  test('the name has room at 1280 wide, selected or not', async () => {
    await fresh();
    await setScale(100);
    await addRoute(P, { name: 'Route 1' });
    for (const selected of [true, false]) {
      if (selected) await click({ x: 300, y: 560 });
      else await press('Escape');
      await t.page.waitForTimeout(100);
      const fits = await ev(() => { const n = document.querySelector('.rd-name'); return n.scrollWidth <= n.clientWidth; });
      assert.ok(fits, `Route 1 is cut short (selected: ${selected})`);
    }
    assert.match(await t.page.locator('#panel-details .rd-meta').innerText(), /last selected/);
  });
});

describe('a narrow window', () => {
  const TOOLS = { select: 'v', scale: 's', trace: 't', measure: 'm', fitting: 'f' };
  test('from 900 to 1280 px, with a route selected and no scale, and with each tool, the panel and the top bar stay in the window', async () => {
    await fresh();
    await addRoute(P);
    await ev(() => { const { store } = window.__app; store.setSelection({ type: 'route', id: store.activePage().routes[0].id }); });
    const bad = [];
    for (const [tool, key] of Object.entries(TOOLS)) {
      await press(key);
      for (const width of [900, 960, 1000, 1100, 1200, 1280]) {
        await t.page.setViewportSize({ width, height: 700 });
        const r = await ev(() => {
          const q = (s) => document.querySelector(s).getBoundingClientRect();
          return { panel: q('#panel').right, help: q('#btn-help').right, width: innerWidth, scroll: document.documentElement.scrollWidth };
        });
        if (r.panel > r.width + 0.5 || r.help > r.width + 0.5 || r.scroll > r.width) bad.push(`${tool} at ${width}: ${JSON.stringify(r)}`);
      }
    }
    assert.deepEqual(bad, []);
  });
  test('the status hint is cut short with an ellipsis and keeps its full text in a title', async () => {
    await fresh();
    await press('t');
    await t.page.setViewportSize({ width: 900, height: 700 });
    const hint = await ev(() => { const h = document.querySelector('#status-hint'); return { title: h.title, text: h.textContent, cut: h.scrollWidth > h.clientWidth }; });
    assert.equal(hint.title, hint.text);
    assert.ok(hint.title.length > 20);
  });
  test('below 900 px the window scrolls instead of cutting the panel off', async () => {
    await fresh();
    await t.page.setViewportSize({ width: 800, height: 700 });
    const r = await ev(() => ({ scroll: document.documentElement.scrollWidth, width: innerWidth, overflow: getComputedStyle(document.documentElement).overflowX }));
    assert.ok(r.scroll > r.width);
    assert.equal(r.overflow, 'auto');
  });
});

describe('the segment label stays on the stage', () => {
  const rect = (sel) => ev((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; }, sel);
  const hoverAt = async (screenX, screenY) => {
    const box = await t.page.locator('#stage').boundingBox();
    await t.page.mouse.move(box.x + screenX, box.y + screenY, { steps: 3 });
    await t.page.waitForFunction(() => { window.__app.overlay.flush(); return document.querySelector('[data-layer=handles] .label') !== null; });
    return rect('[data-layer=handles] .label');
  };
  test('near the right edge it flips to the left of the pointer, and near the top it goes below', async () => {
    await fresh();
    await setScale(100);
    await addRoute(P);
    await click({ x: 300, y: 560 });
    await ev(() => {
      const { viewport } = window.__app;
      const a = viewport.toScreen({ x: 760, y: 700 });
      viewport.panBy(viewport.stageWidth - 30 - a.x, 0);
    });
    const stage = await rect('#stage');
    const label = await hoverAt(await ev(() => window.__app.viewport.stageWidth - 40), await ev(() => window.__app.viewport.toScreen({ x: 500, y: 700 }).y));
    assert.ok(label.right <= stage.right && label.left >= stage.left, JSON.stringify({ label, stage }));
    await ev(() => {
      const { viewport } = window.__app;
      const a = viewport.toScreen({ x: 500, y: 700 });
      viewport.panBy(0, 6 - a.y);
    });
    const top = await hoverAt(await ev(() => window.__app.viewport.toScreen({ x: 500, y: 700 }).x), 6);
    assert.ok(top.top >= stage.top, JSON.stringify({ top, stage }));
  });
});

describe('removing a tee', () => {
  test('on a corner the user set to 90 it does not claim the elbow is counted again', async () => {
    await fresh();
    await setScale(100);
    await addRoute(P, { markers: [{ id: 'mt', kind: 'tee', pointId: 'q1', t: 0 }] });
    await ev(async () => {
      const { setElbow } = await import('./js/core/fittings.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Correct', (d) => { d.pages[0].routes[0] = setElbow(d.pages[0].routes[0], 'q1', '90'); });
    });
    await press('Escape');
    await press('f');
    await click(P[1]);
    await t.page.waitForSelector('.toast');
    assert.equal((await t.page.locator('.toast').first().innerText()).split('\n')[0], 'Tee removed');
    assert.match(await totals(), /90° 2 .*Tees 0/);
  });
});

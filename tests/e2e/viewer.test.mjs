// The drawing viewer: zoom, pan, controls, redraw rules, switching pages mid-render.
import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { appState, launchApp, openFixtures } from './helpers.mjs';
import { A4, pdfFile } from './files-helpers.mjs';

let t;
before(async () => {
  t = await launchApp();
});
after(async () => {
  assert.deepEqual(t.problems, [], 'no console errors or failed requests');
  await t.close();
});
afterEach(async () => {
  await t.page.keyboard.up('Space');
  await t.page.evaluate(() => {
    const { store } = window.__app;
    window.__app.tools.use(null);
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
  });
  await t.page.evaluate(() => window.__app.whenIdle());
});

const idle = () => t.page.evaluate(() => window.__app.stage.whenIdle());
const view = () => t.page.evaluate(() => { const v = window.__app.viewport; return { scale: v.scale, tx: v.tx, ty: v.ty, fitted: v.isFitted }; });
const stageBox = () => t.page.locator('#stage').boundingBox();
const counters = () => t.page.evaluate(() => { const s = window.__app.stage.timings; return { detail: s.detailRenders, base: s.baseRenders, cancelled: s.cancelled }; });
/** Zooms the viewport directly (no animation) to `factor` times the current zoom around a stage point, then lets the sharp picture settle. */
const zoomTo = async (factor, at = { x: 400, y: 300 }) => {
  await t.page.evaluate(({ factor, at }) => window.__app.viewport.zoomAt(at, factor), { factor, at });
  await idle();
};
/** Makes a tool named "probe" the active tool; it records the pointer events it receives in window.__events. */
const registerTool = () => t.page.evaluate(() => {
  window.__events = [];
  const { tools } = window.__app;
  if (!tools.has('probe')) {
    tools.register({ id: 'probe', cursor: 'crosshair', pointerDown: () => window.__events.push('down'), pointerMove: () => window.__events.push('move'), pointerUp: () => window.__events.push('up') });
  }
  tools.use('probe');
});
const wheelAt = async (x, y, deltaY) => {
  const box = await stageBox();
  await t.page.mouse.move(box.x + x, box.y + y);
  await t.page.mouse.wheel(0, deltaY);
};

describe('wheel zoom', () => {
  test('zooms at the cursor: the page point under it stays put', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const at = { x: 620, y: 240 };
    const s0 = (await view()).scale;
    const before = await t.page.evaluate((at) => window.__app.viewport.toPage(at), at);
    await wheelAt(at.x, at.y, -100);
    await idle();
    const after = await t.page.evaluate((at) => window.__app.viewport.toPage(at), at);
    assert.ok(Math.abs(after.x - before.x) < 1e-6 && Math.abs(after.y - before.y) < 1e-6);
    assert.ok(Math.abs((await view()).scale / s0 - 1.25) < 0.002, 'one notch zooms by 1.25');
  });

  test('a notch is 1.25x however the wheel reports it, and wheel down zooms out', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const s0 = (await view()).scale;
    const send = (init) => t.page.evaluate((init) => {
      const r = document.getElementById('stage').getBoundingClientRect();
      document.getElementById('stage').dispatchEvent(new WheelEvent('wheel', { clientX: r.left + 300, clientY: r.top + 200, bubbles: true, cancelable: true, ...init }));
    }, init);
    await send({ deltaY: -100, deltaMode: 0 });
    await idle();
    const s1 = (await view()).scale;
    await send({ deltaY: -3, deltaMode: 1 }); // lines, as Firefox sends them
    await idle();
    const s2 = (await view()).scale;
    for (let i = 0; i < 100; i++) await send({ deltaY: 1, deltaMode: 0 }); // fine-grained wheel, 100 px in all
    await idle();
    const s3 = (await view()).scale;
    assert.ok(Math.abs(s1 / s0 - 1.25) < 0.002, `pixel notch ${s1 / s0}`);
    assert.ok(Math.abs(s2 / s1 - 1.25) < 0.05, `line notch ${s2 / s1}`);
    assert.ok(Math.abs(s3 / s2 - 1 / 1.25) < 0.002, `100 small steps ${s3 / s2}`);
  });

  test('zooming is spread over frames, not one jump', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const scales = await t.page.evaluate(async () => {
      const { viewport } = window.__app;
      const el = document.getElementById('stage');
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new WheelEvent('wheel', { clientX: r.left + 300, clientY: r.top + 200, deltaY: -100, bubbles: true, cancelable: true }));
      const seen = [];
      for (let i = 0; i < 12; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        seen.push(viewport.scale);
      }
      return seen;
    });
    const distinct = new Set(scales.map((s) => s.toFixed(6)));
    assert.ok(distinct.size >= 4, `${distinct.size} different zoom levels over 12 frames`);
    assert.ok(scales.every((s, i) => i === 0 || s >= scales[i - 1]), 'monotonic');
  });

  test('the wheel never scrolls or browser-zooms the page, Ctrl or not', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const result = await t.page.evaluate(() => {
      const el = document.getElementById('stage');
      const out = [];
      for (const init of [{ deltaY: -100 }, { deltaY: 100, ctrlKey: true }, { deltaY: 3, deltaMode: 1, shiftKey: true }]) {
        const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 300, clientY: 300, ...init });
        el.dispatchEvent(ev);
        out.push(ev.defaultPrevented);
      }
      return out;
    });
    assert.deepEqual(result, [true, true, true]);
  });

  test('zoom stays within the viewport limits', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    for (let i = 0; i < 40; i++) await wheelAt(500, 300, -240);
    await idle();
    const max = await t.page.evaluate(() => window.__app.viewport.maxScale);
    assert.ok(Math.abs((await view()).scale - max) < 1e-9);
    for (let i = 0; i < 80; i++) await wheelAt(500, 300, 240);
    await idle();
    const min = await t.page.evaluate(() => window.__app.viewport.minScale);
    assert.ok(Math.abs((await view()).scale - min) < 1e-9);
  });
});

describe('zoom controls and keys', () => {
  test('buttons zoom in, out and fit', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const s0 = (await view()).scale;
    await t.page.click('#btn-zoom-in');
    await idle();
    assert.ok(Math.abs((await view()).scale / s0 - 1.25) < 0.001);
    await t.page.click('#btn-zoom-in');
    await t.page.click('#btn-zoom-out');
    await idle();
    assert.ok(Math.abs((await view()).scale / s0 - 1.25) < 0.001);
    await t.page.click('#btn-zoom-fit');
    await idle();
    const v = await view();
    assert.equal(v.fitted, true);
    assert.ok(Math.abs(v.scale - s0) < 1e-9);
  });

  test('zoom buttons are disabled with no file and do not reach the tools', async () => {
    assert.equal(await t.page.locator('#btn-zoom-in').isDisabled(), true);
    await openFixtures(t, 'a1-landscape-1-100');
    assert.equal(await t.page.locator('#btn-zoom-in').isDisabled(), false);
    await registerTool();
    await t.page.click('#btn-zoom-in');
    assert.deepEqual(await t.page.evaluate(() => window.__events.filter((e) => e !== 'move')), []);
  });

  test('the zoom buttons zoom, 0 and Home fit', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const s0 = (await view()).scale;
    await t.page.locator('#btn-zoom-in').click();
    await idle();
    const s1 = (await view()).scale;
    assert.ok(Math.abs(s1 / s0 - 1.25) < 0.001);
    await t.page.locator('#btn-zoom-in').click();
    await t.page.locator('#btn-zoom-out').click();
    await idle();
    assert.ok(Math.abs((await view()).scale / s1 - 1) < 0.001);
    await t.page.locator('#btn-zoom-out').click();
    await idle();
    assert.ok((await view()).scale < s1);
    await t.page.keyboard.press('0');
    await idle();
    assert.equal((await view()).fitted, true);
    await t.page.locator('#btn-zoom-in').click();
    await t.page.locator('#btn-zoom-in').click();
    await idle();
    await t.page.keyboard.press('Home');
    await idle();
    assert.equal((await view()).fitted, true);
  });

  test('100% is actual paper size: 96 CSS pixels per inch', async () => {
    await openFixtures(t, 'a3-portrait-single-line');
    const { w } = await t.page.evaluate(() => { const v = window.__app.viewport; v.zoomAt({ x: 400, y: 300 }, (96 / 72) / v.scale); return { w: document.querySelector('.paper').getBoundingClientRect().width }; });
    assert.ok(Math.abs(w - (841.89 / 72) * 96) < 0.01, `A3 is 11.69 in wide: ${w} px`);
  });

  test('keys do nothing while typing in a field', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await t.page.evaluate(() => { const i = document.createElement('input'); i.id = 'probe'; i.type = 'text'; document.body.append(i); i.focus(); });
    const s0 = (await view()).scale;
    await t.page.keyboard.type('+ f-0');
    await idle();
    assert.equal((await view()).scale, s0);
    assert.equal(await t.page.inputValue('#probe'), '+ f-0');
    await t.page.evaluate(() => document.getElementById('probe').remove());
  });
});

describe('panning', () => {
  const drag = async (buttonNumber, from, to, { keys = [] } = {}) => {
    const button = ['left', 'middle', 'right'][buttonNumber];
    const box = await stageBox();
    await t.page.mouse.move(box.x + from.x, box.y + from.y);
    for (const k of keys) await t.page.keyboard.down(k);
    await t.page.mouse.down({ button });
    await t.page.mouse.move(box.x + to.x, box.y + to.y, { steps: 5 });
    const cursor = await t.page.evaluate(() => getComputedStyle(document.getElementById('stage')).cursor);
    await t.page.mouse.up({ button });
    for (const k of keys) await t.page.keyboard.up(k);
    return cursor;
  };
  test('middle-drag pans, with a tool active, and the tool sees nothing', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await zoomTo(3);
    await registerTool();
    const v0 = await view();
    const cursor = await drag(1, { x: 400, y: 300 }, { x: 300, y: 250 });
    const v1 = await view();
    assert.equal(cursor, 'grabbing');
    assert.ok(Math.abs(v1.tx - v0.tx + 100) < 1e-6 && Math.abs(v1.ty - v0.ty + 50) < 1e-6, `moved ${v1.tx - v0.tx}, ${v1.ty - v0.ty}`);
    assert.equal(v1.scale, v0.scale);
    assert.deepEqual((await t.page.evaluate(() => window.__events)).filter((e) => e !== 'move'), []);
  });

  test('Space+left-drag pans with a tool active; the cursor shows grab, then grabbing', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await zoomTo(3);
    await registerTool();
    const box = await stageBox();
    await t.page.mouse.move(box.x + 400, box.y + 300);
    assert.equal(await t.page.evaluate(() => getComputedStyle(document.getElementById('stage')).cursor), 'crosshair');
    await t.page.keyboard.down('Space');
    assert.equal(await t.page.evaluate(() => getComputedStyle(document.getElementById('stage')).cursor), 'grab');
    await t.page.keyboard.up('Space');
    const v0 = await view();
    const cursor = await drag(0, { x: 400, y: 300 }, { x: 450, y: 340 }, { keys: ['Space'] });
    const v1 = await view();
    assert.equal(cursor, 'grabbing');
    assert.ok(Math.abs(v1.tx - v0.tx - 50) < 1e-6 && Math.abs(v1.ty - v0.ty - 40) < 1e-6);
    assert.deepEqual((await t.page.evaluate(() => window.__events)).filter((e) => e !== 'move'), []);
    assert.equal(await t.page.evaluate(() => getComputedStyle(document.getElementById('stage')).cursor), 'crosshair', 'back to the tool cursor');
  });

  test('left button belongs to the active tool', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await zoomTo(3);
    await registerTool();
    const v0 = await view();
    await drag(0, { x: 400, y: 300 }, { x: 300, y: 250 });
    assert.deepEqual(await view(), v0, 'the view did not move');
    assert.ok((await t.page.evaluate(() => window.__events)).includes('down'));
  });

  test('with no tool active, left-drag pans and the cursor is grab', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await zoomTo(3);
    const box = await stageBox();
    await t.page.mouse.move(box.x + 400, box.y + 300);
    assert.equal(await t.page.evaluate(() => getComputedStyle(document.getElementById('stage')).cursor), 'grab');
    const v0 = await view();
    const cursor = await drag(0, { x: 400, y: 300 }, { x: 330, y: 380 });
    const v1 = await view();
    assert.equal(cursor, 'grabbing');
    assert.ok(Math.abs(v1.tx - v0.tx + 70) < 1e-6 && Math.abs(v1.ty - v0.ty - 80) < 1e-6);
  });

  test('Space does not scroll the page or press a focused button', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const s0 = (await view()).scale;
    const box = await stageBox();
    await t.page.mouse.move(box.x + 300, box.y + 300);
    await t.page.focus('#btn-zoom-in');
    await t.page.keyboard.press('Space');
    await t.page.keyboard.down('Space');
    await t.page.keyboard.up('Space');
    await idle();
    assert.equal((await view()).scale, s0, 'the focused zoom button was not pressed');
    const prevented = await t.page.evaluate(() => {
      const out = [];
      for (const type of ['keydown', 'keyup']) {
        const ev = new KeyboardEvent(type, { key: ' ', code: 'Space', bubbles: true, cancelable: true });
        document.body.dispatchEvent(ev);
        out.push(ev.defaultPrevented);
      }
      return out;
    });
    assert.deepEqual(prevented, [true, true]);
    assert.deepEqual(await t.page.evaluate(() => [document.scrollingElement.scrollTop, window.scrollY]), [0, 0]);
  });

  test('Space keeps its usual job on a checkbox or button outside the stage', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await t.page.evaluate(() => {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.id = 'probe-box';
      document.body.append(box);
      const button = document.createElement('button');
      button.id = 'probe-button';
      button.onclick = () => { window.__clicked = (window.__clicked || 0) + 1; };
      document.body.append(button);
    });
    await t.page.mouse.move(5, 5); // over the top bar, not the stage
    await t.page.focus('#probe-box');
    await t.page.keyboard.press('Space');
    assert.equal(await t.page.isChecked('#probe-box'), true);
    await t.page.focus('#probe-button');
    await t.page.keyboard.press('Space');
    assert.equal(await t.page.evaluate(() => window.__clicked), 1);
    // with the mouse over the stage, Space belongs to panning
    const box = await stageBox();
    await t.page.mouse.move(box.x + 300, box.y + 300);
    await t.page.focus('#probe-box');
    await t.page.keyboard.press('Space');
    assert.equal(await t.page.isChecked('#probe-box'), true, 'not toggled again');
    await t.page.evaluate(() => { document.getElementById('probe-box').remove(); document.getElementById('probe-button').remove(); });
  });

  test('Space still works in a text field', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await t.page.evaluate(() => { const i = document.createElement('input'); i.id = 'probe'; i.type = 'text'; document.body.append(i); i.focus(); });
    await t.page.keyboard.type('a b');
    assert.equal(await t.page.inputValue('#probe'), 'a b');
    await t.page.evaluate(() => document.getElementById('probe').remove());
  });

  test('a middle click does not start the browser autoscroll', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await t.page.evaluate(() => {
      window.__prevented = {};
      for (const type of ['pointerdown', 'mousedown', 'auxclick']) {
        window.addEventListener(type, (ev) => { window.__prevented[type] = ev.defaultPrevented; });
      }
    });
    const box = await stageBox();
    await t.page.mouse.click(box.x + 400, box.y + 300, { button: 'middle' });
    assert.deepEqual(await t.page.evaluate(() => window.__prevented), { pointerdown: true, auxclick: true });
  });

  test('losing focus in the middle of a pan does not send the tool a release it never saw start', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await zoomTo(3);
    await registerTool();
    const box = await stageBox();
    await t.page.mouse.move(box.x + 400, box.y + 300);
    await t.page.mouse.down({ button: 'middle' });
    await t.page.mouse.move(box.x + 350, box.y + 300, { steps: 3 });
    await t.page.evaluate(() => window.dispatchEvent(new Event('blur')));
    const v = await view();
    await t.page.mouse.move(box.x + 300, box.y + 300, { steps: 3 });
    assert.deepEqual(await view(), v, 'the pan ended with the blur');
    await t.page.mouse.up({ button: 'middle' });
    assert.deepEqual((await t.page.evaluate(() => window.__events)).filter((e) => e !== 'move'), []);
  });

  test('a drag that leaves the stage keeps panning until the button is released', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await zoomTo(3);
    const box = await stageBox();
    const v0 = await view();
    await t.page.mouse.move(box.x + 400, box.y + 300);
    await t.page.mouse.down({ button: 'middle' });
    await t.page.mouse.move(box.x + 100, box.y - 40, { steps: 4 }); // above the stage, over the tabs
    const mid = await view();
    await t.page.mouse.up({ button: 'middle' });
    assert.ok(mid.tx < v0.tx, 'the drag kept panning outside the stage');
    const after = await view();
    await t.page.mouse.move(box.x + 100, box.y + 100);
    assert.deepEqual(await view(), after, 'no pan after the button is released');
  });
});

describe('what is drawn, and when', () => {
  test('first picture and sharp picture are drawn; the live line shows no "Drawing" afterwards', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const s = await t.page.evaluate(() => {
      const st = window.__app.stage;
      return { first: st.timings.firstPicture, detail: !!st.detailCanvas, base: st.canvas.width, busy: document.getElementById('status-busy').hidden };
    });
    assert.ok(s.first > 0, 'first picture timed');
    assert.ok(s.detail, 'sharp picture present');
    assert.ok(s.base > 0 && s.busy);
  });

  test('moving never waits: pictures move in the same call, with no redraw yet', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await zoomTo(4);
    const r = await t.page.evaluate(() => {
      const { viewport, stage } = window.__app;
      const before = { detail: stage.detailCanvas, n: stage.timings.detailRenders, t: stage.detailCanvas.style.transform, paper: document.querySelector('.paper').style.transform };
      viewport.panBy(-60, -40);
      viewport.zoomAt({ x: 300, y: 300 }, 1.3);
      return {
        same: stage.detailCanvas === before.detail, n: stage.timings.detailRenders === before.n,
        movedDetail: stage.detailCanvas.style.transform !== before.t, movedPaper: document.querySelector('.paper').style.transform !== before.paper,
      };
    });
    assert.deepEqual(r, { same: true, n: true, movedDetail: true, movedPaper: true });
    await idle();
  });

  test('panning inside the drawn margin does not redraw; panning past it does', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await zoomTo(4);
    const c0 = await counters();
    const d0 = await t.page.evaluate(() => window.__app.stage.detailCanvas.id || 'x');
    await t.page.evaluate(() => { window.__app.viewport.panBy(-150, -100); });
    await idle();
    await t.page.evaluate(() => { window.__app.viewport.panBy(200, 120); });
    await idle();
    await new Promise((r) => setTimeout(r, 300));
    assert.equal((await counters()).detail, c0.detail, 'no new sharp picture for small pans');
    assert.ok(d0);
    await t.page.evaluate(() => { window.__app.viewport.panBy(-900, 0); });
    await idle();
    assert.equal((await counters()).detail, c0.detail + 1, 'one redraw once the view left the margin');
  });

  test('the sharp picture is swapped in only when complete: the old one stays until then', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await zoomTo(3);
    const log = await t.page.evaluate(async () => {
      const el = document.getElementById('stage');
      const events = [];
      const mo = new MutationObserver((records) => {
        for (const r of records) {
          for (const n of r.addedNodes) if (n.tagName === 'CANVAS') events.push(`add:${n.className}`);
          for (const n of r.removedNodes) if (n.tagName === 'CANVAS') events.push(`remove:${n.className}`);
        }
      });
      mo.observe(el, { childList: true });
      const present = [];
      window.__app.viewport.zoomAt({ x: 400, y: 300 }, 2);
      const watch = setInterval(() => present.push(el.querySelectorAll('canvas.detail').length), 4);
      await window.__app.stage.whenIdle();
      clearInterval(watch);
      mo.disconnect();
      return { events, minPresent: Math.min(...present, 1), present };
    });
    assert.deepEqual(log.events, ['add:detail', 'remove:detail']);
    assert.ok(log.minPresent >= 1, 'there was always a sharp picture on screen');
  });

  test('a render that is superseded is cancelled, quietly', async () => {
    await openFixtures(t, 'a0-dense');
    const c0 = await counters();
    for (let i = 0; i < 6; i++) {
      await t.page.evaluate((i) => { window.__app.viewport.zoomAt({ x: 300 + i * 30, y: 250 }, 1.5); }, i);
      await new Promise((r) => setTimeout(r, 160)); // long enough to start a render, short enough to supersede it
      await t.page.evaluate(() => { window.__app.viewport.zoomAt({ x: 300, y: 250 }, 1 / 1.5); });
    }
    await idle();
    const c1 = await counters();
    assert.ok(c1.cancelled > c0.cancelled, `renders were cancelled (${c1.cancelled - c0.cancelled})`);
    assert.ok(t.problems.length === 0, t.problems.join('\n'));
  });

  test('"Drawing…" shows over the drawing during a long render and clears after', async () => {
    const opening = openFixtures(t, 'a0-dense');
    await t.page.waitForSelector('#status-busy:not([hidden])', { timeout: 20000 });
    assert.equal(await t.page.locator('#stage-progress').isVisible(), true);
    assert.equal(await t.page.locator('#status-busy').innerText(), 'Drawing…');
    // and the page stays usable meanwhile: buttons respond
    assert.equal(await t.page.locator('#btn-open').isEnabled(), true);
    await opening;
    assert.equal(await t.page.locator('#status-busy').isHidden(), true);
    assert.equal(await t.page.locator('#stage-progress').isHidden(), true);
  });
});

describe('switching page or document', () => {
  test('switching while a render is running is safe, and the last page shown wins', async () => {
    await openFixtures(t, 'a0-dense', 'mixed-sizes');
    const ids = await t.page.evaluate(() => window.__app.store.project.documents.map((d) => d.id));
    const finalSize = await t.page.evaluate(async ([dense, mixed]) => {
      const { store } = window.__app;
      for (let i = 0; i < 4; i++) {
        store.setActive(dense, 0);
        await new Promise((r) => setTimeout(r, 30 + i * 40));
        store.setActive(mixed, i % 3);
        await new Promise((r) => setTimeout(r, 20));
      }
      store.setActive(mixed, 1);
      await window.__app.whenIdle();
      const p = store.activePage();
      return { page: [p.width, p.height], canvas: [window.__app.stage.canvas.width, window.__app.stage.canvas.height] };
    }, ids);
    assert.ok(Math.abs(finalSize.canvas[0] / finalSize.canvas[1] - finalSize.page[0] / finalSize.page[1]) < 0.01, 'the picture is of the page that is active');
    assert.ok(t.problems.length === 0, t.problems.join('\n'));
  });

  test('closing a document while it is being drawn is safe', async () => {
    await openFixtures(t, 'a0-dense', 'a1-landscape-1-100');
    await t.page.evaluate(() => { const { store } = window.__app; store.setActive(store.project.documents[0].id, 0); });
    await new Promise((r) => setTimeout(r, 200));
    await t.page.evaluate(() => { const { store } = window.__app; store.removeDocument(store.project.documents[0].id); });
    await t.page.evaluate(() => window.__app.whenIdle());
    assert.equal((await appState(t)).documents.length, 1);
    assert.ok(t.problems.length === 0, t.problems.join('\n'));
  });

  test('zoom and position are remembered per page and restored on return', async () => {
    await openFixtures(t, 'mixed-sizes');
    const doc = await t.page.evaluate(() => window.__app.store.project.documents[0].id);
    const go = async (i) => { await t.page.evaluate(([d, i]) => window.__app.store.setActive(d, i), [doc, i]); await t.page.evaluate(() => window.__app.whenIdle()); };
    await zoomTo(3.3, { x: 250, y: 200 });
    await t.page.evaluate(() => window.__app.viewport.panBy(-40, 30));
    const a = await view();
    await go(1);
    assert.equal((await view()).fitted, true, 'a page not seen before is fitted');
    await zoomTo(2, { x: 500, y: 300 });
    const b = await view();
    await go(2);
    await go(0);
    const a2 = await view();
    assert.ok(Math.abs(a2.scale - a.scale) < 1e-9 && Math.abs(a2.tx - a.tx) < 1e-6 && Math.abs(a2.ty - a.ty) < 1e-6, `page 1 restored: ${JSON.stringify(a)} vs ${JSON.stringify(a2)}`);
    await go(1);
    const b2 = await view();
    assert.ok(Math.abs(b2.scale - b.scale) < 1e-9 && Math.abs(b2.tx - b.tx) < 1e-6, 'page 2 restored');
    await go(2);
    assert.equal((await view()).fitted, true, 'page 3 was never changed, so it is still fitted');
  });

  test('a page that was shown before comes back at once from its stored picture', async () => {
    await openFixtures(t, 'mixed-sizes');
    const doc = await t.page.evaluate(() => window.__app.store.project.documents[0].id);
    await t.page.evaluate((d) => window.__app.store.setActive(d, 1), doc);
    await t.page.evaluate(() => window.__app.whenIdle());
    await t.page.evaluate((d) => window.__app.store.setActive(d, 0), doc);
    await t.page.evaluate(() => window.__app.whenIdle());
    const baseRenders = (await counters()).base;
    await t.page.evaluate((d) => window.__app.store.setActive(d, 1), doc);
    await t.page.evaluate(() => window.__app.whenIdle());
    assert.equal((await counters()).base, baseRenders, 'no new whole-page render');
    assert.ok(await t.page.evaluate(() => window.__app.stage.timings.firstPicture < 100));
  });

  test('while the next page is fetched the old picture stays, but tools get no input and the overlay is hidden', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await registerTool();
    await t.page.evaluate(() => window.__app.stage.hold());
    const state = await t.page.evaluate(() => ({
      canvas: window.__app.stage.canvas.width > 0,
      sharp: !!window.__app.stage.detailCanvas,
      overlay: getComputedStyle(window.__app.overlay.root).visibility,
      zoomDisabled: document.getElementById('btn-zoom-in').disabled,
    }));
    assert.deepEqual(state, { canvas: true, sharp: true, overlay: 'hidden', zoomDisabled: true });
    const box = await stageBox();
    await t.page.mouse.click(box.x + 300, box.y + 300);
    await t.page.mouse.wheel(0, -100);
    await t.page.keyboard.press('0');
    assert.deepEqual(await t.page.evaluate(() => window.__events), [], 'no tool input while held');
    const v = await view();
    await t.page.waitForTimeout(100);
    assert.deepEqual(await view(), v, 'no zoom while held');
  });

  test('switching to a page already seen never shows blank paper', async () => {
    await openFixtures(t, 'mixed-sizes');
    const doc = await t.page.evaluate(() => window.__app.store.project.documents[0].id);
    await t.page.evaluate((d) => window.__app.store.setActive(d, 1), doc);
    await t.page.evaluate(() => window.__app.whenIdle());
    const blank = await t.page.evaluate(async (d) => {
      const { store } = window.__app;
      let blankFrames = 0;
      store.setActive(d, 0);
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const c = document.getElementById('page-canvas');
        if (!c || c.width === 0) blankFrames += 1;
      }
      await window.__app.whenIdle();
      return blankFrames;
    }, doc);
    assert.equal(blank, 0);
  });
});

describe('closing files and keeping the viewer alive', () => {
  test('closing a file that is not on the stage leaves the viewer working', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a3-portrait-single-line', 'a4-rotated-90');
    const [first, , third] = await t.page.evaluate(() => window.__app.store.project.documents.map((d) => d.id));
    await t.page.evaluate((d) => window.__app.store.setActive(d, 0), first);
    await t.page.evaluate(() => window.__app.whenIdle());
    const s0 = (await view()).scale;
    await t.page.evaluate((d) => window.__app.store.removeDocument(d), third);
    await t.page.evaluate(() => window.__app.whenIdle());
    assert.equal(await t.page.locator('#btn-zoom-in').isEnabled(), true);
    assert.equal(await t.page.evaluate(() => getComputedStyle(window.__app.overlay.root).visibility), 'visible');
    await wheelAt(500, 300, -100);
    await idle();
    assert.ok((await view()).scale > s0 * 1.2, 'the wheel still zooms');
  });

  test('closing a file frees its pictures, remembered views and pages', async () => {
    await openFixtures(t, 'mixed-sizes', 'a1-landscape-1-100');
    const mixed = await t.page.evaluate(() => window.__app.store.project.documents.find((d) => d.name === 'mixed-sizes.pdf').id);
    for (const i of [0, 1, 2]) {
      await t.page.evaluate(([d, i]) => window.__app.store.setActive(d, i), [mixed, i]);
      await t.page.evaluate(() => window.__app.whenIdle());
    }
    const kept = () => t.page.evaluate(() => window.__app.stage.kept);
    assert.ok((await kept()).pictures >= 3 && (await kept()).views >= 3);
    const other = await t.page.evaluate(() => window.__app.store.project.documents.find((d) => d.name !== 'mixed-sizes.pdf').id);
    await t.page.evaluate((d) => window.__app.store.setActive(d, 0), other);
    await t.page.evaluate(() => window.__app.whenIdle());
    await t.page.evaluate((d) => window.__app.store.removeDocument(d), mixed);
    await t.page.evaluate(() => window.__app.whenIdle());
    assert.deepEqual(await kept(), { pictures: 1, views: 1, pages: 1 });
    await t.page.evaluate(() => window.__app.store.removeDocument(window.__app.store.project.documents[0].id));
    await t.page.evaluate(() => window.__app.whenIdle());
    assert.deepEqual(await kept(), { pictures: 0, views: 0, pages: 0 });
  });

  test('pages shown a while ago are released from PDF.js memory, the latest three are not', async () => {
    await t.page.setInputFiles('#file-input', [await pdfFile('six.pdf', Array(6).fill(A4))]);
    await t.page.evaluate(() => window.__app.whenIdle());
    const doc = await t.page.evaluate(() => window.__app.store.activeDocId);
    await t.page.evaluate(async (doc) => {
      window.__cleaned = [];
      const pages = [];
      for (let i = 0; i < 6; i++) {
        window.__app.store.setActive(doc, i);
        await window.__app.whenIdle();
        const p = await window.__app.pdfPage();
        pages.push(p);
        if (!p.__spied) {
          const clean = p.cleanup.bind(p);
          p.cleanup = (...a) => { window.__cleaned.push(pages.indexOf(p)); return clean(...a); };
          p.__spied = true;
        }
      }
    }, doc);
    const cleaned = await t.page.evaluate(() => window.__cleaned);
    // spies were installed as each page came up, so only the trims of pages 2 and 3 (after pages 4 and 5 came up) are seen
    assert.ok(cleaned.length >= 1, `cleanup ran for old pages (${JSON.stringify(cleaned)})`);
    assert.ok(!cleaned.some((i) => i >= 3), `the last three pages were kept (${JSON.stringify(cleaned)})`);
  });

  test('leaving a dense file releases its parsed pages at once', async () => {
    await openFixtures(t, 'a0-dense', 'a1-landscape-1-100');
    await t.page.evaluate(async () => {
      window.__cleaned = 0;
      const p = await window.__app.pdfPage();
      const clean = p.cleanup.bind(p);
      p.cleanup = (...a) => { window.__cleaned += 1; return clean(...a); };
    });
    await t.page.locator('#tabs .tab-label').nth(1).click();
    await t.page.evaluate(() => window.__app.whenIdle());
    await t.page.waitForFunction(() => window.__cleaned > 0);
  });

  test('after a failed picture, the next zoom tries again', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await t.page.evaluate(async () => {
      const page = await window.__app.pdfPage();
      window.__realRender = page.render.bind(page);
      page.render = () => ({ promise: Promise.reject(new Error('test failure')), cancel() {} });
    });
    await zoomTo(3);
    assert.equal(await t.page.locator('#toasts .toast-error').count() > 0, true, 'the failure was reported');
    const before = await counters();
    await t.page.evaluate(async () => {
      const page = await window.__app.pdfPage();
      page.render = window.__realRender;
    });
    await zoomTo(1.5);
    assert.ok((await counters()).detail > before.detail, 'a new picture was drawn');
    assert.ok(await t.page.evaluate(() => { const s = window.__app.stage; return s.detailRect.width > 0; }));
    t.problems.length = 0; // the failure above is on purpose
  });
});

describe('screen differences', () => {
  test('moving the window to a screen with another pixel ratio redraws at the new density', async () => {
    // Browsers tell pages about this with a media query change. Headless Chromium cannot move between screens,
    // so a stand-in for matchMedia lets the test send that notification.
    await t.page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      const listeners = [];
      window.matchMedia = (q) => (/resolution/.test(q) ? { media: q, matches: true, addEventListener: (type, f) => listeners.push(f), removeEventListener() {} } : real(q));
      window.__setRatio = (ratio) => {
        Object.defineProperty(window, 'devicePixelRatio', { get: () => ratio, configurable: true });
        for (const f of listeners.splice(0)) f({});
      };
    });
    await t.page.reload();
    await t.page.waitForFunction(() => window.__app);
    await openFixtures(t, 'a1-landscape-1-100');
    await zoomTo(3);
    const width = () => t.page.evaluate(() => window.__app.stage.detailCanvas.width);
    const w1 = await width();
    const c0 = await counters();
    await t.page.evaluate(() => window.__setRatio(2));
    await idle();
    const w2 = await width();
    assert.ok(w2 > w1 * 1.7, `detail canvas ${w1} px wide at ratio 1, ${w2} at ratio 2`);
    assert.equal((await counters()).detail, c0.detail + 1);
    await t.page.evaluate(() => window.__setRatio(1)); // the stand-in re-arms itself, like the real thing
    await idle();
    assert.ok((await width()) < w2 * 0.6);
  });

  test('the sharp picture sits on whole screen pixels even when the stage starts between two', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await t.page.evaluate(() => { document.getElementById('stage').style.transform = 'translate(0.4px, 0.3px)'; });
    await t.page.waitForTimeout(100);
    await t.page.evaluate(() => { window.__app.viewport.panBy(0.37, 0.21); window.__app.viewport.zoomAt({ x: 400, y: 300 }, 3); });
    await idle();
    const off = await t.page.evaluate(() => {
      const r = window.__app.stage.detailCanvas.getBoundingClientRect();
      return [r.left * devicePixelRatio, r.top * devicePixelRatio];
    });
    await t.page.evaluate(() => { document.getElementById('stage').style.transform = ''; });
    for (const v of off) assert.ok(Math.abs(v - Math.round(v)) < 1e-6, `picture corner at ${v} device pixels`);
  });
});


describe('memory while the tab is away', () => {
  /** Headless tabs are never hidden by the browser: the page is told, as the browser would tell it. */
  const see = (state) => t.page.evaluate((state) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
  /** How many ways of drawing the page PDF.js holds parsed. */
  const parsed = () => t.page.evaluate(async () => (await window.__app.pdfPage())._intentStates.size);
  const goTo = async (v) => {
    await t.page.evaluate((v) => window.__app.viewport.setView(v), v);
    await idle();
  };
  const sharp = () => t.page.evaluate(() => window.__app.stage.detailCanvas.toDataURL());

  test('a dense drawing is let go after a while, the pictures stay, and the next zoom draws the same', async () => {
    await openFixtures(t, 'a0-dense');
    await t.page.evaluate(() => window.__app.whenIdle());
    const fitted = await t.page.evaluate(() => window.__app.viewport.getView());
    await zoomTo(4);
    const near = await t.page.evaluate(() => window.__app.viewport.getView());
    const reference = await sharp();
    await goTo(fitted);
    await zoomTo(2.5);
    const before = await counters();
    const shown = await sharp();
    assert.ok(await parsed() > 0);

    await t.page.evaluate(() => { window.__app.away.delay = 1500; });
    await see('hidden');
    await see('visible'); // back in time: nothing happens
    await t.page.waitForTimeout(1800);
    assert.ok(await parsed() > 0, 'coming back cancels it');

    await t.page.evaluate(() => { window.__app.away.delay = 100; });
    await see('hidden');
    await t.page.waitForFunction(async () => (await window.__app.pdfPage())._intentStates.size === 0);
    await see('visible');
    assert.equal(await sharp(), shown, 'the picture on screen is the one that was there');
    assert.deepEqual(await counters(), before, 'and nothing is drawn again');

    await goTo(near);
    assert.ok(await parsed() > 0, 'a new sharp picture parses the drawing again');
    assert.equal(await sharp(), reference, 'and is the same as before the drawing was let go');
  });

  test('an ordinary plan is kept', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await t.page.evaluate(() => window.__app.whenIdle());
    await t.page.evaluate(() => { window.__app.away.delay = 100; });
    await see('hidden');
    await t.page.waitForTimeout(500);
    await see('visible');
    assert.ok(await parsed() > 0);
  });
});

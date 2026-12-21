// End-to-end tests for Task 13: the top bar holds the tools and the page control, the left column is gone, and nothing
// overflows or overlaps from 900 px wide up.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, openFixtures, waitIdle } from './helpers.mjs';
import { A4, pdfFile, sheetName } from './files-helpers.mjs';

const t = {};
before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1280, height: 720 } }));
});
after(async () => {
  const problems = t.problems.slice();
  await t.close();
  assert.deepEqual(problems, [], 'no page errors, console errors or failed requests');
});
afterEach(async () => {
  await t.page.keyboard.press('Escape');
  await t.page.evaluate(() => {
    const { store, tools } = window.__app;
    tools.use('select');
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
  });
  await t.page.setViewportSize({ width: 1280, height: 720 });
  await waitIdle(t);
});

const tool = () => t.page.evaluate(() => window.__app.tools.active?.id);
const manyPages = async (count = 120) => {
  await t.page.setInputFiles('#file-input', [await pdfFile(sheetName(1), Array.from({ length: count }, () => A4))]);
  await waitIdle(t);
};

/** Every visible control of the top bar: inside the window, on one row, and clear of each other. */
const topbarReport = () => t.page.evaluate(() => {
  const bar = document.querySelector('.topbar').getBoundingClientRect();
  const items = [...document.querySelectorAll('.topbar button, .topbar input, .topbar h1, .topbar .page-word, .topbar .page-total')]
    .filter((el) => el.getClientRects().length)
    .map((el) => {
      const r = el.getBoundingClientRect();
      return { name: el.id || el.className || el.tagName, l: r.left, r: r.right, t: r.top, b: r.bottom };
    });
  const overlaps = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) overlaps.push(`${a.name} / ${b.name}`);
    }
  }
  const outside = items.filter((i) => i.l < 0 || i.r > innerWidth || i.t < bar.top - 0.5 || i.b > bar.bottom + 0.5).map((i) => i.name);
  const el = document.querySelector('.topbar');
  const help = document.getElementById('btn-help').getBoundingClientRect();
  return {
    overlaps, outside, count: items.length, scrolls: el.scrollWidth > el.clientWidth, pageScrolls: document.documentElement.scrollWidth > innerWidth,
    height: bar.height, helpAtEnd: innerWidth - help.right <= 14, offCentre: items.filter((i) => Math.abs((i.t + i.b) / 2 - (bar.top + bar.bottom) / 2) > 3).map((i) => i.name),
  };
});

describe('the top bar at every width', () => {
  for (const width of [900, 1000, 1024, 1100, 1280, 1600, 1920]) {
    test(`${width} px: one row, nothing cut off or overlapping, with 120 pages and a long file name`, async () => {
      await t.page.setViewportSize({ width, height: 720 });
      await manyPages(120);
      await t.page.locator('.page-input').fill('120');
      await t.page.keyboard.press('Enter');
      await waitIdle(t);
      assert.equal(await t.page.locator('#page-control').isVisible(), true);
      const r = await topbarReport();
      assert.deepEqual(r.overlaps, []);
      assert.deepEqual(r.outside, []);
      assert.equal(r.scrolls, false, 'the bar has nothing hidden');
      assert.equal(r.pageScrolls, false);
      assert.deepEqual(r.offCentre, [], 'one row: every control is centred in the bar');
      assert.equal(r.helpAtEnd, true);
      assert.equal(r.height, 44);
      assert.equal(await t.page.locator('.page-input').inputValue(), '120');
      const names = await t.page.evaluate(() => ({ nameShown: !!document.querySelector('.app-name').getClientRects().length, textShown: !!document.querySelector('#btn-open .btn-text').getClientRects().length }));
      assert.equal(names.nameShown, width >= 1100);
      assert.equal(names.textShown, width >= 1000);
    });
  }

  test('a 999-page file leaves at least 60 px free at the edges of the label limits, for wider fonts', async () => {
    await manyPages(999);
    for (const width of [999, 1000, 1099, 1100, 900]) {
      await t.page.setViewportSize({ width, height: 720 });
      const free = await t.page.evaluate(() => document.getElementById('btn-help').getBoundingClientRect().left - document.querySelector('.page-list').getBoundingClientRect().right);
      assert.ok(free >= 60, `${width} px: ${free} px free`);
      const r = await topbarReport();
      assert.deepEqual([r.overlaps, r.outside, r.scrolls], [[], [], false], String(width));
    }
  });

  test('with no file or one page the bar still fits and the page control is not shown', async () => {
    await t.page.setViewportSize({ width: 900, height: 720 });
    assert.equal(await t.page.locator('#page-control').isVisible(), false);
    await openFixtures(t, 'a1-landscape-1-100');
    assert.equal(await t.page.locator('#page-control').isVisible(), false);
    assert.equal(await t.page.locator('#status-page').innerText(), 'A1 landscape');
    const r = await topbarReport();
    assert.deepEqual([r.overlaps, r.outside, r.scrolls], [[], [], false]);
  });

  test('icon-only buttons keep their names and titles', async () => {
    await t.page.setViewportSize({ width: 900, height: 720 });
    for (const [id, name] of [['btn-open', 'Open PDFs'], ['btn-save', 'Save'], ['btn-load', 'Load']]) {
      assert.equal(await t.page.getAttribute(`#${id}`, 'aria-label'), name);
      assert.ok(await t.page.getAttribute(`#${id}`, 'title'));
    }
  });
});

describe('the drawing area', () => {
  test('there is no left column; the stage starts at the left edge and fills up to the side panel', async () => {
    assert.equal(await t.page.locator('#toolcol').count(), 0);
    const m = await t.page.evaluate(() => {
      const s = document.getElementById('stage').getBoundingClientRect();
      const p = document.getElementById('panel').getBoundingClientRect();
      return { x: s.x, right: s.right, panel: p.x };
    });
    assert.equal(m.x, 0);
    assert.ok(Math.abs(m.right - m.panel) <= 1);
  });

  for (const zoomed of [false, true]) {
    test(`a change of window width keeps the ${zoomed ? 'zoomed' : 'fitted'} view of the page where it was`, async () => {
      await openFixtures(t, 'a1-landscape-1-100');
      await t.page.evaluate((z) => {
        const { viewport } = window.__app;
        viewport.fit();
        if (z) viewport.zoomAt({ x: 300, y: 200 }, 3);
      }, zoomed);
      const frames = () => t.page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
      const probe = () => t.page.evaluate(() => {
        const { viewport } = window.__app;
        const s = document.getElementById('stage').getBoundingClientRect();
        const c = viewport.toPage({ x: s.width / 2, y: s.height / 2 });
        return { x: c.x, y: c.y, width: s.width, scale: viewport.scale };
      });
      await frames();
      const before = await probe();
      await t.page.setViewportSize({ width: 1600, height: 720 });
      await frames();
      await waitIdle(t);
      const after = await probe();
      assert.ok(after.width > before.width + 200);
      if (zoomed) {
        assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 1, `the middle stays put (${JSON.stringify(before)} to ${JSON.stringify(after)})`);
        assert.equal(after.scale, before.scale);
      } else {
        assert.ok(after.scale >= before.scale * 0.99, 'a fitted page is fitted again');
      }
    });
  }
});

describe('tools in the top bar', () => {
  const buttons = [['select', 'v'], ['trace', 't'], ['measure', 'm'], ['fitting', null]];

  test('four tool buttons and the snap switch sit between Redo and the page control, each with the key in its name (the tee tool has none)', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const info = await t.page.evaluate(() => {
      const bar = [...document.querySelectorAll('.topbar button')].filter((b) => b.getClientRects().length).map((b) => b.id || b.dataset.tool);
      return { bar, labels: [...document.querySelectorAll('#topbar-tools button')].map((b) => [b.getAttribute('aria-label'), b.title]) };
    });
    assert.deepEqual(info.bar, ['btn-open', 'btn-save', 'btn-load', 'btn-undo', 'btn-redo', 'select', 'trace', 'measure', 'fitting', 'btn-snap', 'btn-help']);
    const keys = ['(V)', '(T)', '(M)', null, '(N)'];
    info.labels.forEach(([label, title], i) => {
      if (!keys[i]) {
        assert.doesNotMatch(label + title, /\(/, 'the tee tool names no key');
        return;
      }
      assert.ok(label.includes(keys[i]), label);
      assert.ok(title.includes(keys[i]), title);
    });
  });

  for (const [id, key] of buttons) {
    test(`${id}: a click on the button${key ? ` and the key ${key.toUpperCase()}` : ''} chooses it, and it is the only one that looks active`, async () => {
      await openFixtures(t, 'a1-landscape-1-100');
      // go elsewhere first so the choice is a real change
      const other = id === 'select' ? 'trace' : 'select';
      await t.page.locator(`.tool[data-tool=${other}]`).click();
      assert.equal(await tool(), other);
      await t.page.locator(`.tool[data-tool=${id}]`).click();
      assert.equal(await tool(), id);
      const pressed = () => t.page.evaluate(() => [...document.querySelectorAll('.tool[data-tool]')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.tool));
      assert.deepEqual(await pressed(), [id]);
      await t.page.mouse.move(600, 400);
      await t.page.locator(`.tool[data-tool=${other}]`).click();
      await t.page.mouse.move(600, 400);
      if (key) await t.page.keyboard.press(key);
      else await t.page.locator(`.tool[data-tool=${id}]`).click();
      assert.equal(await tool(), id);
      assert.deepEqual(await pressed(), [id]);
      const bg = await t.page.evaluate((i) => getComputedStyle(document.querySelector(`.tool[data-tool=${i}]`)).backgroundColor, id);
      const bgOther = await t.page.evaluate((i) => getComputedStyle(document.querySelector(`.tool[data-tool=${i}]`)).backgroundColor, other);
      assert.notEqual(bg, bgOther);
    });
  }

  test('S does nothing, and the scale tool started from the panel leaves every tool button unlit', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await t.page.mouse.move(600, 400);
    await t.page.keyboard.press('s');
    assert.equal(await tool(), 'select');
    assert.equal(await t.page.locator('.tool[data-tool=scale]').count(), 0);
    await t.page.locator('#panel-scale .sc-measure').click();
    assert.equal(await tool(), 'scale');
    assert.equal(await t.page.locator('.tool[aria-pressed=true]:not([data-action])').count(), 0);
  });

  test('the snap switch is the same size and has the same border as a tool button, on or off', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const look = (sel) => t.page.evaluate((q) => {
      const el = document.querySelector(q);
      const r = el.getBoundingClientRect();
      const c = getComputedStyle(el);
      return { w: r.width, h: r.height, border: c.borderTopWidth + c.borderTopStyle, radius: c.borderTopLeftRadius };
    }, sel);
    const reference = await look('.tool[data-tool=trace]');
    assert.deepEqual(await look('#btn-snap'), reference, 'on');
    await t.page.locator('#btn-snap').click();
    assert.deepEqual(await look('#btn-snap'), reference, 'off');
    await t.page.locator('#btn-snap').click();
  });

  test('the snap switch toggles by click and by N, and says which it is', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const snap = t.page.locator('#btn-snap');
    assert.equal(await snap.getAttribute('aria-pressed'), 'true');
    await snap.click();
    assert.equal(await snap.getAttribute('aria-pressed'), 'false');
    assert.match(await snap.getAttribute('aria-label'), /off \(N\)/);
    await t.page.mouse.move(600, 400);
    await t.page.keyboard.press('n');
    assert.equal(await snap.getAttribute('aria-pressed'), 'true');
    assert.match(await snap.getAttribute('title'), /on \(N\)/);
  });
});

describe('the page control in the top bar', () => {
  test('clicking next and previous, typing a number, a wrong number and the page list', async () => {
    await manyPages(120);
    const index = () => t.page.evaluate(() => window.__app.store.activePageIndex);
    assert.match(await t.page.locator('#page-control').innerText(), /Page[\s\S]*of 120/);
    assert.equal(await t.page.locator('.page-prev').isDisabled(), true);
    await t.page.locator('.page-next').click();
    assert.equal(await index(), 1);
    assert.equal(await t.page.locator('.page-input').inputValue(), '2');
    await t.page.locator('.page-prev').click();
    assert.equal(await index(), 0);
    await t.page.locator('.page-input').click();
    await t.page.keyboard.type('107');
    await t.page.keyboard.press('Enter');
    await waitIdle(t);
    assert.equal(await index(), 106);
    assert.equal(await t.page.locator('.page-input').inputValue(), '107');
    await t.page.locator('.page-input').click();
    await t.page.keyboard.type('999');
    await t.page.keyboard.press('Enter');
    assert.equal(await t.page.locator('.page-input').getAttribute('aria-invalid'), 'true');
    assert.match(await t.page.locator('#status-hint').innerText(), /from 1 to 120/);
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.locator('.page-input').inputValue(), '107');
    await t.page.keyboard.press('PageUp');
    assert.equal(await index(), 105);
    await t.page.locator('.page-list').click();
    await t.page.locator('.menu-pages .menu-item').nth(4).click();
    await waitIdle(t);
    assert.equal(await index(), 4);
  });

  test('the page list opens below its button, and a double-click on the button leaves the page alone', async () => {
    await manyPages(12);
    await t.page.locator('.page-next').click();
    await t.page.locator('.page-next').click();
    const index = () => t.page.evaluate(() => window.__app.store.activePageIndex);
    assert.equal(await index(), 2);
    await t.page.locator('.page-list').click();
    const geo = await t.page.evaluate(() => ({ menu: document.querySelector('.menu-pages').getBoundingClientRect().top, button: document.querySelector('.page-list').getBoundingClientRect().bottom }));
    assert.ok(geo.menu >= geo.button, `menu top ${geo.menu} is below the button bottom ${geo.button}`);
    await t.page.keyboard.press('Escape');
    await t.page.locator('.page-list').dblclick();
    await waitIdle(t);
    assert.equal(await index(), 2, 'the page did not change');
  });

  test('the page list button looks like the file list button in the tab row', async () => {
    await manyPages(12);
    const look = (sel) => t.page.evaluate((q) => {
      const c = getComputedStyle(document.querySelector(q));
      return { border: c.borderTopWidth + c.borderTopStyle + c.borderTopColor, radius: c.borderTopLeftRadius, bg: c.backgroundColor };
    }, sel);
    await t.page.mouse.move(600, 400);
    assert.deepEqual(await look('.page-list'), await look('.tabs-list-button'));
  });

  test('letters typed in the page box do not trigger tool keys', async () => {
    await manyPages(5);
    await t.page.locator('.page-input').click();
    await t.page.keyboard.type('t');
    assert.equal(await tool(), 'select');
  });
});

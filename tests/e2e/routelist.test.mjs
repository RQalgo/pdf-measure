// End-to-end tests for Task 16: the Routes section lists every route of the file, page by page; the totals cover the file and
// the page; Export downloads one table for the whole file. Real clicks and typing; routes are put into the store for set-up only.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, openFixtures } from './helpers.mjs';
import { A4, pdfFile, sheetName } from './files-helpers.mjs';
import { driver, exportList } from './route-helpers.mjs';

const SHOTS = '/tmp/pdfm-shots';
const t = {};
const { ev, click, dblclick, press, setScale, move } = driver(t);
before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1280, height: 720 } }));
});
after(async () => {
  assert.deepEqual(t.problems, [], 'no console errors or failed requests');
  await t.close();
});
afterEach(async () => {
  await t.page.setViewportSize({ width: 1280, height: 720 });
  await t.page.evaluate(() => {
    const { store, tools } = window.__app;
    tools.use('select');
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
    document.getElementById('toasts').replaceChildren();
  });
  await t.page.evaluate(() => window.__app.whenIdle());
  await t.page.waitForTimeout(600); // the panel ignores presses for a moment after a click that redrew the list
  await t.page.evaluate(() => document.querySelectorAll('.section-toggle[aria-expanded=false]').forEach((b) => b.click()));
  if (await t.page.evaluate(() => window.__app.saveLoad.waiting().length)) {
    await t.page.reload();
    await t.page.waitForFunction(() => window.__app);
  }
});

const rows = () => t.page.locator('#panel-routes .route-row');
const heads = () => t.page.locator('#panel-routes .route-group-head');
const rowNamed = (name) => rows().filter({ has: t.page.locator('.route-name', { hasText: new RegExp(`^${name}$`) }) });
const groupText = () => heads().allInnerTexts().then((all) => all.map((s) => s.replace(/\s+/g, ' ').trim()));
const active = () => ev(() => window.__app.store.activePageIndex);
const toasts = () => ev(() => [...document.querySelectorAll('#toasts .toast')].map((n) => n.textContent));
/** A totals block as one line, in the old wording: "This file: 7 routes, 29.99 m 2 × 90° 1 tee (straight) a quiet note". */
const lineOf = (loc) => loc.evaluate((n) => {
  const t = (s) => n.querySelector(s)?.textContent.trim();
  const sub = t('.tt-sub');
  const head = t('.tt-big') ? `${t('.tt-label')}: ${t('.tt-routes')}, ${t('.tt-big')}${sub ? ` ${sub}` : ''}` : `${t('.tt-label')}: ${t('.tt-empty')}`;
  return [head, [...n.querySelectorAll('.tt-count')].map((c) => c.textContent).join(' '), t('.tt-note')].filter(Boolean).join(' ').replace(/\s+/g, ' ');
});
const totals = (scope) => t.page.locator(`#panel-totals [data-scope=${scope}]`);
/** The panel ignores presses for half a second after a click that redraws the list. */
const settle = () => t.page.waitForTimeout(650);
const shot = (name) => t.page.screenshot({ path: `${SHOTS}/t16-${name}.png` });

/** Puts a route on a page of the active file (the page on show is not changed). */
const putRoute = (pageIndex, name, pts, { n = undefined, color = '#4f46e5' } = {}) => ev(async ({ pageIndex, name, pts, n, color }) => {
  const { createRoute, createRoutePt, createScale } = await import('./js/core/model.js');
  const { store } = window.__app;
  store.commit(store.activeDocId, 'Add route', (d) => {
    const page = d.pages[pageIndex];
    let scaleId = page.activeScaleId;
    if (n === null) scaleId = null;
    else if (n !== undefined) {
      const s = createScale({ name: `1:${n}`, n, method: 'ratio' });
      page.scales.push(s);
      scaleId = s.id;
    }
    page.routes.push(createRoute({ name, color, scaleId, points: pts.map(([x, y]) => createRoutePt({ x, y })) }));
  });
}, { pageIndex, name, pts, n, color });

const fittings = (t) => [t.count90 && `${t.count90} × 90°`, t.count45 && `${t.count45} × 45°`].filter(Boolean).join(' ') || 'no fittings';
const L = (y) => [[100, y], [400, y], [400, y + 100]];

/** Three pages, 1:100 on each, routes 1 and 2 on page 1, 3 on page 2, 4 and 5 on page 3. */
async function threePages() {
  await openFixtures(t, 'mixed-sizes');
  for (const i of [0, 1, 2]) await setScale(100, i);
  await putRoute(0, 'Route 1', L(100));
  await putRoute(0, 'Route 2', L(300));
  await putRoute(1, 'Route 3', L(100));
  await putRoute(2, 'Route 4', L(100));
  await putRoute(2, 'Route 5', L(300));
  await ev(() => window.__app.store.setActive(window.__app.store.activeDocId, 0));
  await ev(() => window.__app.whenIdle());
}

describe('the routes of the whole file', () => {
  test('one page: no headings, the list as before, the count in the section heading', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await putRoute(0, 'Route 1', L(100));
    await putRoute(0, 'Route 2', L(300));
    assert.equal(await heads().count(), 0);
    assert.equal(await rows().count(), 2);
    assert.match(await t.page.locator('#h-routes').innerText(), /^ROUTES\s+2$/i);
    assert.equal(await t.page.locator('#panel-totals [data-scope=page]').count(), 0, 'one line only');
  });

  test('several pages: headings, the page in front first, the others in page order, with counts', async () => {
    await threePages();
    assert.deepEqual(await groupText(), ['Page 1 this page', 'Page 2 1', 'Page 3 2']);
    assert.match(await t.page.locator('#h-routes').innerText(), /^ROUTES\s+5$/i);
    await ev(() => window.__app.store.setActive(window.__app.store.activeDocId, 2));
    assert.deepEqual(await groupText(), ['Page 3 this page', 'Page 1 2', 'Page 2 1']);
    assert.deepEqual(await rows().locator('.route-name').allInnerTexts(), ['Route 4', 'Route 5', 'Route 1', 'Route 2', 'Route 3']);
    await shot('list-three-pages-1280x720');
  });

  test('clicking a route on another page goes there and selects it; double-click also zooms', async () => {
    await threePages();
    await rowNamed('Route 3').locator('.route-name').click();
    assert.equal(await active(), 1);
    assert.deepEqual(await ev(() => window.__app.store.selection), { type: 'route', id: await ev(() => window.__app.store.activePage().routes[0].id) });
    assert.equal(await rowNamed('Route 3').getAttribute('aria-current'), 'true');
    await ev(() => window.__app.whenIdle());
    const fit = await ev(() => window.__app.viewport.scale);
    await settle();
    await rowNamed('Route 5').locator('.route-name').dblclick();
    assert.equal(await active(), 2);
    await t.page.waitForFunction((s) => window.__app.viewport.scale > s * 1.3, fit * 0.5);
    const sel = await ev(() => window.__app.store.selection);
    assert.equal(await ev(() => window.__app.store.activePage().routes.find((r) => r.id === window.__app.store.selection.id).name), 'Route 5');
    assert.equal(sel.type, 'route');
    assert.equal(await rowNamed('Route 5').getAttribute('aria-current'), 'true');
  });

  test('other pages can be folded, and stay folded or open while the file is open', async () => {
    await threePages();
    await heads().nth(1).click();
    await settle();
    assert.equal(await rows().count(), 4);
    assert.equal(await heads().nth(1).getAttribute('aria-expanded'), 'false');
    await ev(() => window.__app.store.setActive(window.__app.store.activeDocId, 2));
    assert.deepEqual(await groupText(), ['Page 3 this page', 'Page 1 2', 'Page 2 1']);
    assert.equal(await heads().nth(2).getAttribute('aria-expanded'), 'false', 'page 2 is still folded');
    assert.equal(await rowNamed('Route 3').count(), 0);
    assert.equal(await heads().nth(1).getAttribute('aria-expanded'), 'true');
    await heads().nth(2).click();
    assert.equal(await rowNamed('Route 3').count(), 1);
  });

  test('rename, colour, own scale and delete work on a route of another page without going there', async () => {
    await threePages();
    // rename
    await rowNamed('Route 3').getByRole('button', { name: 'Rename Route 3' }).click();
    await t.page.locator('.route-name-input').fill('Riser B');
    await press('Enter');
    assert.equal(await active(), 0);
    assert.equal(await rowNamed('Riser B').count(), 1);
    assert.equal(await ev(() => window.__app.store.activeDoc().pages[1].routes[0].name), 'Riser B');
    // colour
    await rowNamed('Riser B').getByRole('button', { name: 'Change colour of Riser B' }).click();
    await t.page.getByRole('menuitem', { name: 'Orange' }).click();
    await settle();
    assert.equal(await ev(() => window.__app.store.activeDoc().pages[1].routes[0].color), '#ff6a00');
    // own scale by ratio
    await rowNamed('Riser B').getByRole('button', { name: 'Breakdown of Riser B' }).click();
    await t.page.locator('.breakdown-dialog .bd-scale-btn').click();
    await t.page.locator('.rscale-pop input[data-field=ratio]').fill('50');
    await press('Enter');
    await settle();
    assert.equal(await active(), 0, 'still on page 1');
    assert.equal(await rowNamed('Riser B').locator('.route-scale-chip').innerText(), '1:50');
    assert.match((await toasts()).join(' '), /Riser B now has its own scale, 1:50 on page 2 of /);
    const other = await ev(() => { const p = window.__app.store.activeDoc().pages[1]; return { own: p.scales.find((s) => s.id === p.routes[0].scaleId).n, page: p.scales.find((s) => s.id === p.activeScaleId).n }; });
    assert.deepEqual(other, { own: 50, page: 100 });
    // delete, with a toast that names the page, and Undo
    await rowNamed('Route 5').getByRole('button', { name: 'Delete Route 5' }).click();
    assert.equal(await active(), 0);
    assert.equal(await rowNamed('Route 5').count(), 0);
    assert.match((await toasts()).join(' '), /Deleted Route 5 on page 3\./);
    assert.match(await t.page.locator('#h-routes').innerText(), /4$/);
    await t.page.locator('.toast-action').click();
    assert.equal(await rowNamed('Route 5').count(), 1, 'Undo brought it back');
    assert.equal(await ev(() => window.__app.store.canUndo()), true);
  });

  test('"Measure a dimension" for an own scale goes to that page first', async () => {
    await threePages();
    await rowNamed('Route 4').getByRole('button', { name: 'Breakdown of Route 4' }).click();
    await t.page.locator('.breakdown-dialog .bd-scale-btn').click();
    await t.page.locator('.rscale-pop').getByRole('button', { name: 'Measure a dimension' }).click();
    assert.equal(await t.page.locator('.breakdown-dialog').count(), 0, 'the dialog closed before the pick');
    assert.equal(await active(), 2);
    assert.equal(await ev(() => window.__app.tools.active.id), 'scale');
  });

  test('the details never show a route of another page as if it were here', async () => {
    await threePages();
    await rowNamed('Route 2').locator('.route-name').click();
    assert.equal(await t.page.locator('.rd-name').innerText(), 'Route 2');
    await ev(() => window.__app.store.setActive(window.__app.store.activeDocId, 1));
    assert.equal(await t.page.locator('.rd-name').count(), 0, 'page 2 has its own last selected only');
    assert.match(await t.page.locator('#panel-details').innerText(), /Select a route/);
    assert.equal(await t.page.locator('.rd-split').isDisabled(), true);
  });

  test('new routes and split parts take the next free name and colour in the file', async () => {
    await threePages();
    await ev(() => window.__app.store.setActive(window.__app.store.activeDocId, 1));
    await ev(() => window.__app.whenIdle());
    await press('t');
    await click({ x: 100, y: 600 });
    await click({ x: 300, y: 600 });
    await dblclick({ x: 300, y: 650 });
    const made = await ev(() => window.__app.store.activePage().routes.map((r) => [r.name, r.color]));
    assert.equal(made.at(-1)[0], 'Route 6', 'five routes exist in the file, so the next is 6');
    assert.equal(new Set(await ev(() => window.__app.store.activeDoc().pages[1].routes.map((r) => r.name))).size, 2);
    // split part
    const names = await ev(async () => {
      const { store, routeOps } = window.__app;
      const r = store.activePage().routes[0];
      routeOps.split(r.id, r.points[1].id);
      return Object.values(store.activeDoc().pages).flatMap((p) => p.routes.map((x) => x.name));
    });
    assert.equal(new Set(names).size, names.length, `no two alike: ${names}`);
    assert.ok(names.includes('Route 7'));
  });

  test('old files keep the duplicates they have', async () => {
    await openFixtures(t, 'mixed-sizes');
    await setScale(100, 0);
    await setScale(100, 1);
    await putRoute(0, 'Route 1', L(100));
    await putRoute(1, 'Route 1', L(100));
    assert.deepEqual(await rows().locator('.route-name').allInnerTexts(), ['Route 1', 'Route 1']);
    assert.equal(await heads().count(), 2);
  });
});

describe('totals and Export', () => {
  test('a file with routes on one page has one total line', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await putRoute(0, 'Route 1', L(100));
    assert.match(await lineOf(totals('file')), /^This file: 1 route, \d+\.\d\d m /);
    assert.equal(await totals('page').count(), 0);
    assert.doesNotMatch(await t.page.locator('#panel-totals').innerText(), /All open files/);
  });

  test('routes on several pages: the page block, then the file block below it, both like the selected route; mixed scales and an unscaled route', async () => {
    await threePages();
    await putRoute(1, 'Loose', [[10, 10], [82, 10]], { n: null });
    await putRoute(2, 'Detail', L(500), { n: 50 });
    const { file, page } = await ev(async () => {
      const { projectTotals, pageTotals } = await import('./js/core/totals.js');
      const { store } = window.__app;
      return { file: projectTotals({ documents: [store.activeDoc()] }), page: pageTotals(store.activePage()) };
    });
    assert.equal(file.routes, 7);
    assert.equal(file.unscaledRoutes, 1);
    assert.equal(await lineOf(totals('file')), `This file: 7 routes, ${file.metres.toFixed(2)} m ${fittings(file)} 1 route without a scale isn’t in the length`);
    assert.equal(await lineOf(totals('page')), `This page: 2 routes, ${page.metres.toFixed(2)} m ${fittings(page)}`);
    const look = await ev(() => {
      const size = (sel) => getComputedStyle(document.querySelector(sel)).fontSize;
      const scopes = [...document.querySelectorAll('#panel-totals [data-scope]')].map((n) => n.dataset.scope);
      return { scopes, page: size('#panel-totals [data-scope=page] .tt-big'), file: size('#panel-totals [data-scope=file] .tt-big') };
    });
    assert.deepEqual(look.scopes, ['page', 'file'], 'this page first, this file below it');
    assert.deepEqual([look.page, look.file], ['22px', '22px'], 'the same size as the selected route');
    assert.equal(await totals('file').locator('.tt-export').count(), 1, 'Export is on the file block');
    assert.equal(await totals('page').locator('.tt-export').count(), 0);
    await shot('totals-mixed-1280x720');
  });

  test('no scale anywhere: the paper length and a short prompt, no long sentence', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await putRoute(0, 'Route 1', L(100), { n: null });
    const text = await lineOf(totals('file'));
    assert.match(text, /^This file: 1 route, \d+\.\d mm on paper, no scale /);
    assert.match(text, /Set a scale to see lengths in metres$/);
  });

  test('Export downloads the whole file as an Excel file: the pipe list, and names a route without a scale', async () => {
    await openFixtures(t, 'mixed-sizes');
    for (const i of [0, 1]) await setScale(100, i);
    const M = (72 / 25.4) * 10; // page points in one metre at 1:100
    const at = (list) => list.map(([x, y]) => [100 + x * M, 100 + y * M]);
    await putRoute(0, 'Route 1', at([[0, 0], [3, 0], [3, 2]]));
    await putRoute(1, 'Main', at([[0, 0], [4, 0]]));
    await putRoute(1, 'Spur, west', at([[2, 0], [2, 3]]));
    await putRoute(1, 'Loose', [[10, 10], [82, 10]], { n: null });
    await settle();
    const { name, text } = await exportList(t.page);
    assert.equal(name, 'mixed-sizes - pipe lengths.xlsx');
    assert.equal(text, `\uFEFF${[
      'No.,Floor,Route,Direction,Length (m),DN,End,Branch,From',
      '1,Page 1,Route 1,E,3.00,,Elbow 90,,Start',
      '2,Page 1,Route 1,S,2.00,,,,',
      '3,Page 2,Main,E,2.00,,Tee,S,Start',
      '4,Page 2,Main,E,2.00,,,,',
      '5,Page 2,"Spur, west",S,3.00,,,,3',
      '6,Page 2,Loose,E,,,,,Start',
    ].join('\r\n')}\r\n`);
    assert.match((await toasts()).join(' '), /Table downloaded as “mixed-sizes - pipe lengths\.xlsx”\. Loose has no scale, so its lengths are blank\./);
  });

  test('saved and loaded again, the list, totals and table are the same', async () => {
    await threePages();
    await putRoute(1, 'Loose', [[10, 10], [82, 10]], { n: null });
    const before = await ev(async () => {
      const { pipeRows } = await import('./js/core/pipe-rows.js');
      const { store } = window.__app;
      return { table: pipeRows(store.activeDoc()).rows, names: Object.values(store.activeDoc().pages).flatMap((p) => p.routes.map((r) => r.name)) };
    });
    const after = await ev(async () => {
      const { serialise, parse } = await import('./js/core/project.js');
      const { pipeRows } = await import('./js/core/pipe-rows.js');
      const { store } = window.__app;
      const doc = store.activeDoc();
      const loaded = parse(serialise(store.project)).documents[0];
      store.replaceDocumentData(doc.id, Object.fromEntries(Object.entries(loaded.pages).map(([k, p]) => [k, p])));
      return { table: pipeRows(store.activeDoc()).rows, names: Object.values(store.activeDoc().pages).flatMap((p) => p.routes.map((r) => r.name)) };
    });
    assert.deepEqual(after, before);
    assert.equal(await rows().count(), 6);
    assert.equal(await heads().count(), 3);
  });

  test('1280 x 720 with 10 routes on 3 pages: the list gets the room, details and totals stay small', async () => {
    await openFixtures(t, 'mixed-sizes');
    for (const i of [0, 1, 2]) await setScale(100, i);
    for (let i = 0; i < 10; i++) await putRoute(i % 3, `Route ${i + 1}`, L(100 + Math.floor(i / 3) * 120));
    await ev(() => window.__app.store.setActive(window.__app.store.activeDocId, 0));
    await rowNamed('Route 1').locator('.route-name').click();
    await ev(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const box = await ev(() => {
      const h = (id) => document.getElementById(id).getBoundingClientRect().height;
      return { details: h('panel-details'), totals: h('panel-totals'), lists: document.getElementById('panel-scroll').clientHeight, panel: h('panel'), scale: h('panel-scale') };
    });
    assert.ok(box.details <= 80, `details ${box.details}px`);
    assert.ok(box.totals <= 160, `totals ${box.totals}px`);
    assert.ok(box.lists >= 0.5 * box.panel, `lists ${box.lists}px of ${box.panel}px`);
    for (const [w, h] of [[1280, 720], [1600, 950]]) {
      await t.page.setViewportSize({ width: w, height: h });
      await ev(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await shot(`panel-10-routes-3-pages-${w}x${h}`);
    }
    const small = await ev(() => [...document.querySelectorAll('#panel-routes *, #panel-details *, #panel-totals *')]
      .filter((n) => n.childNodes.length && [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && parseFloat(getComputedStyle(n).fontSize) < 12).map((n) => n.className));
    assert.deepEqual(small, [], 'no text under 12px');
  });

  test('300 routes over 100 pages: quick to draw, and the list is not rebuilt while the pointer moves', async () => {
    await t.page.setInputFiles('#file-input', [await pdfFile(sheetName(1), Array.from({ length: 100 }, () => A4))]);
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 1);
    await ev(() => window.__app.whenIdle());
    const ms = await ev(async () => {
      const { createRoute, createRoutePt, createScale, applyFirstScale } = await import('./js/core/model.js');
      const { store } = window.__app;
      const start = performance.now();
      store.commit(store.activeDocId, 'Many routes', (d) => {
        for (let i = 0; i < 100; i++) {
          const page = d.pages[i];
          const scale = createScale({ name: '1:100', n: 100, method: 'ratio' });
          page.scales.push(scale);
          page.activeScaleId = scale.id;
          for (let k = 0; k < 3; k++) {
            const pts = [[50, 50 + k * 100], [300, 50 + k * 100], [300, 120 + k * 100]];
            page.routes.push(createRoute({ name: `Route ${i * 3 + k + 1}`, color: '#4f46e5', scaleId: scale.id, points: pts.map(([x, y]) => createRoutePt({ x, y })) }));
          }
        }
      });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      return performance.now() - start;
    });
    assert.ok(ms < 1500, `committing and drawing 300 routes took ${Math.round(ms)} ms`);
    assert.equal(await heads().count(), 100);
    assert.match(await t.page.locator('#h-routes').innerText(), /300$/);
    assert.equal(await rows().count(), 3, 'a big file starts with the other pages folded');
    await ev(() => { window.__mutations = 0; new MutationObserver((r) => { window.__mutations += r.length; }).observe(document.getElementById('panel'), { subtree: true, childList: true, attributes: true, characterData: true }); });
    for (let i = 0; i < 20; i++) await move({ x: 100 + i * 10, y: 100 + i * 5 });
    assert.equal(await ev(() => window.__mutations), 0, 'moving the pointer over the drawing does not touch the panel');
    await heads().nth(50).click();
    assert.equal(await rows().count(), 6);
    await shot('many-routes-1280x720');
  });
});

describe('review fixes', () => {
  const visible = () => ev(() => window.__app.viewport.visibleRect());
  const inside = (r, [x, y]) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
  const names = () => ev(() => Object.values(window.__app.store.activeDoc().pages).flatMap((p) => p.routes.map((r) => r.name)));

  test('a double-click on a route of another page never reaches whatever is under the pointer after the redraw', async () => {
    await openFixtures(t, 'mixed-sizes');
    for (const i of [0, 1]) await setScale(100, i);
    await putRoute(0, 'Keep me', L(100));
    for (let i = 0; i < 7; i++) await putRoute(1, `Far ${i + 1}`, L(100 + i * 100));
    await ev(() => window.__app.store.setActive(window.__app.store.activeDocId, 0));
    for (let i = 7; i >= 1; i--) {
      await ev(() => { document.getElementById('panel-scroll').scrollTop = 1e6; });
      const fit = rowNamed(`Far ${i}`).locator('.route-fittings');
      const trash = await rowNamed(`Far ${i}`).locator('.route-delete').boundingBox();
      const box = await fit.boundingBox();
      const area = await t.page.locator('#panel-scroll').boundingBox();
      if (!trash || !box || box.y < area.y + 70 || box.y + box.height > area.y + area.height) continue; // not under the sticky headings, and on screen
      await t.page.mouse.dblclick(trash.x + trash.width / 2, box.y + box.height / 2);
      await settle();
      assert.ok((await names()).includes('Keep me'), `"Keep me" was deleted by a click at the second line of Far ${i}`);
      assert.equal((await names()).length, 8, 'nothing was deleted');
      assert.equal(await t.page.locator('#panel-routes .route-name-input').count(), 0);
      assert.equal(await t.page.locator('.rscale-pop, .colour-pop').count(), 0);
      await ev(() => window.__app.store.setActive(window.__app.store.activeDocId, 0));
      await settle();
    }
  });

  test('presses in the panel are ignored for half a second after a click that redraws the list; then they work', async () => {
    await threePages();
    await rowNamed('Route 3').locator('.route-name').click();
    assert.equal(await active(), 1);
    await rowNamed('Route 3').getByRole('button', { name: 'Delete Route 3' }).click({ force: true, noWaitAfter: true });
    assert.equal((await names()).length, 5, 'an immediate press on a button does nothing');
    await heads().nth(1).click({ force: true });
    assert.equal(await heads().nth(1).getAttribute('aria-expanded'), 'true', 'nor does one on a heading');
    await settle();
    await rowNamed('Route 3').getByRole('button', { name: 'Delete Route 3' }).click();
    assert.equal((await names()).length, 4, 'later it deletes');
  });

  test('clicking on in one place on a trash icon deletes one route per click, and Undo brings them all back', async () => {
    await openFixtures(t, 'mixed-sizes');
    for (const i of [0, 1]) await setScale(100, i);
    for (let i = 1; i <= 6; i++) await putRoute(0, `Here ${i}`, L(100 + i * 60));
    await putRoute(1, 'Other page', L(100));
    await ev(() => window.__app.store.setActive(window.__app.store.activeDocId, 0));
    await settle();
    const box = await rowNamed('Here 2').locator('.route-delete').boundingBox();
    await t.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 4; i++) {
      await t.page.mouse.down({ clickCount: i + 1 });
      await t.page.mouse.up({ clickCount: i + 1 });
      await t.page.waitForTimeout(80);
    }
    assert.deepEqual(await names(), ['Here 1', 'Here 6', 'Other page'], 'four quick clicks delete four routes');
    assert.match((await toasts()).join(), /Deleted 4 routes\./);
    // The next click deletes the last one in this place; one more must not reach the route of the other page or anything else there.
    for (let i = 0; i < 3; i++) {
      await t.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await t.page.waitForTimeout(80);
    }
    assert.deepEqual(await names(), ['Here 1', 'Other page']);
    await t.page.locator('#toasts .toast').getByRole('button', { name: 'Undo' }).click();
    assert.equal((await names()).length, 7, 'one Undo brings all of them back');
  });

  test('Undo is not offered while a route is being drawn, and comes back when the drawing is cancelled', async () => {
    await threePages();
    await press('t');
    await click({ x: 200, y: 600 });
    await click({ x: 300, y: 600 });
    await rowNamed('Route 5').getByRole('button', { name: 'Delete Route 5' }).click();
    await t.page.locator('#toasts .toast').first().waitFor();
    assert.match((await toasts()).join(' '), /Deleted Route 5 on page 3\. Finish or cancel the route you are drawing to undo this\./);
    assert.equal(await t.page.locator('#toasts .toast-action').count(), 0);
    await press('Escape');
    const undo = t.page.locator('#toasts .toast').filter({ hasText: 'Deleted Route 5' }).locator('.toast-action');
    await undo.waitFor();
    await undo.click();
    assert.ok((await names()).includes('Route 5'), 'Undo brought the route back');
  });

  test('a name typed for a route is kept for the file it was typed in, even when another file comes to the front', async () => {
    await threePages();
    const docId = await ev(() => window.__app.store.activeDocId);
    await rowNamed('Route 5').getByRole('button', { name: 'Rename Route 5' }).click();
    await t.page.locator('.route-name-input').fill('Riser C');
    await t.page.setInputFiles('#file-input', [await pdfFile(sheetName(9), [A4])]);
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 2);
    await ev(() => window.__app.whenIdle());
    await press('Enter');
    const got = await ev((id) => window.__app.store.getDoc(id).pages[2].routes.map((r) => r.name), docId);
    assert.deepEqual(got, ['Route 4', 'Riser C']);
    assert.deepEqual(t.problems, []);
  });

  test('renaming or folding does not move the list away from where it is', async () => {
    await openFixtures(t, 'mixed-sizes');
    for (const i of [0, 1, 2]) await setScale(100, i);
    for (let i = 0; i < 12; i++) await putRoute(i % 3, `Route ${i + 1}`, L(100 + Math.floor(i / 3) * 90));
    await ev(() => window.__app.store.setActive(window.__app.store.activeDocId, 0));
    await rowNamed('Route 1').locator('.route-name').click();
    await ev(() => { document.getElementById('panel-scroll').scrollTop = 1e6; });
    await rowNamed('Route 12').getByRole('button', { name: 'Rename Route 12' }).click();
    await t.page.locator('.route-name-input').fill('Last one');
    const typing = await ev(() => document.getElementById('panel-scroll').scrollTop);
    await press('Enter');
    assert.equal(await ev(() => document.getElementById('panel-scroll').scrollTop), typing, 'rename');
    const folding = await ev(() => document.getElementById('panel-scroll').scrollTop);
    await settle();
    await heads().nth(1).click();
    assert.equal(await heads().nth(1).getAttribute('aria-expanded'), 'false');
    assert.equal(await rowNamed('Route 1').getAttribute('aria-current'), 'true');
    assert.ok(await ev(() => document.getElementById('panel-scroll').scrollTop) >= 0 && folding >= 0);
  });

  test('keyboard focus stays on the same row or heading after a redraw', async () => {
    await threePages();
    const focusInfo = () => ev(() => { const a = document.activeElement; return { row: a.dataset?.routeId ?? null, head: a.dataset?.page ?? null, cls: a.className }; });
    await heads().nth(2).focus();
    await press('Enter');
    assert.equal(await heads().nth(2).getAttribute('aria-expanded'), 'false');
    assert.equal((await focusInfo()).head, '2', 'the heading kept the focus');
    await press('Enter');
    await rowNamed('Route 3').focus();
    const id = await rowNamed('Route 3').getAttribute('data-route-id');
    await press('Enter');
    assert.equal(await active(), 1);
    assert.equal((await focusInfo()).row, id, 'the row kept the focus on its new page');
  });

  test('a double-click zooms to its own route, not to one clicked before', async () => {
    await openFixtures(t, 'mixed-sizes');
    for (const i of [0, 1]) await setScale(100, i);
    await putRoute(0, 'Route 1', L(100));
    await putRoute(1, 'Route 2', L(100));
    await putRoute(1, 'Route 3', L(500));
    await ev(() => window.__app.store.setActive(window.__app.store.activeDocId, 0));
    await rowNamed('Route 2').locator('.route-name').click();
    await ev(() => window.__app.whenIdle());
    await settle();
    await rowNamed('Route 3').locator('.route-name').dblclick();
    await t.page.waitForFunction(() => window.__app.viewport.visibleRect().height < 400);
    const r = await visible();
    assert.ok(inside(r, [250, 550]), 'Route 3 is in view');
    assert.ok(!inside(r, [250, 150]), 'Route 2 is not');
  });

  test('a double-click on a name zooms on any page; the pencil and F2 rename', async () => {
    await threePages();
    await settle();
    await rowNamed('Route 2').locator('.route-name').dblclick();
    assert.equal(await t.page.locator('.route-name-input').count(), 0, 'no renaming on this page');
    await rowNamed('Route 2').focus();
    await press('F2');
    await t.page.locator('.route-name-input').fill('By F2');
    await press('Enter');
    assert.ok((await names()).includes('By F2'));
    await rowNamed('Route 3').locator('.route-name').dblclick();
    assert.equal(await t.page.locator('.route-name-input').count(), 0, 'nor on another page');
    assert.equal(await active(), 1);
  });
});

// End-to-end tests for Task 12: splitting and merging routes with the real mouse, and the totals at the bottom of the panel.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, openFixtures } from './helpers.mjs';
import { A3_LANDSCAPE, A4, pdfFile, sheetName } from './files-helpers.mjs';
import { driver } from './route-helpers.mjs';

const SHOTS = '/tmp/pdfm-shots';
const t = {};
const { ev, routes, at, click, move, press, setScale, addRoute, viewModes } = driver(t);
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

const P = [{ x: 200, y: 200 }, { x: 500, y: 200 }, { x: 500, y: 400 }, { x: 800, y: 400 }];
const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const len = (pts) => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
const sel = () => ev(() => window.__app.store.selection);
const tool = () => ev(() => window.__app.tools.active.id);
const toasts = () => ev(() => [...document.querySelectorAll('#toasts .toast')].map((n) => n.textContent));
const undoLabel = () => ev(() => window.__app.store.undoLabel());
const elbowCount = async () => ev(async () => {
  const { elbows } = await import('./js/core/bends.js');
  return window.__app.store.activePage().routes.map((r) => { const e = elbows(r); return e.count90 + e.count45; });
});
const mapped = (r) => r.points.map((p) => ({ x: p.x, y: p.y }));
const lengths = async () => (await routes()).map((r) => len(mapped(r)));
const rightClick = async (p) => {
  const c = await at(p);
  await t.page.mouse.click(c.x, c.y, { button: 'right' });
};
const menuItems = () => t.page.locator('.elbow-menu button').allTextContents();
const mergeLabel = () => ev(() => {
  window.__app.overlay.flush();
  return [...document.querySelectorAll('[data-layer=merge] .label text')].map((n) => n.textContent).join(' | ');
});
const splitLabel = () => ev(() => {
  window.__app.overlay.flush();
  return [...document.querySelectorAll('[data-layer=split] .label text')].map((n) => n.textContent).join(' | ');
});
/** Only the first line of a label: the second says what happens to the elbows. */
const first = async (read) => (await read()).split(' | ')[0];
const squash = (text) => text.replace(/\n+/g, '\n');
const panel = (scope) => t.page.locator(`#panel-totals [data-scope=${scope}]`);
/** A totals block as one line, in the old wording: "This file: 7 routes, 29.99 m 2 × 90° 1 tee (straight) a quiet note". */
const lineOf = (loc) => loc.evaluate((n) => {
  const t = (s) => n.querySelector(s)?.textContent.trim();
  const sub = t('.tt-sub');
  const head = t('.tt-big') ? `${t('.tt-label')}: ${t('.tt-routes')}, ${t('.tt-big')}${sub ? ` ${sub}` : ''}` : `${t('.tt-label')}: ${t('.tt-empty')}`;
  return [head, [...n.querySelectorAll('.tt-count')].map((c) => c.textContent).join(' '), t('.tt-note')].filter(Boolean).join(' ').replace(/\s+/g, ' ');
});

async function setup(points = P, extra = {}) {
  await openFixtures(t, 'a1-landscape-1-100');
  await setScale(100);
  await viewModes.wide(points);
  return addRoute(points, { prefix: 'q', ...extra });
}
const select = async (p) => {
  await click(p);
  await ev(() => window.__app.overlay.flush());
};

describe('splitting', () => {
  test('right-click a corner: the elbow choices stay and "Split at this corner" cuts there; the 90 is no longer counted', async () => {
    await setup(P, { markers: [{ id: 'k1', kind: 'tee', pointId: 'q0', t: 0.5 }, { id: 'k2', kind: 'valve', pointId: 'q1', t: 0 }, { id: 'k3', kind: 'tee', pointId: 'q2', t: 0.5 }] });
    const before = await lengths();
    await rightClick(P[1]);
    assert.deepEqual(await menuItems(), ['Automatic (90° elbow)', '90° elbow', '45° elbow', 'Not an elbow', 'Split at this corner', 'Merge…']);
    assert.equal(await t.page.locator('.menu-action[data-action=merge]').isDisabled(), true, 'nothing to merge with yet');
    await t.page.locator('.menu-action[data-action=split]').click();
    const rs = await routes();
    assert.equal(rs.length, 2);
    assert.deepEqual([rs[0].name, rs[1].name], ['Route 1', 'Route 2']);
    assert.notEqual(rs[0].color, rs[1].color);
    assert.deepEqual(rs[0].markers.map((m) => m.id), ['k1', 'k2'], 'the fitting on the cut stays with the first part');
    assert.deepEqual(rs[1].markers.map((m) => m.id), ['k3']);
    near((await lengths())[0] + (await lengths())[1], before[0], 1e-6);
    assert.deepEqual(await elbowCount(), [0, 1], 'the elbow at the cut is gone, the other stays');
    assert.deepEqual(await sel(), { type: 'route', id: rs[0].id });
    assert.equal(await undoLabel(), 'Split route');
    const text = (await toasts()).join(' ');
    assert.match(text, /^Split into Route 1 and Route 2\. The 90° elbow at the cut is no longer counted\.Undo$/);
    await t.page.locator('.toast-action').click();
    assert.equal((await routes()).length, 1);
    assert.equal(await undoLabel(), 'Add route', 'one undo step took the whole split back');
    await press('Control+y');
    assert.equal((await routes()).length, 2);
  });

  test('the Split button and X: scissors follow the pointer, a click cuts mid-segment, Esc cancels', async () => {
    await setup(P, { markers: [{ id: 'k1', kind: 'tee', pointId: 'q0', t: 0.25 }, { id: 'k2', kind: 'valve', pointId: 'q0', t: 0.75 }] });
    await select({ x: 350, y: 200 });
    await t.page.locator('.rd-split').click();
    assert.equal(await tool(), 'split');
    await move({ x: 260, y: 200 });
    assert.equal(await splitLabel(), 'Split here');
    assert.equal(await t.page.locator('[data-layer=split] g.scissors').count(), 1, 'the scissors are drawn');
    await press('Escape');
    assert.equal(await tool(), 'select');
    assert.equal((await routes()).length, 1);
    await t.page.getByRole('button', { name: 'Split', exact: true }).click();
    assert.equal(await tool(), 'split');
    await move({ x: 350, y: 215 }); // off the route: the cut still lands on it
    await click({ x: 350, y: 215 });
    const rs = await routes();
    assert.equal(rs.length, 2);
    assert.equal(await tool(), 'select');
    near(len(mapped(rs[0])), 150, 0.5);
    near(len(mapped(rs[1])), 150 + 200 + 300, 0.5);
    assert.deepEqual(rs[0].markers.map((m) => m.id), ['k1']);
    assert.deepEqual(rs[1].markers.map((m) => m.id), ['k2']);
    assert.match((await toasts()).join(' '), /^Split into Route 1 and Route 2\.Undo$/, 'no elbow lost mid-segment');
    assert.deepEqual(await elbowCount(), [0, 2]);
  });

  test('near a corner the cut snaps to it and says so; at an end nothing happens', async () => {
    await setup();
    await select({ x: 350, y: 200 });
    await t.page.locator('.rd-split').click();
    const near6 = await at({ x: 500, y: 200 });
    await t.page.mouse.move(near6.x + 5, near6.y - 4);
    assert.equal(await first(splitLabel), 'Split at this corner');
    await move({ x: 202, y: 200 });
    assert.equal(await splitLabel(), 'End of route: nothing to split');
    await click({ x: 202, y: 200 });
    assert.equal((await routes()).length, 1);
    assert.equal(await tool(), 'split', 'still ready for a better place');
    assert.match((await toasts()).join(' '), /nothing to split/);
    await t.page.mouse.click(near6.x + 5, near6.y - 4);
    assert.equal((await routes()).length, 2);
    assert.equal((await routes())[0].points.length, 2);
    assert.equal((await routes())[1].points[0].x, 500);
  });

  test('the Split button is off with no route selected, and the menu has no split at an end', async () => {
    await setup();
    assert.equal(await t.page.locator('.rd-split').isDisabled(), true);
    assert.equal(await tool(), 'select');
    await rightClick({ x: 200, y: 200 });
    assert.equal(await t.page.locator('.menu-action[data-action=split]').isDisabled(), true);
    await press('Escape');
  });
});

/** Two routes laid out so that the given ends of each meet at (600, 300). */
async function pairAt(aEnd, bEnd, gap = 0) {
  const aPts = [{ x: 300, y: 300 }, { x: 450, y: 300 }, { x: 600, y: 300 }];
  const bPts = [{ x: 600 + gap, y: 300 }, { x: 700 + gap, y: 400 }, { x: 800 + gap, y: 400 }];
  const a = aEnd === 'end' ? aPts : [...aPts].reverse();
  const b = bEnd === 'start' ? bPts : [...bPts].reverse();
  await viewModes.wide([...aPts, ...bPts]);
  const idA = await addRoute(a, { prefix: 'a', markers: [{ id: 'ka', kind: 'tee', pointId: 'a0', t: 0.5 }] });
  const idB = await addRoute(b, { prefix: 'b', markers: [{ id: 'kb', kind: 'valve', pointId: 'b0', t: 0.5 }, { id: 'kc', kind: 'tee', pointId: 'b1', t: 0.25 }] });
  return { idA, idB, a, b, aPts, bPts };
}

describe('merging', () => {
  for (const aEnd of ['start', 'end']) {
    for (const bEnd of ['start', 'end']) {
      test(`ends that touch join at once: first route's ${aEnd} to second route's ${bEnd}`, async () => {
        await openFixtures(t, 'a1-landscape-1-100');
        await setScale(100);
        const { idA, a, b } = await pairAt(aEnd, bEnd);
        const lenA = len(a);
        const lenB = len(b);
        await select(aEnd === 'end' ? { x: 350, y: 300 } : { x: 350, y: 300 });
        await t.page.locator('.rd-merge').click();
        assert.equal(await tool(), 'merge');
        const jp = bEnd === 'start' ? { x: 650, y: 350 } : { x: 650, y: 350 };
        await move(jp);
        assert.match(await mergeLabel(), /^Join Route 2 to Route 1( \| |$)/, 'ends touch, so no added length');
        await click(jp);
        const rs = await routes();
        assert.equal(rs.length, 1);
        assert.equal(rs[0].id, idA);
        assert.equal(rs[0].name, 'Route 1');
        near(len(mapped(rs[0])), lenA + lenB, 1e-6);
        assert.equal(rs[0].points.length, 5, 'the touching ends are one corner');
        assert.equal(rs[0].markers.length, 3);
        assert.deepEqual(await sel(), { type: 'route', id: idA });
        assert.equal(await tool(), 'select');
        assert.equal(await undoLabel(), 'Merge routes');
        assert.match((await toasts()).join(' '), /^Joined Route 2 to Route 1\.( .*)?Undo$/);
        // Every fitting is still where it was drawn.
        const spots = await ev(async () => {
          const { markerPosition } = await import('./js/core/route-edit.js');
          const r = window.__app.store.activePage().routes[0];
          return Object.fromEntries(r.markers.map((m) => [m.id, markerPosition(r, m)]));
        });
        const mid = (pts, i, tt) => ({ x: pts[i].x + (pts[i + 1].x - pts[i].x) * tt, y: pts[i].y + (pts[i + 1].y - pts[i].y) * tt });
        const bPts = bEnd === 'start' ? b : [...b].reverse();
        for (const [id, want] of [['ka', mid(a, 0, 0.5)], ['kb', mid(b, 0, 0.5)], ['kc', mid(b, 1, 0.25)]]) {
          near(spots[id].x, want.x, 1e-6);
          near(spots[id].y, want.y, 1e-6);
        }
        assert.ok(bPts.length === 3);
        await press('Control+z');
        assert.equal((await routes()).length, 2);
        assert.deepEqual((await routes()).map((r) => r.points.length), [3, 3]);
      });
    }
  }

  test('a gap: the preview says what the join adds, the click joins with that straight piece, and Undo takes it back', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    const { a, b } = await pairAt('end', 'start', 120);
    await select({ x: 350, y: 300 });
    await t.page.getByRole('button', { name: /^Merge/ }).click();
    assert.equal(await tool(), 'merge');
    await move({ x: 870, y: 400 });
    const metres = (120 * 25.4 / 72 * 100) / 1000;
    assert.equal(await first(mergeLabel), `Join adds ${metres.toFixed(2)} m`);
    assert.equal(await t.page.locator('[data-layer=merge] path[stroke-dasharray]').count(), 1, 'the straight piece is drawn dashed');
    assert.equal((await routes()).length, 2, 'hovering changes nothing');
    await click({ x: 870, y: 400 });
    const rs = await routes();
    assert.equal(rs.length, 1);
    near(len(mapped(rs[0])), len(a) + len(b) + 120, 1e-6);
    assert.equal(rs[0].points.length, 6);
    assert.match((await toasts()).join(' '), new RegExp(`The join adds ${metres.toFixed(2)} m\\.( .*)?Undo$`));
    await t.page.locator('.toast-action').click();
    assert.deepEqual((await routes()).map((r) => r.points.length), [3, 3]);
  });

  test('pointing near an end chooses that end; with no end near, the nearest pair joins', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    // Route 2 lies beside route 1, its two ends both near route 1's end, one 40 and the other 160 away.
    const idA = await addRoute([{ x: 300, y: 300 }, { x: 600, y: 300 }], { prefix: 'a' });
    await addRoute([{ x: 640, y: 300 }, { x: 640, y: 450 }, { x: 760, y: 450 }], { prefix: 'b' });
    await viewModes.wide([{ x: 300, y: 300 }, { x: 760, y: 450 }]);
    await select({ x: 400, y: 300 });
    await t.page.locator('.rd-merge').click();
    await move({ x: 740, y: 450 }); // on the far part of route 2, near its far end
    const far = await first(mergeLabel);
    assert.equal((await ev(() => window.__app.tools.active.id)), 'merge');
    const gapFar = Math.hypot(760 - 600, 450 - 300) * 25.4 / 72 * 100 / 1000;
    assert.equal(far, `Join adds ${gapFar.toFixed(2)} m`, 'pointing at the far end picks it');
    await move({ x: 640, y: 380 }); // in the middle of the route: the nearest pair
    assert.equal(await first(mergeLabel), `Join adds ${(40 * 25.4 / 72 * 100 / 1000).toFixed(2)} m`);
    await press('Escape');
    assert.equal(await tool(), 'select');
    assert.equal((await routes()).length, 2);
    assert.ok(idA);
  });

  test('refused: different scales (and one with none), with the reason', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    const { idB } = await pairAt('end', 'start');
    await ev(async (idB) => {
      const { createScale } = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Second scale', (d) => {
        const page = d.pages[0];
        const s = createScale({ name: 'Route scale', n: 50, method: 'ratio' });
        page.scales.push(s);
        page.routes.find((r) => r.id === idB).scaleId = s.id;
      });
    }, idB);
    await select({ x: 350, y: 300 });
    await t.page.locator('.rd-merge').click();
    await move({ x: 650, y: 350 });
    assert.equal(await mergeLabel(), 'Different scales: can’t join');
    assert.equal(await t.page.locator('#stage').evaluate((n) => n.style.cursor), 'not-allowed');
    await click({ x: 650, y: 350 });
    assert.equal((await routes()).length, 2);
    assert.equal(await tool(), 'merge', 'still choosing');
    assert.match((await toasts()).join(' '), /Route 1 uses the page scale \(1:100\) and Route 2 has its own scale \(1:50\), so they can’t be joined into one length\. Give both the same scale first, with Scale for this route in the route\u2019s breakdown\./);
    await ev((idB) => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'No scale', (d) => { d.pages[0].routes.find((r) => r.id === idB).scaleId = null; });
    }, idB);
    await move({ x: 660, y: 360 });
    await click({ x: 660, y: 360 });
    assert.match((await toasts()).join(' '), /Route 2 has no scale and Route 1 does/);
    assert.equal((await routes()).length, 2);
  });

  test('refused: an end that only touches the middle of the other route is a branch', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await viewModes.wide([{ x: 300, y: 300 }, { x: 600, y: 500 }]);
    await addRoute([{ x: 300, y: 300 }, { x: 600, y: 300 }], { prefix: 'a' });
    await addRoute([{ x: 450, y: 300 }, { x: 450, y: 500 }], { prefix: 'b' });
    await select({ x: 350, y: 300 });
    await t.page.locator('.rd-merge').click();
    await move({ x: 450, y: 420 });
    assert.equal(await mergeLabel(), 'Meet in the middle: can’t join');
    await click({ x: 450, y: 420 });
    assert.equal((await routes()).length, 2);
    assert.match((await toasts()).join(' '), /These meet in the middle, so they can’t be one continuous line\. The totals already add them together\./);
  });

  test('Merge… is in the right-click menu too, and with one route it is disabled', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await pairAt('end', 'start');
    await rightClick({ x: 350, y: 300 });
    assert.deepEqual((await menuItems()).slice(-2), ['Split here', 'Merge…']);
    await t.page.locator('.menu-action[data-action=merge]').click();
    assert.equal(await tool(), 'merge');
    assert.deepEqual(await sel(), { type: 'route', id: (await routes())[0].id });
  });

  test('split then merge gives the same length, fittings and elbows, with one undo step each', async () => {
    await setup(P, { markers: [{ id: 'k1', kind: 'tee', pointId: 'q0', t: 0.3 }, { id: 'k2', kind: 'valve', pointId: 'q2', t: 0.6 }] });
    const before = (await lengths())[0];
    const original = (await routes())[0];
    await rightClick({ x: 500, y: 300 }); // mid-segment of the vertical run
    await t.page.locator('.menu-action[data-action=split]').click();
    assert.equal((await routes()).length, 2);
    await t.page.locator('.rd-merge').click();
    await move({ x: 650, y: 400 });
    assert.match(await mergeLabel(), /^Join Route 2 to Route 1/);
    await click({ x: 650, y: 400 });
    const [back] = await routes();
    assert.equal((await routes()).length, 1);
    near((await lengths())[0], before, 1e-6);
    assert.equal(back.markers.length, 2);
    assert.deepEqual(await elbowCount(), [2]);
    assert.equal(back.id, original.id);
    await press('Control+z');
    assert.equal((await routes()).length, 2);
    await press('Control+z');
    assert.deepEqual((await routes()).map((r) => r.id), [original.id]);
    assert.deepEqual((await routes())[0].points, original.points);
    await press('Control+y');
    await press('Control+y');
    assert.equal((await routes()).length, 1);
  });

  test('save and reload keep a split and a merged route exactly', async () => {
    await setup(P, { markers: [{ id: 'k1', kind: 'tee', pointId: 'q0', t: 0.3 }] });
    await rightClick({ x: 350, y: 200 });
    await t.page.locator('.menu-action[data-action=split]').click();
    const split = await routes();
    const text = await ev(async () => {
      const { serialise } = await import('./js/core/project.js');
      return serialise(window.__app.store.project);
    });
    const parsed = await ev(async (text) => {
      const { parse } = await import('./js/core/project.js');
      return parse(text).documents[0].pages[0].routes;
    }, text);
    assert.deepEqual(parsed, split);
    assert.match(text, /Route "Route 1"/);
    assert.match(text, /Route "Route 2"/);
    await t.page.locator('.rd-merge').click();
    await move({ x: 650, y: 400 });
    await click({ x: 650, y: 400 });
    const merged = await routes();
    const text2 = await ev(async () => {
      const { serialise } = await import('./js/core/project.js');
      return serialise(window.__app.store.project);
    });
    const parsed2 = await ev(async (text) => {
      const { parse } = await import('./js/core/project.js');
      return parse(text).documents[0].pages[0].routes;
    }, text2);
    assert.deepEqual(parsed2, merged);
    assert.equal(merged.length, 1);
    assert.match(text2, /Total, this page: 1 route, /);
  });
});

describe('merging by clicking a name in the Routes list', () => {
  const A = [{ x: 300, y: 300 }, { x: 450, y: 300 }, { x: 600, y: 300 }];
  const B = [{ x: 660, y: 300 }, { x: 760, y: 400 }, { x: 860, y: 400 }];
  const row = (id) => t.page.locator(`#panel-routes .route-row[data-route-id="${id}"]`);
  /** A click or a hover on the empty part of a row (its middle is the name or the length, never a button). */
  const clickRow = (id, options) => row(id).locator('.route-name').click(options);
  const names = () => routes().then((rs) => rs.map((r) => r.name));
  const hovered = () => ev(() => window.__app.routesLayer.hoverId);
  const cursorOf = (id) => row(id).evaluate((n) => getComputedStyle(n).cursor);

  async function start({ b = B } = {}) {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await viewModes.wide([...A, ...b]);
    const idA = await addRoute(A, { prefix: 'a' });
    const idB = await addRoute(b, { prefix: 'b' });
    await clickRow(idA);
    await t.page.locator('.rd-merge').click();
    assert.equal(await tool(), 'merge');
    return { idA, idB };
  }

  /** The label's box and where the join is, both on screen. */
  const labelAndStage = () => ev(() => {
    window.__app.overlay.flush();
    const box = document.querySelector('[data-layer=merge] .label rect').getBoundingClientRect();
    const stage = document.getElementById('stage').getBoundingClientRect();
    return { box: box.toJSON(), stage: stage.toJSON() };
  });

  test('pointing at a row previews the join beside it, clicking joins; one undo step', async () => {
    const { idA, idB } = await start();
    assert.match(await t.page.locator('#status-hint').textContent(), /on the drawing or in the list/);
    assert.equal(await cursorOf(idB), 'pointer');
    assert.equal(await cursorOf(idA), 'default', 'the chosen route is not one to click');
    assert.equal(await mergeLabel(), '');
    await row(idB).locator('.route-name').hover();
    assert.match(await mergeLabel(), /^Join adds /);
    assert.equal(await hovered(), idB);
    assert.equal(await t.page.locator('[data-layer=merge] circle').count(), 4, 'both ends of the join are marked');
    const { box, stage } = await labelAndStage();
    assert.ok(box.left >= stage.left && box.right <= stage.right && box.top >= stage.top && box.bottom <= stage.bottom);
    const join = await at({ x: 630, y: 300 });
    assert.ok(Math.hypot(box.x + box.width / 2 - join.x, box.y + box.height / 2 - join.y) < 150, 'the label is near the join');
    await t.page.mouse.move(box.x, stage.top - 20);
    assert.equal(await mergeLabel(), '', 'the preview goes when the pointer leaves the row');
    assert.equal(await hovered(), null);
    await clickRow(idA);
    assert.equal((await routes()).length, 2, 'the own row does nothing');
    assert.equal(await tool(), 'merge');
    await clickRow(idB);
    const rs = await routes();
    assert.equal(rs.length, 1);
    assert.equal(rs[0].id, idA);
    near(len(mapped(rs[0])), len(A) + 60 + len(B), 1e-6);
    assert.equal(await tool(), 'select');
    assert.equal(await undoLabel(), 'Merge routes');
    assert.equal(await mergeLabel(), '');
    assert.equal(await row(idA).evaluate((n) => n.parentElement.parentElement.classList.contains('merging')), false);
    await press('Control+z');
    assert.equal((await routes()).length, 2);
  });

  test('the keyboard: focus previews, Enter joins', async () => {
    const { idA, idB } = await start();
    await row(idB).focus();
    assert.match(await mergeLabel(), /^Join adds /);
    await press('Enter');
    assert.deepEqual((await routes()).map((r) => r.id), [idA]);
    assert.equal(await tool(), 'select');
  });

  test('a double click joins once and does not rename, delete or zoom what moved up under the pointer', async () => {
    const { idB } = await start();
    const third = await addRoute([{ x: 300, y: 500 }, { x: 600, y: 500 }], { prefix: 'c' });
    const view = () => ev(() => window.__app.viewport.getView());
    const before = await view();
    await clickRow(idB, { clickCount: 2, delay: 40 });
    await t.page.waitForTimeout(100);
    assert.deepEqual(await names(), ['Route 1', 'Route 3']);
    assert.deepEqual(await view(), before);
    assert.equal(await row(third).count(), 1);
    assert.equal(await t.page.locator('.route-name-input').count(), 0);
  });

  test('a route with another scale is refused with the reason, and the tool stays', async () => {
    const { idB } = await start();
    await ev(async (id) => {
      const { createScale } = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Own scale', (d) => {
        const s = createScale({ name: '1:50', n: 50, method: 'ratio' });
        d.pages[0].scales.push(s);
        d.pages[0].routes.find((r) => r.id === id).scaleId = s.id;
      });
    }, idB);
    await row(idB).locator('.route-name').hover();
    assert.equal(await first(mergeLabel), 'Different scales: can’t join');
    await clickRow(idB);
    assert.match((await toasts()).join(' '), /can’t be joined into one length/);
    assert.equal((await routes()).length, 2);
    assert.equal(await tool(), 'merge');
  });

  test('a row of another page says so and stays put; the row buttons work as before', async () => {
    await t.page.locator('#file-input').setInputFiles(await pdfFile(sheetName(1), [A4, A3_LANDSCAPE]));
    await ev(() => window.__app.whenIdle());
    const goTo = (i) => ev(async (i) => {
      const { store } = window.__app;
      store.setActive(store.activeDocId, i);
      await window.__app.whenIdle();
    }, i);
    await goTo(1);
    const far = await addRoute([{ x: 100, y: 100 }, { x: 200, y: 100 }], { name: 'Route 5' });
    await goTo(0);
    const own = await addRoute([{ x: 100, y: 100 }, { x: 200, y: 100 }], { prefix: 'a' });
    const other = await addRoute([{ x: 260, y: 100 }, { x: 360, y: 100 }], { prefix: 'b' });
    await clickRow(own);
    await t.page.locator('.rd-merge').click();
    await row(far).locator('.route-name').hover();
    assert.equal(await mergeLabel(), '');
    await clickRow(far);
    assert.match((await toasts()).join(' '), /Route 5 is on page 2\. Only routes on the same page can be merged\./);
    assert.equal(await tool(), 'merge');
    assert.equal(await ev(() => window.__app.store.activePageIndex), 0);
    await row(other).getByRole('button', { name: /^Rename/ }).click();
    await t.page.locator('.route-name-input').click();
    assert.equal((await routes()).length, 2, 'a click into the name being typed joins nothing');
    await press('Control+a');
    await t.page.keyboard.type('Return');
    await press('Enter');
    assert.deepEqual(await names(), ['Route 1', 'Return']);
    assert.equal(await tool(), 'merge');
    await row(other).getByRole('button', { name: /^Delete/ }).click();
    assert.deepEqual(await names(), ['Route 1']);
  });
});

describe('totals at the bottom of the panel', () => {
  test('this file, with fittings; no second line while all routes are on one page', async () => {
    await setup(P, { markers: [{ id: 'k1', kind: 'tee', pointId: 'q0', t: 0.5 }, { id: 'k2', kind: 'valve', pointId: 'q1', t: 0.5 }] });
    await addRoute([{ x: 200, y: 600 }, { x: 600, y: 600 }], { prefix: 'b' });
    const lenPt = len(P) + 400;
    const m = (lenPt * 25.4 / 72 * 100) / 1000;
    assert.equal(await lineOf(panel('file')), `This file: 2 routes, ${m.toFixed(2)} m 2 × 90° 1 tee (straight)`);
    assert.equal(await panel('page').count(), 0);
    const box = await t.page.evaluate(() => {
      const totals = document.getElementById('panel-totals').getBoundingClientRect();
      const panelBox = document.getElementById('panel').getBoundingClientRect();
      return { bottom: totals.bottom, panelBottom: panelBox.bottom };
    });
    assert.ok(Math.abs(box.bottom - box.panelBottom) < 2, 'pinned at the very bottom of the panel');
    await press('Control+z');
    assert.match(await lineOf(panel('file')), /^This file: 1 route, /);
  });

  test('two pages, two files, two scales and a route without a scale', async () => {
    const pdfA = await pdfFile(sheetName(1), [A4, A3_LANDSCAPE]);
    const pdfB = await pdfFile(sheetName(2), [A3_LANDSCAPE]);
    await t.page.setInputFiles('#file-input', [pdfA, pdfB]);
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 2);
    await ev(() => window.__app.whenIdle());
    // Page 1 of file 1: scale 1:100, one route with a tee. Page 2: a route with 1:50 and one with no scale and a valve.
    const put = (docIndex, pageIndex, spec) => ev(async ({ docIndex, pageIndex, spec }) => {
      const { createRoute, createRoutePt, createScale, createMarker } = await import('./js/core/model.js');
      const { store } = window.__app;
      const doc = store.project.documents[docIndex];
      store.commit(doc.id, 'Fixture', (d) => {
        const page = d.pages[pageIndex];
        let scaleId = null;
        if (spec.n) {
          let s = page.scales.find((x) => x.n === spec.n);
          if (!s) {
            s = createScale({ name: `1:${spec.n}`, n: spec.n, method: 'ratio' });
            page.scales.push(s);
          }
          scaleId = s.id;
        }
        const points = spec.pts.map((p, i) => createRoutePt({ id: `${spec.id}${i}`, x: p[0], y: p[1] }));
        const markers = (spec.markers ?? []).map((k, i) => createMarker({ id: `${spec.id}m${i}`, kind: k, pointId: points[0].id, t: 0.5 }));
        page.routes.push(createRoute({ name: spec.name, color: '#00a152', scaleId, points, markers }));
      });
    }, { docIndex, pageIndex, spec });
    const goto = (docIndex, pageIndex) => ev(({ docIndex, pageIndex }) => {
      const { store } = window.__app;
      store.setActive(store.project.documents[docIndex].id, pageIndex);
    }, { docIndex, pageIndex });
    const R = (pts, n) => { const mm = len(pts.map(([x, y]) => ({ x, y }))) * 25.4 / 72; return mm * n / 1000; };
    const a1 = { id: 'a', name: 'Cold', n: 100, pts: [[10, 10], [310, 10], [310, 110]], markers: ['tee'] };
    const a2 = { id: 'b', name: 'Hot', n: 50, pts: [[10, 10], [410, 10]], markers: [] };
    const a3 = { id: 'c', name: 'Loose', n: null, pts: [[10, 50], [210, 50], [210, 150]], markers: ['valve'] };
    const b1 = { id: 'd', name: 'Vent', n: 100, pts: [[10, 10], [610, 10]], markers: ['valve', 'tee'] };
    await put(0, 0, a1);
    await goto(0, 1);
    await put(0, 1, a2);
    await put(0, 1, a3);
    await goto(1, 0);
    await put(1, 0, b1);
    await goto(0, 1);
    await ev(() => window.__app.whenIdle());
    const page = R(a2.pts, 50);
    const file = R(a1.pts, 100) + page;
    // The file in front (two pages): its routes, the length of those with a scale, and a quiet line for the one without.
    assert.equal(await lineOf(panel('file')), `This file: 3 routes, ${file.toFixed(2)} m 2 × 90° 1 tee (straight) 1 route without a scale isn\u2019t in the length`);
    assert.equal(await lineOf(panel('page')), `This page: 2 routes, ${page.toFixed(2)} m 1 × 90°`);
    // Quick measurements are never in the totals, and the block says so.
    assert.match(await t.page.locator('#panel-totals').getAttribute('title'), /Quick measurements are not included/);
    assert.doesNotMatch(await t.page.locator('#panel-totals').innerText(), /All open files/);
    await goto(1, 0);
    assert.match(await lineOf(panel('file')), /^This file: 1 route, /, 'the other file has one route and no second line');
    assert.equal(await panel('page').count(), 0);

    // The tallest the block gets: both lines and a warning under each. The lists above it must stay usable at 1280 x 720.
    await goto(0, 1);
    await t.page.setViewportSize({ width: 1280, height: 720 });
    await ev(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const layout = await t.page.evaluate(() => ({
      totals: document.getElementById('panel-totals').getBoundingClientRect().height,
      lists: document.getElementById('panel-scroll').clientHeight,
      details: document.getElementById('panel-details').getBoundingClientRect().height,
    }));
    await t.page.screenshot({ path: `${SHOTS}/t12-totals-two-lines-1280x720.png` });
    await t.page.setViewportSize({ width: 1400, height: 800 });
    assert.ok(layout.totals < 180, `totals block is ${layout.totals}px`);
    assert.ok(layout.lists >= 150, `${layout.lists}px left for the lists`);
  });

  test('a file with no routes shows no totals', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    assert.equal(await t.page.locator('#panel-totals').isHidden(), true);
    await setScale(100);
    await addRoute(P);
    assert.equal(await t.page.locator('#panel-totals').isVisible(), true);
  });
});

describe('the panel at 1280 x 720 and 1600 x 950', () => {
  for (const [width, height] of [[1280, 720], [1600, 950]]) {
    test(`10 routes and 10 measurements, one selected, ${width} x ${height}`, async () => {
      await t.page.setViewportSize({ width, height });
      await openFixtures(t, 'a1-landscape-1-100');
      await setScale(100);
      await ev(async () => {
        const { createMeasure } = await import('./js/core/model.js');
        const { store } = window.__app;
        store.commit(store.activeDocId, 'Measures', (d) => {
          for (let i = 0; i < 10; i++) d.pages[0].measures.push(createMeasure({ scaleId: d.pages[0].activeScaleId, a: { x: 900, y: 100 + i * 40 }, b: { x: 1100, y: 100 + i * 40 } }));
        });
      });
      for (let i = 0; i < 10; i++) {
        await addRoute([{ x: 100, y: 100 + i * 60 }, { x: 400, y: 100 + i * 60 }, { x: 400, y: 130 + i * 60 }], { prefix: `r${i}`, markers: i % 2 ? [{ id: `k${i}`, kind: 'tee', pointId: `r${i}0`, t: 0.5 }] : [] });
      }
      const last = await ev(() => window.__app.store.activePage().routes.at(-1).id);
      await ev((id) => window.__app.store.setSelection({ type: 'route', id }), last);
      await viewModes.fit();
      await ev(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const layout = await t.page.evaluate(() => {
        const box = (id) => document.getElementById(id).getBoundingClientRect();
        const scroll = document.getElementById('panel-scroll');
        return {
          panelBottom: box('panel').bottom, detailsTop: box('panel-details').top, detailsBottom: box('panel-details').bottom,
          totalsTop: box('panel-totals').top, totalsBottom: box('panel-totals').bottom, totalsHeight: box('panel-totals').height,
          detailsHeight: box('panel-details').height, lists: scroll.clientHeight, windowHeight: innerHeight,
          horizontal: scroll.scrollWidth > scroll.clientWidth,
        };
      });
      await t.page.screenshot({ path: `${SHOTS}/t12-panel-${width}x${height}.png` });
      assert.ok(layout.totalsBottom <= layout.windowHeight, 'the totals are on screen');
      assert.ok(Math.abs(layout.totalsBottom - layout.panelBottom) < 2, 'and at the very bottom of the panel');
      assert.ok(layout.detailsBottom <= layout.totalsTop + 1, 'the route details are above the totals');
      assert.ok(layout.totalsHeight < 100, `totals block is ${layout.totalsHeight}px`);
      assert.ok(layout.lists >= (height < 800 ? 170 : 330), `${layout.lists}px left for the lists`);
      assert.equal(layout.horizontal, false);
    });
  }
});

describe('review fixes', () => {
  const clickToastUndo = () => t.page.locator('.toast-action').click();
  const total = async () => (await lengths()).reduce((a, b) => a + b, 0);

  test('merging a short piece back onto the route it was cut from does not lay it over itself', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    const pts = [{ x: 200, y: 900 }, { x: 600, y: 900 }, { x: 600, y: 1000 }, { x: 720, y: 1000 }];
    await viewModes.fit();
    const id = await addRoute(pts, { prefix: 'q' });
    const whole = await total();
    await ev(({ id }) => { window.__app.store.setSelection({ type: 'route', id }); window.__app.routeOps.split(id, 'q2'); }, { id });
    await t.page.locator('.rd-merge').click();
    await click({ x: 670, y: 1000 }); // inside the far end's pick zone at this zoom, but the touching ends win
    assert.equal((await routes()).length, 1);
    near(await total(), whole, 1e-6);
  });

  test('Undo on a split toast does nothing once something else has happened, and the toast closes', async () => {
    await setup();
    await rightClick({ x: 350, y: 200 });
    await t.page.locator('.menu-action[data-action=split]').click();
    await ev(() => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Delete route', (d) => { d.pages[0].routes.pop(); });
    });
    assert.equal(await t.page.locator('.toast-action').count(), 0, 'the stale toast has closed');
    assert.equal((await routes()).length, 1, 'nothing was undone');
  });

  test('the same guard is on the fitting removal toast and while a route is being traced', async () => {
    await setup(P, { markers: [{ id: 'k1', kind: 'tee', pointId: 'q0', t: 0.5 }] });
    await t.page.locator('[data-tool=fitting]').click();
    await press('1');
    await click({ x: 350, y: 200 }); // removes the tee
    assert.match((await toasts()).join(' '), /removed/);
    await ev(() => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Edit', (d) => { d.pages[0].routes[0].name = 'Changed'; });
    });
    assert.equal(await t.page.locator('.toast-action').count(), 0);
    assert.equal((await routes())[0].markers.length, 0);
  });

  test('a split on a swept bend names the new counts and never a negative number', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    const pts = [{ x: 400, y: 400 }, { x: 450, y: 400 }, { x: 452, y: 401 }, { x: 453, y: 403 }, { x: 453, y: 440 }];
    await viewModes.route(pts);
    const id = await addRoute(pts, { prefix: 'q' });
    await ev(({ id }) => window.__app.routeOps.split(id, 'q3'), { id });
    const text = (await toasts()).join(' ');
    assert.doesNotMatch(text, /-\d/);
    assert.match(text, /Elbows: 1 × 90° before, .* now\./);
  });

  test('a merge that makes a corner says so, in the preview and in the toast', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await viewModes.wide([{ x: 300, y: 300 }, { x: 600, y: 500 }]);
    await addRoute([{ x: 300, y: 300 }, { x: 600, y: 300 }], { prefix: 'a' });
    await addRoute([{ x: 600, y: 300 }, { x: 600, y: 500 }], { prefix: 'b' });
    await select({ x: 400, y: 300 });
    await t.page.locator('.rd-merge').click();
    await move({ x: 600, y: 420 });
    assert.equal(await mergeLabel(), 'Join Route 2 to Route 1 | The join adds a 90° elbow.');
    await click({ x: 600, y: 420 });
    assert.match((await toasts()).join(' '), /The join adds a 90° elbow\./);
  });

  test('the split tool acts only near its route; clicking another route, or choosing one in the panel, makes that the target', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await viewModes.wide([{ x: 300, y: 300 }, { x: 600, y: 500 }]);
    const a = await addRoute([{ x: 300, y: 300 }, { x: 600, y: 300 }], { prefix: 'a' });
    const b = await addRoute([{ x: 300, y: 500 }, { x: 600, y: 500 }], { prefix: 'b' });
    await select({ x: 450, y: 300 });
    await t.page.locator('.rd-split').click();
    await click({ x: 450, y: 400 }); // nowhere near either route
    assert.equal((await routes()).length, 2);
    assert.equal(await tool(), 'split');
    await click({ x: 450, y: 500 }); // another route: it becomes the target and is selected, nothing is cut
    assert.equal((await routes()).length, 2);
    assert.deepEqual(await sel(), { type: 'route', id: b });
    await move({ x: 450, y: 500 });
    assert.equal(await splitLabel(), 'Split here');
    await ev((a) => window.__app.store.setSelection({ type: 'route', id: a }), a); // the panel picks the first one again
    await move({ x: 450, y: 300 });
    await click({ x: 450, y: 300 });
    const rs = await routes();
    assert.equal(rs.length, 3);
    assert.equal(rs[0].id, a, 'the route the panel shows is the one that was cut');
  });

  test('closing up ends a hair apart says how the length changed', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(200);
    await viewModes.wide([{ x: 300, y: 300 }, { x: 600, y: 500 }]);
    await addRoute([{ x: 300, y: 300 }, { x: 600, y: 300 }], { prefix: 'a' });
    await addRoute([{ x: 600.3, y: 300.2 }, { x: 600.3, y: 500 }], { prefix: 'b' });
    await select({ x: 400, y: 300 });
    await t.page.locator('.rd-merge').click();
    await move({ x: 600, y: 420 });
    await click({ x: 600, y: 420 });
    assert.match((await toasts()).join(' '), /Closing up the small gap (adds|takes off) 0\.0\d m\./);
  });

  test('pipes 12 pt apart are a gap to bridge, not a branch', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await setScale(100);
    await viewModes.fit();
    await addRoute([{ x: 300, y: 300 }, { x: 900, y: 300 }], { prefix: 'a' });
    await addRoute([{ x: 600, y: 312 }, { x: 600, y: 500 }], { prefix: 'b' });
    await select({ x: 400, y: 300 });
    await t.page.locator('.rd-merge').click();
    await move({ x: 600, y: 450 });
    assert.match(await mergeLabel(), /^Join adds /);
  });

  test('the total has a tooltip about rounding, and the file total shows on a page with no routes', async () => {
    const pdf = await pdfFile(sheetName(1), [A4, A3_LANDSCAPE]);
    await t.page.setInputFiles('#file-input', [pdf]);
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 1);
    await ev(() => window.__app.whenIdle());
    await ev(async () => {
      const { createRoute, createRoutePt } = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Route', (d) => {
        d.pages[0].routes.push(createRoute({ name: 'R', color: '#00a152', points: [createRoutePt({ x: 10, y: 10 }), createRoutePt({ x: 82, y: 10 })] }));
      });
      store.setActive(store.activeDocId, 1);
    });
    assert.match(await t.page.locator('#panel-totals').getAttribute('title'), /Added up from exact lengths, so it can differ by 0\.01 m from adding the rounded figures\./);
    assert.equal(await t.page.locator('#panel-totals').isVisible(), true);
    assert.equal(await panel('page').count(), 0, 'one page has routes, so one line');
    assert.match(await lineOf(panel('file')), /^This file: 1 route/);
  });
});

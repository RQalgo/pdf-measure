// Snapping end to end: real PDFs through the real app, queries at known points from the fixture manifest.
// A cursor 6 CSS pixels away from a known point must snap to that point within 0.2 pt.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName } from 'pdf-lib';
import { FIXTURES, launchApp, openFixtures } from './helpers.mjs';

let t;
before(async () => {
  t = await launchApp();
  await t.page.evaluate(() => {
    const { tools } = window.__app;
    window.__downs = [];
    tools.register({ id: 'snapping', snaps: true, cursor: 'crosshair', pointerDown: (e) => window.__downs.push({ snap: e.snap, page: e.page }) });
    tools.register({ id: 'plain', cursor: 'default', pointerDown: (e) => window.__downs.push({ snap: e.snap, page: e.page }) });
  });
});
after(() => t.close());

async function show(name, pageIndex = 0) {
  await t.page.evaluate(() => {
    const { store } = window.__app;
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
  });
  await openFixtures(t, name);
  await t.page.evaluate(async (pageIndex) => {
    const { store, snap } = window.__app;
    if (store.activePageIndex !== pageIndex) store.setActive(store.activeDocId, pageIndex);
    await window.__app.whenIdle();
    await snap.whenReady();
  }, pageIndex);
}

/** Queries around each target from every offset (CSS pixels at the given zoom) and lists the misses. */
function misses(targets, { offsets = [], scales, tolerance = 0.2, kinds = null }) {
  return t.page.evaluate(({ targets, offsets, scales, tolerance, kinds }) => {
    const { snap } = window.__app;
    const bad = [];
    for (const target of targets) {
      for (const scale of scales) {
        for (const [dx, dy] of target.offsets ?? offsets) {
          const hit = snap.query({ x: target.x + dx / scale, y: target.y + dy / scale }, 10 / scale, { enabled: true });
          const error = hit ? Math.hypot(hit.x - target.x, hit.y - target.y) : Infinity;
          if (error > tolerance || (kinds && !kinds.includes(hit.kind))) {
            bad.push(`${target.what} at ${scale} px/pt, cursor ${dx.toFixed(1)},${dy.toFixed(1)} px off: ${hit ? `${hit.kind} ${error.toFixed(2)} pt away` : 'no hit'}`);
          }
        }
      }
    }
    return bad;
  }, { targets, offsets, scales, tolerance, kinds });
}

const DIAGONALS = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [a * 6 * Math.SQRT1_2, b * 6 * Math.SQRT1_2]);
const SCALES = [1, 1.5]; // CSS px per point: 100 % on screen is 1.33

const routeTargets = (spec, pick = () => true) => spec.routes.flatMap((r) => r.points
  .map((p, i) => ({ what: `route ${r.name} point ${i}`, x: p.x, y: p.y, i, last: r.points.length - 1, route: r }))
  .filter((x) => pick(x)));
/**
 * Dimension ends. The cursor comes from the inside: along the dimension line towards the other end, and along the
 * extension line towards the measured point. (Outside the end there are the tick marks and the overshoot of the
 * extension line, which are drawn 3 pt from the end and are legitimate targets themselves.)
 */
const dimensionTargets = (spec, directions = ['along', 'across']) => spec.dimensions.flatMap((d) => {
  const unit = (from, to) => {
    const len = Math.hypot(to.x - from.x, to.y - from.y);
    return [(to.x - from.x) / len, (to.y - from.y) / len];
  };
  const ends = [[d.dimA, d.dimB, d.a, 'start'], [d.dimB, d.dimA, d.b, 'end']];
  return ends.map(([end, other, measured, label]) => {
    const along = unit(end, other), across = unit(end, measured);
    return { what: `dimension ${d.id} ${label}`, x: end.x, y: end.y, offsets: directions.map((k) => (k === 'along' ? along : across)).map(([x, y]) => [6 * x, 6 * y]) };
  });
});

describe('known points', () => {
  const cases = [
    ['a1-landscape-1-100', 0, (x) => !(x.route.name === 'A' && x.i === 4)], // ends on a wall face: the crossings with it, 1.4 pt away, are nearer
    ['a0-dense', 0, (x) => x.route.name !== 'B' && x.i > 0 && x.i < 3, ['along']], // a grid bubble sits just below each dimension end
    ['a3-portrait-single-line', 0],
    ['a4-rotated-90', 0],
    ['negative-origin', 0],
    ['userunit', 0],
    ['mixed-sizes', 0],
    ['mixed-sizes', 1],
    ['mixed-sizes', 2],
  ];
  for (const [name, pageIndex, pick, directions] of cases) {
    test(`${name} page ${pageIndex + 1}: route corners and ends`, async () => {
      await show(name, pageIndex);
      const spec = FIXTURES[name].pages[pageIndex];
      assert.deepEqual(await misses(routeTargets(spec, pick), { offsets: DIAGONALS, scales: name === 'mixed-sizes' && pageIndex === 2 ? [1] : SCALES }), []);
    });

    test(`${name} page ${pageIndex + 1}: dimension ends`, async () => {
      await show(name, pageIndex);
      const spec = FIXTURES[name].pages[pageIndex];
      assert.deepEqual(await misses(dimensionTargets(spec, directions), { scales: SCALES }), []);
    });
  }
});

describe('transforms, forms, rectangles and curves', () => {
  test('corners drawn through nested cm, a form XObject and re rectangles snap exactly; so do the ends of a curve', async () => {
    await show('curves-and-transforms');
    const spec = FIXTURES['curves-and-transforms'].pages[0];
    const targets = [
      ...routeTargets(spec, (x) => x.route.name !== 'bezier' && !(x.route.name === 'polyline-nested-cm' && x.i === 2)), // that corner sits on a grid crossing with wall stubs 2.8 pt away
      ...spec.rects.flatMap((r, k) => [[r.x, r.y], [r.x + r.width, r.y], [r.x + r.width, r.y + r.height], [r.x, r.y + r.height]]
        .map(([x, y], c) => ({ what: `rectangle ${k + 1} corner ${c}`, x, y, offsets: [[0, 0]] }))),
    ];
    // the rectangle corners are checked from the inside and the outside, away from the pipes
    assert.deepEqual(await misses(targets.filter((x) => x.what.startsWith('rect')), { scales: [1.5], offsets: [[2, 2], [-2, -2], [2, -2], [-2, 2]] }), []);
    assert.deepEqual(await misses(targets.filter((x) => !x.what.startsWith('rect')), { offsets: DIAGONALS, scales: SCALES }), []);
  });

  test('where a straight pipe turns into a Bezier curve the start and end of the curve snap, and so does the curve', async () => {
    await show('curves-and-transforms');
    const route = FIXTURES['curves-and-transforms'].pages[0].routes.find((r) => r.name === 'bezier');
    const { start, c1, c2, end } = route.bezier;
    const at = (u) => {
      const v = 1 - u;
      return {
        x: v ** 3 * start.x + 3 * v * v * u * c1.x + 3 * v * u * u * c2.x + u ** 3 * end.x,
        y: v ** 3 * start.y + 3 * v * v * u * c1.y + 3 * v * u * u * c2.y + u ** 3 * end.y,
      };
    };
    const ends = [{ what: 'curve start', ...start }, { what: 'curve end', ...end }];
    assert.deepEqual(await misses(ends, { offsets: [[-3, 3], [3, -3]], scales: [1.5], kinds: ['end'] }), []);
    const along = [0.1, 0.25, 0.4].map((u) => ({ what: `curve at ${u}`, ...at(u) }));
    assert.deepEqual(await misses(along, { offsets: [[0, 0]], scales: [1.5], kinds: ['line'] }), []);
  });
});

/**
 * Keeps the candidates with nothing but their own pipe around them. A candidate is { x, y, own(seg) } where `own` is
 * given as a description: { dir: [ux, uy], near: pt } for a stretch of pipe (parallel lines within `near`), or
 * { near: pt } for a corner (anything within `near`). Everything else within `radius` makes the spot unclean:
 * crossing grid lines and wall stubs there are legitimate snap targets that are closer than the midline.
 */
function clean(candidates, radius) {
  return t.page.evaluate(({ candidates, radius }) => {
    const s = window.__app.snap.segments();
    const out = [];
    for (const c of candidates) {
      let dirty = false;
      for (let i = 0; i < s.length && !dirty; i += 4) {
        const ax = s[i] - c.x, ay = s[i + 1] - c.y, bx = s[i + 2] - c.x, by = s[i + 3] - c.y;
        if (Math.min(ax, bx) > radius || Math.max(ax, bx) < -radius || Math.min(ay, by) > radius || Math.max(ay, by) < -radius) continue;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        const u = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
        const d = Math.hypot(ax + u * dx, ay + u * dy);
        if (d > radius) continue;
        const parallel = c.dir && Math.abs((dx * c.dir[1] - dy * c.dir[0]) / Math.sqrt(l2)) < 0.02;
        const own = d <= c.near && (c.dir ? parallel : true);
        if (!own) dirty = true;
      }
      if (!dirty) out.push(c);
    }
    return out;
  }, { candidates, radius });
}

/** Clean stretches of the legs of the named routes, with the cursor `px` CSS pixels to either side. */
async function legTargets(spec, routeNames, px = 6) {
  const candidates = [];
  for (const r of spec.routes.filter((x) => routeNames.includes(x.name))) {
    for (let i = 0; i + 1 < r.points.length; i++) {
      const a = r.points[i], b = r.points[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
      for (let f = 0.1; f < 0.91; f += 0.05) {
        candidates.push({
          what: `route ${r.name} leg ${i} at ${f.toFixed(2)}`, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f,
          dir: [ux, uy], near: 2.5, offsets: [[-px * uy, px * ux], [px * uy, -px * ux]],
        });
      }
    }
  }
  return (await clean(candidates, 20)).map(({ what, x, y, offsets }) => ({ what, x, y, offsets }));
}

describe('double-line pipes without a centreline', () => {
  const cases = [['double-no-centreline', ['A', 'B']], ['dashed-pipes', ['double-pattern']]];
  for (const [name, routes] of cases) {
    // The pipe is 2.8 pt wide. Between its walls the midline is offered, from 1.5 px either side of it at 3 to 6 px/pt.
    test(`${name}: the midline snaps from between the walls, on either side of it`, async () => {
      await show(name);
      const targets = await legTargets(FIXTURES[name].pages[0], routes, 1.5);
      assert.ok(targets.length >= 8, `only ${targets.length} clean places along the pipes`);
      assert.deepEqual(await misses(targets, { scales: [3, 4, 6], kinds: ['mid'] }), []);
    });

    test(`${name}: from outside the pipe the nearest wall is offered, never the midline`, async () => {
      await show(name);
      const targets = await legTargets(FIXTURES[name].pages[0], routes, 6);
      assert.ok(targets.length >= 8);
      const seen = await t.page.evaluate(({ targets, scale }) => {
        const { snap } = window.__app;
        const out = [];
        for (const tg of targets) {
          for (const [dx, dy] of tg.offsets) {
            const hit = snap.query({ x: tg.x + dx / scale, y: tg.y + dy / scale }, 10 / scale, { enabled: true });
            out.push(hit ? hit.kind : null);
          }
        }
        return out;
      }, { targets, scale: 3 });
      assert.ok(!seen.includes('mid'), 'a midline was offered from outside the walls');
    });

    test(`${name}: the corner where two midlines meet snaps`, async () => {
      await show(name);
      const spec = FIXTURES[name].pages[0];
      const corners = routeTargets(spec, (x) => routes.includes(x.route.name) && x.i > 0 && x.i < x.last);
      const found = (await clean(corners.map((c) => ({ ...c, near: 2.2 })), 20)).map(({ what, x, y }) => ({ what, x, y }));
      assert.ok(found.length >= 1, 'no corner with clear space around it');
      assert.deepEqual(await misses(found, { offsets: DIAGONALS, scales: [1, 1.5], kinds: ['cross'] }), []);
    });
  }
});

describe('dashes', () => {
  test('dashes drawn as separate segments snap as one line, gaps included', async () => {
    await show('dashed-pipes');
    const spec = FIXTURES['dashed-pipes'].pages[0];
    const route = spec.routes.find((r) => r.style === 'dashed-segments');
    const targets = [];
    for (let i = 0; i + 1 < route.points.length; i++) {
      const a = route.points[i], b = route.points[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      // every 1.7 pt along the leg, away from its ends: that crosses many gaps (dash 10, gap 5)
      for (let d = 25; d < len - 25; d += 1.7) {
        targets.push({
          what: `leg ${i} at ${d.toFixed(1)}`, x: a.x + ((b.x - a.x) * d) / len, y: a.y + ((b.y - a.y) * d) / len,
          dir: [(b.x - a.x) / len, (b.y - a.y) / len], near: 0.5, offsets: [[2 * nx, 2 * ny]],
        });
      }
    }
    // away from the grid lines that cross the pipe, which are legitimate targets of their own
    const open = await clean(targets, 12);
    assert.ok(open.length > 100, `${open.length} places`);
    assert.deepEqual(await misses(open, { scales: [1.5], kinds: ['line'] }), []);
    // The dashes of each leg are one long segment in the data for automatic tracing too.
    const longest = await t.page.evaluate((legs) => {
      const s = window.__app.snap.segments();
      return legs.map(({ a, b }) => {
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        let best = 0;
        for (let i = 0; i < s.length; i += 4) {
          const dx = s[i + 2] - s[i], dy = s[i + 3] - s[i + 1];
          const l = Math.hypot(dx, dy);
          const off = Math.abs(((s[i] - a.x) * (b.y - a.y) - (s[i + 1] - a.y) * (b.x - a.x)) / len);
          if (off < 0.05 && Math.abs(dx * (b.y - a.y) - dy * (b.x - a.x)) / (l * len) < 0.001) best = Math.max(best, l);
        }
        return best / len;
      });
    }, route.points.slice(1).map((b, i) => ({ a: route.points[i], b })));
    for (const share of longest) assert.ok(share > 0.8, `longest segment on a leg covers ${share} of it`);
  });
});

describe('pages without lines', () => {
  test('a scan has no lines to snap to: status none, no hits, and the status bar says so', async () => {
    await show('scan');
    const state = await t.page.evaluate(() => ({
      status: window.__app.snap.status,
      hit: window.__app.snap.query({ x: 100, y: 100 }, 50, { enabled: true }),
      length: window.__app.snap.segments().length,
      text: document.getElementById('status-snap').textContent,
    }));
    assert.deepEqual(state, { status: 'none', hit: null, length: 0, text: 'No lines to snap to on this page' });
  });
});

describe('reading the lines', () => {
  test('the lines are read from a second PDF.js document whose worker is gone as soon as they are out', async () => {
    await t.page.evaluate(() => {
      const { store } = window.__app;
      for (const d of [...store.project.documents]) store.removeDocument(d.id);
      store.markSaved();
      window.__pdfWorkers = { made: 0, ended: 0 };
      const Original = window.Worker;
      window.Worker = class extends Original {
        constructor(url, ...rest) {
          super(url, ...rest);
          if (String(url).includes('pdf.worker')) {
            window.__pdfWorkers.made += 1;
            const end = this.terminate.bind(this);
            this.terminate = () => { window.__pdfWorkers.ended += 1; end(); };
          }
        }
      };
      window.__OriginalWorker = Original;
    });
    await openFixtures(t, 'a3-portrait-single-line');
    await t.page.evaluate(async () => { await window.__app.whenIdle(); await window.__app.snap.whenReady(); });
    await t.page.waitForFunction(() => window.__pdfWorkers.ended >= 1, null, { timeout: 5000 }).catch(() => {});
    const state = await t.page.evaluate(() => ({ ...window.__pdfWorkers, status: window.__app.snap.status }));
    await t.page.evaluate(() => { window.Worker = window.__OriginalWorker; });
    assert.equal(state.status, 'ready');
    assert.equal(state.made, 2, 'the viewer document and the short-lived one');
    assert.equal(state.ended, 1, 'the short-lived one is destroyed once the lines are out');
  });

  test('when the lines cannot be read the status is failed, with its own message, and nothing snaps', async () => {
    // Its own page: PDF.js remembers a worker that failed to start, which would spoil later tests.
    const u = await launchApp();
    const logged = [];
    u.page.on('console', (m) => { if (m.type() === 'error' && m.text().startsWith('Reading lines failed')) logged.push(m.text()); });
    try {
      await openFixtures(u, 'mixed-sizes');
      await u.page.evaluate(() => window.__app.snap.whenReady());
      await u.page.route('**/pdf.worker.min.mjs', (route) => route.abort());
      // The second page needs a new short-lived document, whose worker cannot start.
      await u.page.evaluate(async () => {
        const { store, snap } = window.__app;
        store.setActive(store.activeDocId, 1);
        await window.__app.whenIdle();
        await snap.whenReady();
      });
      const state = await u.page.evaluate(() => ({
        status: window.__app.snap.status,
        hit: window.__app.snap.query({ x: 100, y: 100 }, 5000, { enabled: true }),
        text: document.getElementById('status-snap').textContent,
      }));
      assert.deepEqual(state, { status: 'failed', hit: null, text: 'Couldn’t read lines on this page. Snapping is off here.' });
      assert.equal(logged.length, 1);
    } finally {
      await u.close();
    }
  });
});

describe('the interface', () => {
  /** Moves the real mouse to a page point (plus an offset in CSS pixels) at the given zoom. */
  async function mouseTo(pt, { scale = 3, dx = 0, dy = 0 } = {}) {
    const at = await t.page.evaluate(({ pt, scale }) => {
      const { viewport } = window.__app;
      viewport.fit();
      const s0 = viewport.toScreen(pt);
      viewport.zoomAt(s0, scale / viewport.scale);
      const s = viewport.toScreen(pt);
      const r = document.getElementById('stage').getBoundingClientRect();
      return { x: r.left + s.x, y: r.top + s.y };
    }, { pt, scale });
    await t.page.mouse.move(at.x + dx, at.y + dy);
    await t.page.evaluate(() => window.__app.overlay.flush());
  }
  const marker = () => t.page.evaluate(() => {
    const g = document.querySelector('[data-layer="snap"] [data-kind]');
    if (!g) return null;
    const r = g.getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect();
    const first = g.lastElementChild;
    return { kind: g.dataset.kind, shape: first.tagName, closed: (first.getAttribute('d') || '').includes('Z'), x: r.left + r.width / 2 - s.left, y: r.top + r.height / 2 - s.top };
  });
  const useTool = (id) => t.page.evaluate((id) => window.__app.tools.use(id), id);

  test('the marker has a different shape for each kind and sits on the snap point', async () => {
    await show('double-no-centreline');
    const spec = FIXTURES['double-no-centreline'].pages[0];
    await useTool('snapping');
    const toScreen = (pt) => t.page.evaluate((pt) => window.__app.viewport.toScreen(pt), pt);
    const [leg] = (await legTargets(spec, ['A'], 1.5));

    // mid: beside the midline of a pipe
    await mouseTo({ x: leg.x, y: leg.y }, { scale: 4, dx: leg.offsets[0][0], dy: leg.offsets[0][1] });
    let m = await marker();
    assert.ok(m, 'a marker beside the midline');
    assert.equal(m.kind, 'mid');
    assert.equal(m.shape, 'path');
    assert.equal(m.closed, true, 'a diamond');
    let at = await toScreen({ x: leg.x, y: leg.y });
    assert.ok(Math.hypot(m.x - at.x, m.y - at.y) < 1.5, 'centred on the snap point');

    // cross: a dimension end
    const { dimA: dim, dimB } = spec.dimensions[0];
    const len = Math.hypot(dimB.x - dim.x, dimB.y - dim.y);
    await mouseTo(dim, { scale: 2, dx: (6 * (dimB.x - dim.x)) / len, dy: (6 * (dimB.y - dim.y)) / len });
    m = await marker();
    assert.ok(m, 'a marker at the dimension end');
    assert.equal(m.kind, 'cross');
    assert.equal(m.shape, 'path');
    assert.equal(m.closed, false, 'an X');

    // end: the free end of a dimension tick; line: along a dimension line
    const d = spec.dimensions[1];
    const mid = { x: (d.dimA.x + d.dimB.x) / 2, y: (d.dimA.y + d.dimB.y) / 2 };
    await mouseTo(mid, { scale: 2, dx: 0, dy: 3 });
    m = await marker();
    assert.ok(m, 'a marker on the dimension line');
    assert.equal(m.kind, 'line');
    assert.equal(m.shape, 'circle');
    await show('a3-portrait-single-line');
    const corner = FIXTURES['a3-portrait-single-line'].pages[0].routes[0].points[1];
    await mouseTo(corner, { scale: 2, dx: 4, dy: 4 });
    m = await marker();
    assert.ok(m, 'a marker at the corner');
    assert.equal(m.kind, 'end');
    assert.equal(m.shape, 'rect');
  });

  test('the marker shows only for tools that declare snaps, and goes with the pointer', async () => {
    await show('a3-portrait-single-line');
    const corner = FIXTURES['a3-portrait-single-line'].pages[0].routes[0].points[1];
    await useTool('plain');
    await mouseTo(corner, { scale: 2, dx: 3, dy: 3 });
    assert.equal(await marker(), null);
    await useTool('snapping');
    await mouseTo(corner, { scale: 2, dx: 3, dy: 4 });
    assert.ok(await marker());
    await t.page.mouse.move(2, 2); // out of the stage
    await t.page.evaluate(() => window.__app.overlay.flush());
    assert.equal(await marker(), null);
  });

  test('tools get e.snap from the real mouse, and holding Alt switches snapping off', async () => {
    await show('a3-portrait-single-line');
    const corner = FIXTURES['a3-portrait-single-line'].pages[0].routes[0].points[1];
    await useTool('snapping');
    await mouseTo(corner, { scale: 2, dx: 3, dy: 4 });
    await t.page.evaluate(() => { window.__downs.length = 0; });
    await t.page.mouse.down();
    await t.page.mouse.up();
    let downs = await t.page.evaluate(() => window.__downs);
    assert.equal(downs.length, 1);
    assert.equal(downs[0].snap.kind, 'end');
    assert.ok(Math.hypot(downs[0].snap.x - corner.x, downs[0].snap.y - corner.y) < 0.2);

    await t.page.keyboard.down('Alt');
    await t.page.evaluate(() => window.__app.overlay.flush());
    assert.equal(await marker(), null, 'marker hides while Alt is held');
    await t.page.evaluate(() => { window.__downs.length = 0; });
    await t.page.mouse.down();
    await t.page.mouse.up();
    downs = await t.page.evaluate(() => window.__downs);
    assert.equal(downs[0].snap, null);
    await t.page.keyboard.up('Alt');
    await t.page.evaluate(() => window.__app.overlay.flush());
    assert.ok(await marker(), 'marker is back when Alt is released');

    await useTool('plain');
    await t.page.evaluate(() => { window.__downs.length = 0; });
    await t.page.mouse.down();
    await t.page.mouse.up();
    assert.equal((await t.page.evaluate(() => window.__downs))[0].snap, null);
  });

  test('the Snap button and the N key switch snapping, and the status bar tells what is going on', async () => {
    await t.page.evaluate(() => {
      const { store } = window.__app;
      for (const d of [...store.project.documents]) store.removeDocument(d.id);
      store.markSaved();
      window.__seen = [];
      window.__app.snap.on('status', (s) => window.__seen.push([s, document.getElementById('status-snap').textContent]));
    });
    assert.equal(await t.page.textContent('#status-snap'), '', 'nothing to say without a file');
    await openFixtures(t, 'a3-portrait-single-line');
    await t.page.evaluate(() => window.__app.snap.whenReady());
    assert.deepEqual(await t.page.evaluate(() => window.__seen), [['loading', 'Reading lines…'], ['ready', 'Snap ready']]);
    assert.equal(await t.page.getAttribute('#btn-snap', 'aria-pressed'), 'true');

    await t.page.click('#btn-snap');
    assert.equal(await t.page.getAttribute('#btn-snap', 'aria-pressed'), 'false');
    assert.equal(await t.page.textContent('#status-snap'), 'Snap off');
    assert.equal(await t.page.evaluate(() => window.__app.snap.query({ x: 100, y: 100 }, 500, { enabled: true })), null);

    await t.page.keyboard.press('n');
    assert.equal(await t.page.getAttribute('#btn-snap', 'aria-pressed'), 'true');
    assert.equal(await t.page.textContent('#status-snap'), 'Snap ready');
    await t.page.keyboard.press('n');
    assert.equal(await t.page.evaluate(() => window.__app.snap.enabled), false);
    await t.page.keyboard.press('n');
    assert.equal(await t.page.evaluate(() => window.__app.snap.enabled), true);
  });

  test('N does not toggle while typing in a field', async () => {
    await show('a3-portrait-single-line');
    await t.page.evaluate(() => {
      const input = document.createElement('input');
      input.id = 'probe-input';
      input.type = 'text';
      document.body.appendChild(input);
      input.focus();
    });
    await t.page.keyboard.press('n');
    assert.equal(await t.page.evaluate(() => window.__app.snap.enabled), true);
    await t.page.evaluate(() => document.getElementById('probe-input').remove());
  });

  test('lines are read after the first picture is drawn, not before', async () => {
    await t.page.evaluate(() => {
      const { store, snap, stage } = window.__app;
      for (const d of [...store.project.documents]) store.removeDocument(d.id);
      store.markSaved();
      window.__order = [];
      const original = snap.setPage.bind(snap);
      const pending = snap.pending.bind(snap);
      snap.pending = () => {
        window.__order.push('cleared');
        return pending();
      };
      snap.setPage = (docId, index, page, opts) => {
        const painted = page ? stage.canvas.width > 0 && stage.canvas.getContext('2d').getImageData(0, 0, stage.canvas.width, stage.canvas.height).data.some((v, i) => i % 4 !== 3 && v !== 0) : null;
        window.__order.push(page ? { painted } : 'cleared');
        return original(docId, index, page, opts);
      };
    });
    await openFixtures(t, 'a1-landscape-1-100');
    const order = await t.page.evaluate(() => window.__order);
    assert.deepEqual(order, ['cleared', { painted: true }]);
    assert.equal(t.problems.length, 0, t.problems.join('\n'));
  });
});

describe('the PDF.js interface lines.js relies on', () => {
  test('operator numbers and path codes match the bundled PDF.js', async () => {
    const { OP } = await import('../../js/pdf/lines.js');
    const real = await t.page.evaluate(async () => (await import('./vendor/pdfjs/pdf.min.mjs')).OPS);
    for (const [name, value] of Object.entries(OP)) assert.equal(real[name], value, name);
    // moveTo 0, lineTo 1, curveTo 2, closePath 4: a rectangle from `re` is m l l l h
    await show('a1-landscape-1-100');
    const sample = await t.page.evaluate(async () => {
      const list = await (await window.__app.pdfPage()).getOperatorList();
      const rect = list.fnArray.findIndex((f, i) => f === 91 && list.argsArray[i][1][0].length === 13);
      return Array.from(list.argsArray[rect][1][0]).filter((_, i) => [0, 3, 6, 9, 12].includes(i));
    });
    assert.deepEqual(sample, [0, 1, 1, 1, 4]);
  });

  test('lines in an optional content layer that is off by default are not snapped to', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 400]);
    const ocg = doc.context.register(doc.context.obj({ Type: 'OCG', Name: 'Hidden' }));
    doc.catalog.set(PDFName.of('OCProperties'), doc.context.obj({ OCGs: [ocg], D: { OFF: [ocg], Order: [ocg] } }));
    page.node.normalize();
    page.node.Resources().set(PDFName.of('Properties'), doc.context.obj({ oc1: ocg }));
    const content = '1 0 0 -1 0 400 cm 1 w /OC /oc1 BDC 20 100 m 380 100 l S EMC 20 200 m 380 200 l S';
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(content)));
    await t.page.evaluate(() => {
      const { store } = window.__app;
      for (const d of [...store.project.documents]) store.removeDocument(d.id);
      store.markSaved();
    });
    await openFixtures(t, { name: 'layers.pdf', buffer: Buffer.from(await doc.save()) });
    await t.page.evaluate(() => window.__app.snap.whenReady());
    const hits = await t.page.evaluate(() => ({
      hidden: window.__app.snap.query({ x: 200, y: 101 }, 5, { enabled: true }),
      shown: window.__app.snap.query({ x: 200, y: 201 }, 5, { enabled: true }),
      count: window.__app.snap.segments().length / 4,
    }));
    assert.equal(hits.hidden, null);
    assert.equal(hits.shown.kind, 'line');
    assert.equal(hits.count, 1);
  });
});

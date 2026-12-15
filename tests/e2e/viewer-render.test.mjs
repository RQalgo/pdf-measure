// The pictures themselves: skipping off-screen operations changes nothing, canvases stay within limits,
// the overlay stays locked to the drawing, and the main thread stays free while a drawing is rendered.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { CULL_FIXTURES, CULL_NAMES } from '../fixtures/cull.mjs';
import { FIXTURES, launchApp, openFixtures } from './helpers.mjs';

const names = Object.keys(FIXTURES).filter((n) => !FIXTURES[n].password);

describe('skipping operations outside the picture changes no pixel', () => {
  let t;
  before(async () => {
    t = await launchApp();
  });
  after(async () => {
    assert.deepEqual(t.problems, []);
    await t.close();
  });

  // Draws regions of the open page with and without the filter, at several zooms and places.
  const compare = (zooms) => t.page.evaluate(async (zooms) => {
    const { renderPage, hasRecording } = await import('./js/pdf/renderer.js');
    const page = await window.__app.pdfPage();
    const vp = page.getViewport({ scale: 1 });
    const hash = (d) => { let h = 2166136261; for (let k = 0; k < d.length; k++) h = Math.imul(h ^ d[k], 16777619); return h >>> 0; };
    const draw = async (opts) => {
      const c = document.createElement('canvas');
      const res = await renderPage(page, c, { background: '#fff', ...opts }).promise;
      return { hash: hash(c.getContext('2d').getImageData(0, 0, c.width, c.height).data), culled: res.culled };
    };
    const bs = Math.min(2048 / Math.max(vp.width, vp.height), Math.sqrt(4e6 / (vp.width * vp.height)));
    await draw({ scale: bs, record: true });
    let seed = 7;
    const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const fit = Math.min(1000 / vp.width, 650 / vp.height);
    const out = { recorded: hasRecording(page), regions: 0, culled: 0, mismatches: [] };
    for (const mult of zooms) {
      for (let i = 0; i < 3; i++) {
        const scale = fit * mult * (1 + rnd() * 0.3);
        const size = { width: Math.min(800, Math.ceil(vp.width * scale)), height: Math.min(500, Math.ceil(vp.height * scale)) };
        const origin = { x: Math.floor(rnd() * Math.max(1, vp.width * scale - size.width)), y: Math.floor(rnd() * Math.max(1, vp.height * scale - size.height)) };
        const full = await draw({ scale, origin, size });
        const culled = await draw({ scale, origin, size, cull: true });
        out.regions += 1;
        if (culled.culled) out.culled += 1;
        if (culled.hash !== full.hash) out.mismatches.push({ mult, scale, origin });
      }
    }
    return out;
  }, zooms);

  for (const name of names) {
    test(name, { timeout: 240000 }, async () => {
      await openFixtures(t, name);
      const r = await compare([1.5, 6, 24]);
      assert.equal(r.recorded, true, 'operation boxes were recorded');
      assert.deepEqual(r.mismatches, [], 'a filtered picture differs from the unfiltered one');
      assert.ok(r.culled >= 4, `the filter was in use (${r.culled} of ${r.regions} regions)`);
    });
  }

  // Each of these loses or changes something if state operations are skipped or strokes are cut at their box.
  for (const name of CULL_NAMES) {
    test(`stress page: ${name}`, { timeout: 120000 }, async () => {
      await openFixtures(t, { name: `${name}.pdf`, buffer: await CULL_FIXTURES[name]() });
      const r = await compare([1.5, 4, 12]);
      assert.deepEqual(r.mismatches, [], 'a filtered picture differs from the unfiltered one');
      assert.ok(r.culled >= 6, `the filter was in use (${r.culled} of ${r.regions} regions)`);
    });
  }

  test('the operation numbers the filter relies on are the ones PDF.js uses', async () => {
    const wrong = await t.page.evaluate(async () => {
      const { OPS } = await import('./vendor/pdfjs/pdf.min.mjs');
      const { OP } = await import('./js/pdf/renderer.js');
      return Object.entries(OP).filter(([name, n]) => OPS[name] !== n).map(([name]) => name);
    });
    assert.deepEqual(wrong, []);
  });
});

describe('canvas limits and pixel ratio', () => {
  test('canvases stay within 16 MP and 8192 px on a big, dense screen, at any zoom', async () => {
    const t = await launchApp({ viewport: { width: 2560, height: 1300 }, deviceScaleFactor: 3 });
    try {
      await openFixtures(t, 'a1-landscape-1-100');
      for (const factor of [1, 3, 10, 30]) {
        const r = await t.page.evaluate(async (factor) => {
          const { viewport, stage } = window.__app;
          viewport.zoomAt({ x: 900, y: 500 }, factor);
          await stage.whenIdle();
          const c = stage.detailCanvas;
          return { w: c.width, h: c.height, base: [stage.canvas.width, stage.canvas.height], dpr: devicePixelRatio, css: c.getBoundingClientRect().width };
        }, factor);
        assert.equal(r.dpr, 3);
        assert.ok(r.w * r.h <= 16e6 && r.w <= 8192 && r.h <= 8192, `${r.w}x${r.h}`);
        assert.ok(r.base[0] <= 2048 && r.base[0] * r.base[1] <= 4e6 + 4100);
        assert.ok(Math.abs(r.w / 3 - r.css) < 1.5 || r.w * r.h > 12e6, 'one canvas pixel per device pixel unless capped');
      }
      assert.deepEqual(t.problems, []);
    } finally {
      await t.close();
    }
  });
});

describe('the overlay stays locked to the drawing', () => {
  const LEVELS = { fit: null, '100%': 96 / 72, '800%': (8 * 96) / 72 };
  const cases = ['a1-landscape-1-100', 'a4-rotated-90', 'negative-origin', 'userunit'];
  let t;
  before(async () => {
    t = await launchApp();
  });
  after(async () => {
    assert.deepEqual(t.problems, []);
    await t.close();
  });

  /** Where the red dot of a known point really is in a screenshot, and where the overlay says it is, in CSS px. */
  const lock = (point, level) => t.page.evaluate(async ({ point, target }) => {
    const { viewport, overlay, stage } = window.__app;
    const { svg } = await import('./js/view/overlay.js');
    viewport.fit();
    const at = viewport.toScreen(point);
    if (target) viewport.zoomAt(at, target / viewport.scale);
    overlay.addLayer('lock', (g, vp) => {
      const s = vp.toScreen(point);
      svg('circle', { cx: s.x, cy: s.y, r: 14, fill: 'none', stroke: '#0000ff', 'stroke-width': 1.5 }, g);
    }, { z: 5 });
    await stage.whenIdle();
    overlay.flush();
    const c = overlay.root.querySelector('[data-layer=lock] circle');
    return { cx: Number(c.getAttribute('cx')), cy: Number(c.getAttribute('cy')), scale: viewport.scale };
  }, { point, target: level });

  const centroid = async (box) => {
    const png = await t.page.screenshot({ clip: box });
    return t.page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let sx = 0, sy = 0, sw = 0;
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          const i = (y * c.width + x) * 4;
          const w = Math.max(0, d[i] - (d[i + 1] + d[i + 2]) / 2) / 255; // redness; the blue ring and black text weigh nothing
          sx += w * (x + 0.5);
          sy += w * (y + 0.5);
          sw += w;
        }
      }
      return { x: sx / sw / (img.width / (c.width)), y: sy / sw, weight: sw, scaleX: img.width };
    }, png.toString('base64'));
  };

  for (const name of cases) {
    test(`${name}: a page point and its drawn pixel agree within 0.75 px at fit, 100% and 800%`, async () => {
      await openFixtures(t, name);
      const point = FIXTURES[name].pages[0].knownPoints[0];
      const stageBox = await t.page.locator('#stage').boundingBox();
      for (const [label, target] of Object.entries(LEVELS)) {
        const m = await lock({ x: point.x, y: point.y }, target);
        if (target) assert.ok(Math.abs(m.scale - target) < 1e-9, `${label} reached`);
        const half = 20;
        const clip = { x: Math.round(stageBox.x + m.cx) - half, y: Math.round(stageBox.y + m.cy) - half, width: 2 * half, height: 2 * half };
        const found = await centroid(clip);
        assert.ok(found.weight > 0.5, `${label}: the dot is on screen (weight ${found.weight})`);
        const dx = clip.x - stageBox.x + found.x - m.cx;
        const dy = clip.y - stageBox.y + found.y - m.cy;
        assert.ok(Math.hypot(dx, dy) <= 0.75, `${label}: overlay and drawing differ by (${dx.toFixed(2)}, ${dy.toFixed(2)}) px`);
      }
      await t.page.evaluate(() => window.__app.overlay.removeLayer('lock'));
    });
  }

  test('during a zoom the pictures follow the viewport frame by frame', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const worst = await t.page.evaluate(async () => {
      const { viewport, stage } = window.__app;
      const el = document.getElementById('stage');
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new WheelEvent('wheel', { clientX: r.left + 420, clientY: r.top + 260, deltaY: -200, bubbles: true, cancelable: true }));
      let worstGap = 0;
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const paper = document.querySelector('.paper').getBoundingClientRect();
        const sharp = stage.detailCanvas.getBoundingClientRect();
        // the sharp picture shows the page rectangle it was drawn for; the viewport says where that is on screen
        const rect = stage.detailRect;
        const tl = viewport.toScreen({ x: rect.x, y: rect.y });
        const br = viewport.toScreen({ x: rect.x + rect.width, y: rect.y + rect.height });
        worstGap = Math.max(
          worstGap,
          Math.abs(paper.left - r.left - viewport.tx), Math.abs(paper.width - viewport.pageWidth * viewport.scale),
          Math.abs(tl.x - (sharp.left - r.left)), Math.abs(tl.y - (sharp.top - r.top)),
          Math.abs(br.x - (sharp.right - r.left)), Math.abs(br.y - (sharp.bottom - r.top)),
        );
      }
      return worstGap;
    });
    assert.ok(worst < 0.51, // the sharp picture sits on whole device pixels, so up to half a pixel
       `the pictures lag the viewport by ${worst} px`);
  });
});

describe('the main thread stays free while a dense drawing is drawn', () => {
  test('longest block while rendering and panning at the same time', { timeout: 120000 }, async () => {
    const t = await launchApp();
    try {
      await t.page.evaluate(() => {
        window.__long = [];
        new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__long.push(e.duration); }).observe({ entryTypes: ['longtask'] });
      });
      const opening = openFixtures(t, 'a0-dense'); // first picture: the whole page is parsed and drawn
      const panned = await t.page.evaluate(async () => {
        const { viewport, stage } = window.__app;
        let frames = 0;
        let maxGap = 0;
        let last = performance.now();
        // pan every frame until the first picture is there
        await new Promise((resolve) => {
          const step = () => {
            const now = performance.now();
            maxGap = Math.max(maxGap, now - last);
            last = now;
            frames += 1;
            if (viewport.stageWidth) viewport.panBy(frames % 2 ? 3 : -3, 0);
            if (stage.timings.base && frames > 30) resolve();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        });
        return { frames, maxGap };
      });
      await opening;
      const zoomed = await t.page.evaluate(async () => {
        const { viewport, stage } = window.__app;
        viewport.zoomAt({ x: 500, y: 300 }, 6);
        let maxGap = 0;
        let last = performance.now();
        const stop = performance.now() + 1500;
        while (performance.now() < stop) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const now = performance.now();
          maxGap = Math.max(maxGap, now - last);
          last = now;
          viewport.panBy(2, 1);
        }
        await stage.whenIdle();
        return { maxGap, longest: Math.max(0, ...window.__long) };
      });
      assert.ok(panned.frames > 30, 'frames kept coming');
      assert.ok(zoomed.longest < 400, `longest main-thread task ${Math.round(zoomed.longest)} ms`);
      assert.ok(panned.maxGap < 500 && zoomed.maxGap < 500, `longest gap between frames ${Math.round(Math.max(panned.maxGap, zoomed.maxGap))} ms`);
      assert.deepEqual(t.problems, []);
    } finally {
      await t.close();
    }
  });
});

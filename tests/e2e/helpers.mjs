// Shared helpers for end-to-end tests. Every task's tests start from here.
//
//   const t = await launchApp();                 // server + Chromium + page, app loaded
//   await openFixtures(t, 'a1-landscape-1-100'); // open generated PDFs through the real file input
//   const s = await appState(t);                 // plain-data snapshot read through window.__app
//   await t.close();
//
// Chromium comes from PW_CHROMIUM when set. Generated PDFs live in tests/fixtures/out (run `npm run fixtures`).

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { FIXTURES } from '../fixtures/manifest.mjs';
import { startServer } from '../serve.mjs';

export const FIXTURE_DIR = fileURLToPath(new URL('../fixtures/out/', import.meta.url));
export { FIXTURES };

/** Absolute path of a generated fixture, by manifest name. */
export function fixturePath(name) {
  const fixture = FIXTURES[name];
  if (!fixture) throw new Error(`Unknown fixture "${name}"`);
  const path = join(FIXTURE_DIR, fixture.file);
  if (!existsSync(path)) throw new Error(`${path} is missing. Run: npm run fixtures`);
  return path;
}

/**
 * Starts the static server and a browser and loads the app. Tests reload pages with work that is not saved, so each new
 * page forgets the recovery copies first and no dialog about them opens; `recovery: true` keeps them.
 * @param {{ viewport?: { width: number, height: number }, deviceScaleFactor?: number, recovery?: boolean }} [opts]
 */
export async function launchApp({ viewport = { width: 1280, height: 720 }, deviceScaleFactor = 1, recovery = false } = {}) {
  const server = await startServer();
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const context = await browser.newContext({ viewport, deviceScaleFactor, acceptDownloads: true });
  if (!recovery) {
    await context.addInitScript(() => {
      if (location.protocol.startsWith('http')) indexedDB.deleteDatabase(`pdf-measure recovery ${new URL('.', location.href).pathname}`);
    });
  }
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error' && msg.type() !== 'warning') return;
    // Chrome's hint about reading pixels back; only the tests' own getImageData calls cause it.
    if (msg.text().includes('willReadFrequently')) return;
    problems.push(`console ${msg.type()}: ${msg.text()}`);
  });
  page.on('requestfailed', (req) => {
    // A cancelled line read drops its own PDF.js worker and any font that worker was still fetching. That is not a fault.
    if (req.failure()?.errorText === 'net::ERR_ABORTED') return;
    problems.push(`request failed: ${req.url()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) problems.push(`HTTP ${res.status()}: ${res.url()}`);
  });
  await page.goto(server.url);
  await page.waitForFunction(() => window.__app);
  return {
    page,
    browser,
    server,
    /** Page errors, console errors and failed requests seen so far. A healthy run has none. */
    problems,
    async close() {
      await browser.close();
      await server.close();
    },
  };
}

/**
 * Opens fixtures through the real file input, and waits until the first of them is drawn.
 * Accepts manifest names, or `{ name, buffer }` for in-memory files.
 */
export async function openFixtures(t, ...items) {
  const files = await Promise.all(items.map(async (item) => {
    if (typeof item === 'string') {
      const path = fixturePath(item);
      return { name: path.split('/').pop(), mimeType: 'application/pdf', buffer: await readFile(path) };
    }
    return { mimeType: 'application/pdf', ...item };
  }));
  await t.page.setInputFiles('#file-input', files);
  await waitIdle(t);
}

/** Resolves when files have been read and the current page has been drawn. */
export function waitIdle(t) {
  return t.page.evaluate(() => window.__app.whenIdle());
}

/** Plain-data snapshot of the app: documents, active page, viewport, tool, dirty flag, and what the stage shows. */
export function appState(t) {
  return t.page.evaluate(() => {
    const { store, viewport, tools, snap, stage } = window.__app;
    const page = store.activePage();
    return {
      documents: store.project.documents.map((d) => ({
        id: d.id, name: d.name, pageCount: d.pageCount, fingerprint: d.fingerprint, byteLength: d.byteLength,
        pages: Object.fromEntries(Object.entries(d.pages).map(([i, p]) => [i, { width: p.width, height: p.height }])),
      })),
      activeDocId: store.activeDocId,
      activePageIndex: store.activePageIndex,
      page: page && JSON.parse(JSON.stringify(page)),
      dirty: store.dirty,
      canUndo: store.canUndo(),
      canRedo: store.canRedo(),
      viewport: { scale: viewport.scale, tx: viewport.tx, ty: viewport.ty },
      tool: tools.active ? tools.active.id : null,
      snapStatus: snap.status,
      canvas: { width: stage.canvas.width, height: stage.canvas.height },
      toasts: [...document.querySelectorAll('#toasts .toast')].map((n) => n.textContent),
    };
  });
}

/**
 * Colour of the drawn page at a page-space point, read from the stage canvas. [r, g, b, a], 0 to 255.
 * Averages a small square (default 3 px) so anti-aliasing does not matter.
 */
export function pixelAtPagePoint(t, pt, radius = 1) {
  return t.page.evaluate(({ pt, radius }) => {
    const { viewport, stage } = window.__app;
    const canvas = stage.canvas;
    const s = viewport.toScreen(pt);
    const rect = canvas.getBoundingClientRect();
    const stageRect = document.getElementById('stage').getBoundingClientRect();
    const k = canvas.width / rect.width;
    const cx = Math.round((s.x + stageRect.left - rect.left) * k);
    const cy = Math.round((s.y + stageRect.top - rect.top) * k);
    const r = Math.round(radius * k);
    const x0 = Math.max(0, cx - r), y0 = Math.max(0, cy - r);
    const w = Math.min(canvas.width - x0, 2 * r + 1), h = Math.min(canvas.height - y0, 2 * r + 1);
    if (w <= 0 || h <= 0) return null;
    const data = canvas.getContext('2d').getImageData(x0, y0, w, h).data;
    const sum = [0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 4; c++) sum[c] += data[i + c];
    return sum.map((v) => Math.round(v / (data.length / 4)));
  }, { pt, radius });
}

/**
 * Renders a page of the active document at `scale` (CSS pixels per point, so 1 = one pixel per point)
 * and returns the average colour around each page-space point. Independent of the zoom on screen.
 * @param {Array<{x: number, y: number}>} points
 * @returns {Promise<number[][]>} [r, g, b] per point
 */
export function samplePage(t, points, { pageIndex = null, scale = 1, radius = 1 } = {}) {
  return t.page.evaluate(async ({ points, pageIndex, scale, radius }) => {
    const { renderPage } = await import('./js/pdf/renderer.js');
    const pdfPage = await window.__app.pdfPage(pageIndex ?? undefined);
    const canvas = document.createElement('canvas');
    await renderPage(pdfPage, canvas, { scale }).promise;
    const ctx = canvas.getContext('2d');
    return points.map((p) => {
      const x0 = Math.max(0, Math.round(p.x * scale - radius)), y0 = Math.max(0, Math.round(p.y * scale - radius));
      const w = Math.min(canvas.width - x0, 2 * radius + 1), h = Math.min(canvas.height - y0, 2 * radius + 1);
      const d = ctx.getImageData(x0, y0, w, h).data;
      const sum = [0, 0, 0];
      let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        // PDF.js leaves the paper transparent; a viewer shows it on white.
        const a = d[i + 3] / 255;
        for (let c = 0; c < 3; c++) sum[c] += d[i + c] * a + 255 * (1 - a);
        n += 1;
      }
      return sum.map((v) => Math.round(v / n));
    });
  }, { points, pageIndex, scale, radius });
}

/**
 * For afterEach hooks that clear the app by removing documents straight from the store. Closing a file through the interface
 * keeps its measurements waiting for that file (so a save never erases them); a new test must not inherit them. The page is
 * reloaded when any are waiting, so `afterReload` redoes any setup the test file made on the page.
 */
export async function dropWaiting(t, afterReload = async () => {}) {
  if (await t.page.evaluate(() => window.__app.saveLoad.waiting().length)) {
    await t.page.reload();
    await t.page.waitForFunction(() => window.__app);
    await afterReload();
  }
}

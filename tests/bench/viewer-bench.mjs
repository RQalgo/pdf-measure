// Timings for the drawing viewer, in a real browser: first picture, later redraws at fit, 2x and 6x
// the fitted zoom, and the longest main-thread block.
//
//   node tests/bench/viewer-bench.mjs a0-dense a1-landscape-1-100      generated fixtures, by name
//   node tests/bench/viewer-bench.mjs /path/to/file.pdf                any PDF
//   node tests/bench/viewer-bench.mjs --root /other/checkout ...       measure another checkout of the app
//
// Times are milliseconds from the change to the picture being complete, and include the 120 ms the viewer
// waits for movement to settle. "first" is the time until a file that has just been chosen is drawn.
// Uses the Chromium at PW_CHROMIUM when set.

import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { chromium } from 'playwright';
import { fixturePath } from '../e2e/helpers.mjs';
import { startServer } from '../serve.mjs';

const args = process.argv.slice(2);
const rootAt = args.indexOf('--root');
const root = rootAt >= 0 ? args.splice(rootAt, 2)[1] : undefined;
const server = await startServer(root ? { root } : {});
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const rows = [];

for (const arg of args) {
  const path = arg.includes('/') || arg.endsWith('.pdf') ? arg : fixturePath(arg);
  const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(server.url);
  await page.waitForFunction(() => window.__app);
  await page.evaluate(() => {
    window.__long = [];
    new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__long.push(e.duration); }).observe({ entryTypes: ['longtask'] });
  });
  const started = Date.now();
  await page.setInputFiles('#file-input', [{ name: 'x.pdf', mimeType: 'application/pdf', buffer: await readFile(path) }]);
  await page.evaluate(() => window.__app.whenIdle());
  const row = { file: basename(path).replace(/^(A|B)\.pdf$/, 'Drawing $1'), first: Date.now() - started };
  row.firstBase = await page.evaluate(() => window.__app.stage.timings?.firstPicture ?? null);
  const redraw = (zoom) => page.evaluate(async (zoom) => {
    const { viewport, stage } = window.__app;
    const fit = viewport.fitScale;
    const t0 = performance.now();
    viewport.zoomAt({ x: viewport.stageWidth / 2, y: viewport.stageHeight / 2 }, (fit * zoom) / viewport.scale);
    await new Promise((r) => setTimeout(r, 150)); // the viewer draws 120 ms after the last movement
    await stage.whenIdle();
    return Math.round(performance.now() - t0);
  }, zoom);
  row.fit = await redraw(1.02); // a change of zoom that needs a new picture, at about the fitted zoom
  row.x2 = await redraw(2);
  row.x6 = await redraw(6);
  row.x6b = await page.evaluate(async () => { // the same zoom, another place: what panning to a new area costs
    const { viewport, stage } = window.__app;
    const t0 = performance.now();
    viewport.panBy(-viewport.stageWidth * 1.4, -viewport.stageHeight * 0.9);
    await new Promise((r) => setTimeout(r, 150));
    await stage.whenIdle();
    return Math.round(performance.now() - t0);
  });
  row.longest = Math.round(await page.evaluate(() => Math.max(0, ...window.__long)));
  row.errors = errors.length;
  rows.push(row);
  await page.context().close();
}
await browser.close();
await server.close();

console.log('| file | first (to idle) | first picture shown | fit | 2x | 6x | 6x, new area | longest block |');
console.log('|---|---|---|---|---|---|---|---|');
for (const r of rows) {
  console.log(`| ${r.file} | ${r.first} | ${r.firstBase ?? '-'} | ${r.fit} | ${r.x2} | ${r.x6} | ${r.x6b} | ${r.longest} |${r.errors ? ` ${r.errors} page errors` : ''}`);
}

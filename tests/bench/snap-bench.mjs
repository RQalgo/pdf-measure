// Timings and memory of line extraction and snapping on any PDF: node tests/bench/snap-bench.mjs file.pdf [more.pdf]
// Not part of `npm test`: it takes long on big drawings, and the numbers depend on the machine.
// Reports for page 1: operator list, extraction (reading it into segments and merging dashes), index build,
// query time over 10,000 random points (the timer ticks at 0.1 ms), the longest block of the main thread, and the peak
// JavaScript heap of the page (workers not included).

import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { chromium } from 'playwright';
import { startServer } from '../serve.mjs';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Usage: node tests/bench/snap-bench.mjs file.pdf [more.pdf]');
  process.exit(1);
}
const server = await startServer();
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
for (const file of files) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await page.goto(server.url);
  await page.waitForFunction(() => window.__app);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  let peak = 0, stop = false;
  const sampler = (async () => {
    while (!stop) {
      const { metrics } = await cdp.send('Performance.getMetrics');
      peak = Math.max(peak, metrics.find((m) => m.name === 'JSHeapUsedSize').value);
      await new Promise((r) => setTimeout(r, 50));
    }
  })();
  const bytes = (await readFile(file)).toString('base64');
  const result = await page.evaluate(async (b64) => {
    const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const { openPdf } = await import('./js/pdf/loader.js');
    const { extract } = await import('./js/pdf/lines.js');
    const { createSnap } = await import('./js/snap/index.js');
    const opened = await openPdf(data, 'bench.pdf');
    const pdfPage = await opened.pdf.getPage(1);

    // The longest block of the main thread: a message loop that notes the longest gap between turns.
    let longest = 0, running = true;
    const channel = new MessageChannel();
    let last = performance.now();
    channel.port1.onmessage = () => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
      if (running) channel.port2.postMessage(0);
    };
    channel.port2.postMessage(0);

    const out = {};
    let t0 = performance.now();
    await pdfPage.getOperatorList();
    out.operatorListMs = performance.now() - t0;
    out.longestBlockDuringOperatorListMs = longest; // PDF.js receiving its own data; not ours
    longest = 0;
    last = performance.now();

    let extractMs = 0;
    const snap = createSnap({
      extract: async (p, o) => {
        const s = performance.now();
        const r = await extract(p, o);
        extractMs = performance.now() - s;
        return r;
      },
    });
    t0 = performance.now();
    snap.setPage('bench', 0, pdfPage);
    await snap.whenReady();
    const total = performance.now() - t0;
    out.extractMs = extractMs;
    out.indexMs = total - extractMs;
    out.status = snap.status;
    out.segments = snap.segments().length / 4;
    running = false;
    out.longestBlockDuringExtractionAndIndexMs = longest;

    if (snap.status === 'ready') {
      const view = pdfPage.getViewport({ scale: 1 });
      const radius = 10 / 1.33;
      const seg = snap.segments();
      const time = (points) => {
        const times = new Float64Array(points.length);
        for (let i = 0; i < points.length; i++) {
          const s = performance.now();
          snap.query(points[i], radius, { enabled: true });
          times[i] = performance.now() - s;
        }
        const sorted = Array.from(times).sort((a, b) => a - b);
        return { mean: sorted.reduce((a, b) => a + b, 0) / sorted.length, median: sorted[sorted.length >> 1], p99: sorted[Math.floor(sorted.length * 0.99)], worst: sorted.at(-1) };
      };
      let seed = 12345;
      const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      const uniform = Array.from({ length: 10000 }, () => ({ x: rnd() * view.width, y: rnd() * view.height }));
      const onLines = Array.from({ length: 10000 }, () => {
        const i = Math.floor(rnd() * (seg.length / 4)) * 4;
        const u = rnd();
        return { x: seg[i] + (seg[i + 2] - seg[i]) * u + (rnd() - 0.5) * 8, y: seg[i + 1] + (seg[i + 3] - seg[i + 1]) * u + (rnd() - 0.5) * 8 };
      });
      time(uniform.slice(0, 500)); // warm up
      out.queryUniform = time(uniform);
      out.queryNearLines = time(onLines);
      const fit = 10 / 0.1; // zoomed far out: radius 100 pt
      const far = Array.from({ length: 2000 }, () => ({ x: rnd() * view.width, y: rnd() * view.height }));
      const t1 = performance.now();
      for (const p of far) snap.query(p, fit, { enabled: true });
      out.queryZoomedOutMeanMs = (performance.now() - t1) / far.length;
    }
    return out;
  }, bytes);
  stop = true;
  await sampler;
  console.log(`\n${basename(file)} (page 1)`);
  console.log(JSON.stringify({ ...result, peakJsHeapMB: Math.round(peak / 1e6) }, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v), 2));
  await page.context().close();
}
await browser.close();
await server.close();

// Compares auto-trace with routes a person traced: reads PDFs with the save files that belong to them, clicks along each system of routes and
// scores what comes back.
//
//   node tools/compare/compare.mjs <folder> [--out <folder>] [--clicks 6] [--bold]
//
// The folder holds PDFs and save files of PDF Measure (.txt), in any order; they are matched by the PDF's fingerprint. Drawings in a
// subfolder named "exam" are only scored: what went wrong there is not shown, so that nobody tunes auto-trace to them.
// With --out it writes a page (report.html) with every difference drawn. Drawings are private: neither folder may be inside this repository.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pdfjs from '../../vendor/pdfjs/pdf.min.mjs';
import { parse } from '../../js/core/project.js';
import { pageScaleOf } from '../../js/core/scale-ops.js';
import { realMm } from '../../js/core/scale.js';
import { sha256Hex } from '../../js/core/sha256.js';
import { extractStyled } from '../../js/pdf/lines.js';
import { traceLines } from '../../js/auto/trace-lines.js';
import { reportPage } from './report.mjs';
import { clicksOn, compareTrace, isRight, lengthOf, systemsOf } from './score.mjs';

const RADIUS_PT = 4; // how far from the pipe a click may be, as when zoomed in to it
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const args = process.argv.slice(2);
const option = (name, usual) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? usual : args.splice(i, 2)[1];
};
const flag = (name) => args.includes(`--${name}`) && !!args.splice(args.indexOf(`--${name}`), 1);
const out = option('out', '');
const clicks = Number(option('clicks', 6));
const bold = flag('bold');
const folder = args[0];

function stop(text) {
  console.error(text);
  process.exit(1);
}
if (!folder) stop('usage: node tools/compare/compare.mjs <folder> [--out <folder>] [--clicks 6] [--bold]');
for (const place of [folder, out].filter(Boolean)) {
  const inside = relative(repo, resolve(place));
  if (!inside.startsWith('..')) stop('Drawings are private and this repository is public. Use a folder outside it.');
}

pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
const files = readdirSync(folder, { recursive: true }).map((f) => join(folder, String(f)));
const pdfs = new Map();
for (const file of files.filter((f) => /\.pdf$/i.test(f))) pdfs.set(await sha256Hex(new Uint8Array(readFileSync(file))), file);

const percent = (v) => `${(100 * v).toFixed(1)} %`;
const mean = (list) => list.reduce((s, v) => s + v, 0) / (list.length || 1);
const done = [];
for (const file of files.filter((f) => /\.txt$/i.test(f)).sort()) {
  const saved = parse(readFileSync(file, 'utf8'));
  for (const doc of saved.documents) {
    const pdf = pdfs.get(doc.fingerprint);
    if (!pdf) {
      console.log(`${basename(file)}: no PDF for "${doc.name}"`);
      continue;
    }
    const exam = relative(folder, pdf).split(/[\\/]/).includes('exam');
    const opened = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(pdf)), verbosity: 0 }).promise;
    for (const [index, page] of Object.entries(doc.pages)) {
      const routes = page.routes.map((r) => r.points.map(({ x, y }) => ({ x, y }))).filter((r) => r.length > 1);
      if (!routes.length) continue;
      const source = await opened.getPage(Number(index) + 1);
      const { width, height } = page;
      const drawing = { ...await extractStyled(source), width, height };
      const scale = pageScaleOf(page);
      const mmPerPt = scale ? realMm(1, scale.n) : undefined;
      const tries = [];
      systemsOf(routes).forEach((system, k) => {
        for (const at of clicksOn(system, clicks)) {
          const began = performance.now();
          const found = traceLines(drawing, at, { bold, radius: RADIUS_PT, mmPerPt });
          tries.push({ system: k, at, theirs: system, traced: found.routes, doubts: found.doubts, ms: performance.now() - began, ...compareTrace(found.routes, system, routes) });
        }
      });
      done.push({ name: `${basename(pdf)}, page ${Number(index) + 1}`, exam, tries, routes, drawing });
    }
  }
}
if (!done.length) stop('Nothing to compare: no save file with routes for one of the PDFs.');

console.log(`clicks right / all, then the mean share of the length that was found, added, on another system of theirs, and traced twice`);
for (const { name, exam, tries } of done) {
  const right = tries.filter(isRight).length;
  console.log(`${String(right).padStart(4)} / ${tries.length}  ${['found', 'extra', 'other', 'twice'].map((k) => percent(mean(tries.map((c) => c[k]))).padStart(8)).join('')}  ${exam ? '(exam) ' : ''}${name}`);
  if (exam) continue;
  const systems = new Map();
  for (const c of tries) systems.set(c.system, [...(systems.get(c.system) ?? []), c]);
  for (const [k, list] of systems) {
    if (list.every(isRight)) continue;
    const worst = [...list].sort((a, b) => a.found - a.extra - a.other - (b.found - b.extra - b.other))[0];
    const spots = (runs) => runs.slice(0, 3).map((r) => `${Math.round(r.length)} pt at ${r.from.x.toFixed(0)},${r.from.y.toFixed(0)}`).join('; ') || 'none';
    console.log(`        system ${k + 1} (${Math.round(worst.theirs.reduce((s, r) => s + lengthOf(r), 0))} pt): ${list.filter(isRight).length} of ${list.length}. Click ${worst.at.x.toFixed(1)},${worst.at.y.toFixed(1)} missed ${spots(worst.missed)} | added ${spots(worst.added)} | off centre ${worst.off.toFixed(1)}`);
  }
}
const all = done.flatMap((d) => d.tries);
for (const [label, list] of [['tuning', done.filter((d) => !d.exam)], ['exam', done.filter((d) => d.exam)]]) {
  const tries = list.flatMap((d) => d.tries);
  if (tries.length) console.log(`${label}: ${percent(tries.filter(isRight).length / tries.length)} of ${tries.length} clicks right on ${list.length} drawing${list.length === 1 ? '' : 's'}`);
}
console.log(`${Math.round(mean(all.map((c) => c.ms)))} ms a click`);
if (out) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'report.html'), reportPage(done.filter((d) => !d.exam)));
  console.log(`Differences drawn in ${join(out, 'report.html')}`);
}
process.exit(0);

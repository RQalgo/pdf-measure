// Helpers for the multi-file tests: small generated PDFs with distinct contents, and process memory.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const MM = 72 / 25.4;
export const A4 = [210 * MM, 297 * MM];
export const A3_LANDSCAPE = [420 * MM, 297 * MM];

/**
 * A PDF whose bytes differ for every `label`, so the app does not take two of them for the same file.
 * @param {string} label printed on every page
 * @param {[number, number][]} sizes one page size per page, in points
 */
export async function makePdf(label, sizes = [A4]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  sizes.forEach(([w, h], i) => {
    const page = doc.addPage([w, h]);
    page.drawText(`${label} - page ${i + 1}`, { x: 30, y: h - 50, size: 18, font });
    page.drawRectangle({ x: 40, y: 40, width: w - 80, height: h - 160, borderColor: rgb(0.1, 0.3, 0.6), borderWidth: 2 });
  });
  return Buffer.from(await doc.save());
}

/** `{ name, mimeType, buffer }` for the file input. */
export async function pdfFile(name, sizes) {
  return { name, mimeType: 'application/pdf', buffer: await makePdf(name, sizes) };
}

/** Names like the ones on real job sheets: long, and the same except for a number. */
export const sheetName = (n) => `XX-12345 Sample Level 2 Sheet ${n}.pdf`;

/**
 * Memory used by the browser, in bytes: the proportional set size of every process that is a descendant of this Node
 * process. Unlike the resident size it counts pages shared between browser processes only once.
 */
export function browserMemory() {
  const rows = execFileSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' })
    .trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  let total = 0;
  const walk = (pid) => {
    for (const [child, parent] of rows) {
      if (parent !== pid) continue;
      try {
        total += Number(/Pss:\s+(\d+)/.exec(readFileSync(`/proc/${child}/smaps_rollup`, 'utf8'))[1]) * 1024;
      } catch {
        // the process ended while we were looking
      }
      walk(child);
    }
  };
  walk(process.pid);
  return total;
}

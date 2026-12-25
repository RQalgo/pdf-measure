// The CSV text that the app wrote before it wrote Excel files. Old files are still read, so tests make them with this.

import { plainMetres } from '../js/core/results.js';
import { COLUMNS } from '../js/iso/pipe-list.js';

/**
 * Rows of cells as CSV: commas, CRLF line ends and a byte order mark. A field with a comma, a quote or a line break is
 * quoted. A name (`{ text }`) that starts with = + - or @, after any apostrophes, has one more apostrophe.
 * @param {(string | { text: string })[][]} rows
 */
export function rowsToCsv(rows) {
  const field = (c) => {
    let text = typeof c === 'string' ? c : c.text;
    if (typeof c !== 'string' && /^'*[=+\-@]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const width = Math.max(0, ...rows.map((row) => row.length));
  return `\uFEFF${rows.map((row) => `${row.map(field).join(',')}${','.repeat(width - Math.max(1, row.length))}\r\n`).join('')}`;
}

/** A pipe list as the CSV file of earlier versions. @param {import('../js/iso/pipe-list.js').PipeRow[]} rows */
export function writePipeList(rows) {
  return rowsToCsv([COLUMNS, ...rows.map((r) => [
    String(r.no ?? ''), { text: r.floor.trim() }, { text: r.route.trim() }, r.direction, r.length === null ? '' : plainMetres(r.length),
    String(r.dn ?? ''), r.end, r.branch, String(r.from),
  ])]);
}

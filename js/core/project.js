// The save file: writing it, reading it back and matching its PDFs to the ones that are open. Pure, no browser needed.
//
// One readable text file holds the measurements of every open PDF. The PDFs themselves are not inside it, only their name, size
// and fingerprint, so a file can be matched to the same PDFs later. The top is a plain-English summary for people (read only);
// below it is one marked data block of JSON, which is the only part read back. A checksum of the block warns about damage or
// hand edits. Passwords and local paths are never written: a document has neither.

import { createId, createPageData, validateProject } from './model.js';
import { sha256Pure } from './sha256.js';
import { fittingParts, lengthText } from './route-text.js';
import { comparePageSize, formatSizeMm, isoName } from './scale.js';
import { ownScaleOf, pageScaleOf } from './scale-ops.js';
import { measureSummary, pageTotals, projectTotals, routeSummary } from './totals.js';
import { totalCountsText, totalLine, unscaledNote } from './totals-text.js';

const SAVE_FORMAT = 'pdf-measure';
/** Version 2 added pipe sizes ('size' markers). A file without any is still written as version 1, which older versions of the app can open. */
const SAVE_VERSION = 2;
const hasSizes = (doc) => Object.values(doc.pages).some((page) => page.routes.some((r) => r.markers.some((m) => m.kind === 'size')));
const SAVE_SUFFIX = '.pdf-measure.txt';

/** Limits that keep a damaged or hostile file from using up the browser. */
export const LIMITS = {
  textChars: 80_000_000,
  documents: 500,
  pages: 20_000,
  routesPerPage: 20_000,
  pointsTotal: 4_000_000,
  itemsPerList: 20_000,
  stringChars: 2_000,
};

const START_RE = /^-{5} PDF MEASURE DATA START, checksum ([0-9a-f]{16}) -{5}$/;
const END_LINE = '----- PDF MEASURE DATA END -----';
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const encoder = new TextEncoder();

/** A save file that cannot be used. `code` is one of: not-save-file, newer-version, damaged, too-large. */
export class SaveFileError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = 'SaveFileError';
    this.code = code;
  }
}

// ------------------------------------------------------------------ small helpers

/** One line of safe text: no line breaks or control characters, however the name was typed. */
export const oneLine = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim();
/** A file name with any folder part removed, so a local path can never end up in the file. */
export const baseName = (name) => String(name).split(/[\\/]/).pop();
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** True when a page has anything the user drew or set on it. */
export function pageHasContent(page) {
  return !!page && (page.scales.length > 0 || page.routes.length > 0 || page.measures.length > 0);
}

/** True when any page of the document has measurements. */
export function hasContent(doc) {
  return Object.values(doc.pages).some(pageHasContent);
}

/** True when two documents hold the same scales, routes and measurements on every page (page sizes and names do not count). */
export function sameMeasurements(a, b) {
  const part = (p) => (p ? JSON.stringify([p.scales, p.activeScaleId, p.routes, p.measures]) : '[[],null,[],[]]');
  const indexes = new Set([...Object.keys(a.pages), ...Object.keys(b.pages)]);
  for (const i of indexes) if (part(a.pages[i]) !== part(b.pages[i]) && !(!pageHasContent(a.pages[i]) && !pageHasContent(b.pages[i]))) return false;
  return true;
}

/** The checksum of a data block: the first 16 hex digits of its SHA-256, over text with trailing spaces and CRLF removed. */
function checksum(jsonText) {
  return sha256Pure(encoder.encode(jsonText)).slice(0, 16);
}
const normaliseBlock = (lines) => lines.map((l) => l.replace(/\s+$/, '')).join('\n').trim();

/** JSON that is easy to read and diff: anything short stays on one line (a point, a marker), longer things are spread out. */
export function pretty(value, indent = '') {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const entries = Array.isArray(value) ? value : Object.entries(value);
  if (entries.length <= 40) {
    const flat = JSON.stringify(value);
    if (flat.length <= 100) return flat;
  }
  const inner = `${indent}  `;
  if (Array.isArray(value)) return `[\n${value.map((v) => inner + pretty(v, inner)).join(',\n')}\n${indent}]`;
  const rows = entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${pretty(v, inner)}`);
  return `{\n${rows.join(',\n')}\n${indent}}`;
}

/** The default file name: "<first pdf name> measurements.pdf-measure.txt". */
export function defaultFileName(firstPdfName) {
  const stem = baseName(firstPdfName ?? '').replace(/\.pdf$/i, '').replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${stem || 'PDF Measure'} measurements${SAVE_SUFFIX}`;
}

// ------------------------------------------------------------------ writing

function describeScale(scale) {
  const n = Number(scale.n.toFixed(4));
  const how = { reference: 'from a dimension on the drawing', ratio: 'a typed ratio', factor: 'from a paper-to-real factor' }[scale.method];
  return `1:${n} (${how})`;
}

/** Lines for a total: the length, then the fitting counts, then a note about routes left out of the length. Quick measurements are never in a total. */
function totalLines(label, t, indent) {
  return [`${indent}${totalLine(label, t)}`, `${indent}  ${totalCountsText(t)}`, ...(unscaledNote(t) ? [`${indent}  ${unscaledNote(t)}`] : [])];
}

function summaryLines(doc, waiting) {
  const lines = [];
  const note = waiting ? '  [this PDF was not open when saved; its measurements are kept]' : '';
  lines.push(`${oneLine(baseName(doc.name))}  (${doc.pageCount} ${doc.pageCount === 1 ? 'page' : 'pages'}, ${doc.byteLength.toLocaleString('en-US')} bytes)${note}`);
  let any = false;
  for (const index of Object.keys(doc.pages).map(Number).sort((a, b) => a - b)) {
    const page = doc.pages[index];
    if (!pageHasContent(page)) continue;
    any = true;
    const size = isoName(page.width, page.height) ?? formatSizeMm(page.width, page.height);
    lines.push(`  Page ${index + 1} (${size})`);
    const pageScale = pageScaleOf(page);
    if (pageScale) lines.push(`    Page scale ${describeScale(pageScale)}`);
    else lines.push('    No page scale set: lengths are paper millimetres unless a route has its own scale');
    for (const route of page.routes) {
      const s = routeSummary(page, route);
      const own = ownScaleOf(page, route);
      const parts = [lengthText(s), ...(own ? [`own scale ${describeScale(own)}`] : []), ...fittingParts(s)];
      lines.push(`    Route "${oneLine(route.name)}": ${parts.join(', ')}`);
    }
    if (page.routes.length) lines.push(...totalLines('Total, this page', pageTotals(page), '    '));
    page.measures.forEach((m, i) => lines.push(`    Quick measure ${i + 1}: ${lengthText(measureSummary(page, m))}`));
  }
  if (!any) lines.push('  No measurements yet.');
  return lines;
}

/** The part of a document that is written. Pages with nothing on them are left out; their sizes are in `pageSizes`. */
function dataOf(doc) {
  const pageIndexes = Array.from({ length: doc.pageCount }, (_, i) => i);
  const pages = {};
  for (const i of pageIndexes) {
    const p = doc.pages[i];
    if (!pageHasContent(p)) continue;
    pages[i] = { scales: p.scales, activeScaleId: p.activeScaleId, routes: p.routes, measures: p.measures };
  }
  return {
    name: baseName(doc.name),
    byteLength: doc.byteLength,
    fingerprint: doc.fingerprint,
    pageCount: doc.pageCount,
    pageSizes: pageIndexes.map((i) => [doc.pages[i].width, doc.pages[i].height]),
    pages,
  };
}

/**
 * The text of a save file.
 * @param {{ documents: import('./model.js').Doc[] }} project the PDFs that are open
 * @param {{ savedAt?: Date|string, waiting?: import('./model.js').Doc[], summary?: boolean }} [meta] `waiting` holds the
 *   measurements of PDFs that are not open now; they are written too, so nothing the user measured is dropped from the file.
 *   Without `summary` only the data is written, which reads back the same: the recovery copy needs no words for people, and
 *   working out their totals takes many times longer than the rest.
 * @returns {string}
 */
export function serialise(project, meta = {}) {
  const savedAt = new Date(meta.savedAt ?? Date.now()).toISOString();
  const waiting = meta.waiting ?? [];
  const docs = [...project.documents, ...waiting];
  const json = pretty({ format: SAVE_FORMAT, version: docs.some(hasSizes) ? SAVE_VERSION : 1, savedAt, documents: docs.map(dataOf) });

  const data = [`----- PDF MEASURE DATA START, checksum ${checksum(json)} -----`, json, END_LINE, ''];
  if (meta.summary === false) return data.join('\n');

  const head = [
    'PDF MEASURE SAVE FILE',
    '=====================',
    'This file holds the scales, routes, fittings and quick measurements traced in PDF Measure.',
    'It does not contain the drawings. To carry on later: open PDF Measure, open the same PDF files,',
    'then choose Load and pick this file (or drop it on the window). PDFs are matched by their content,',
    'so a PDF that has been renamed still matches.',
    '',
    `Saved: ${savedAt.slice(0, 16).replace('T', ' ')} UTC`,
    `PDFs: ${project.documents.length} open${waiting.length ? `, ${waiting.length} not open` : ''}`,
    '',
    'The summary is for reading only. Only the data block at the end of the file is read back, so',
    'changing the summary changes nothing. Please do not edit the data block; a checksum warns if it was changed.',
  ];
  if (waiting.length) {
    head.push('', `${waiting.length === 1 ? 'One PDF was' : `${waiting.length} PDFs were`} not open when this was saved. Their measurements are kept in this file and come back when you open them.`);
  }
  head.push('', 'SUMMARY', '-------');
  const body = [];
  for (const d of project.documents) body.push(...summaryLines(d, false), '');
  for (const d of waiting) body.push(...summaryLines(d, true), '');
  if (!docs.length) body.push('No PDFs.', '');
  const all = projectTotals({ documents: docs });
  if (all.routes) body.push(...totalLines(`Total, all PDFs in this file (${all.pages} ${all.pages === 1 ? 'page' : 'pages'}; quick measurements are not included)`, all, ''), '');
  return [...head, ...body, ...data].join('\n');
}

// ------------------------------------------------------------------ reading

const damaged = (what) => new SaveFileError('damaged', `${what} The file may be damaged or cut off. If you have an earlier copy of the save file, try that one.`);

function checkLimits(raw) {
  if (!Array.isArray(raw.documents)) throw damaged('The list of PDFs in this file is missing.');
  if (raw.documents.length > LIMITS.documents) throw new SaveFileError('too-large', `This file lists ${raw.documents.length} PDFs, which is more than PDF Measure reads (${LIMITS.documents}).`);
  let points = 0;
  for (const d of raw.documents) {
    if (!isObj(d)) throw damaged('One of the PDFs in this file is not valid.');
    if (Number.isInteger(d.pageCount) && d.pageCount > LIMITS.pages) throw new SaveFileError('too-large', `A PDF in this file claims ${d.pageCount} pages, which is more than PDF Measure reads (${LIMITS.pages}).`);
    if (!isObj(d.pages ?? {})) continue;
    for (const page of Object.values(d.pages ?? {})) {
      if (!isObj(page)) continue;
      for (const key of ['scales', 'routes', 'measures']) {
        if (Array.isArray(page[key]) && page[key].length > LIMITS.itemsPerList) throw new SaveFileError('too-large', 'A page in this file has more routes, scales or measurements than PDF Measure reads.');
      }
      if (Array.isArray(page.routes)) for (const r of page.routes) if (isObj(r) && Array.isArray(r.points)) points += r.points.length;
      if (points > LIMITS.pointsTotal) throw new SaveFileError('too-large', 'This file has more points than PDF Measure reads.');
    }
  }
}

const plainPt = (p) => (isObj(p) ? { x: p.x, y: p.y } : p);
const safeText = (v) => (typeof v === 'string' && v.length > LIMITS.stringChars ? v.slice(0, LIMITS.stringChars) : v);
/** Ids and names become keys and labels in the app; the three that mean something to JavaScript objects are refused. */
function checkReserved(page, where) {
  const ids = [];
  for (const s of page.scales) if (isObj(s)) ids.push(s.id);
  for (const r of page.routes) {
    if (!isObj(r)) continue;
    ids.push(r.id);
    if (Array.isArray(r.points)) for (const p of r.points) if (isObj(p)) ids.push(p.id);
    if (Array.isArray(r.markers)) for (const m of r.markers) if (isObj(m)) ids.push(m.id, m.pointId);
    if (isObj(r.bends)) ids.push(...Object.keys(r.bends));
  }
  if (ids.some((id) => RESERVED.has(id))) throw damaged(`${where} uses a reserved word as an id.`);
}

/** Copies only the fields the app knows, into fresh plain objects. Anything wrong is left for validateProject to report. */
function copyPage(raw, size, where) {
  const page = createPageData(size);
  if (!isObj(raw)) return page;
  page.scales = Array.isArray(raw.scales) ? raw.scales.map((s) => (isObj(s)
    ? { id: s.id, name: safeText(s.name), n: s.n, method: s.method, ref: isObj(s.ref) ? { a: plainPt(s.ref.a), b: plainPt(s.ref.b), lengthMm: s.ref.lengthMm } : null }
    : s)) : raw.scales;
  page.activeScaleId = raw.activeScaleId ?? null;
  page.routes = Array.isArray(raw.routes) ? raw.routes.map((r) => {
    if (!isObj(r)) return r;
    const bends = isObj(r.bends) ? {} : r.bends;
    if (isObj(r.bends)) for (const [k, v] of Object.entries(r.bends)) Object.defineProperty(bends, k, { value: v, enumerable: true, writable: true, configurable: true });
    return {
      id: r.id, name: safeText(r.name), color: r.color, scaleId: r.scaleId ?? null,
      points: Array.isArray(r.points) ? r.points.map((p) => (isObj(p) ? { id: p.id, x: p.x, y: p.y } : p)) : r.points,
      bends,
      markers: Array.isArray(r.markers) ? r.markers.map((m) => (isObj(m) ? { id: m.id, kind: m.kind, pointId: m.pointId, t: m.t, ...(m.branch === undefined ? {} : { branch: m.branch }), ...(m.kind === 'size' ? { dn: m.dn } : {}) } : m)) : r.markers,
    };
  }) : raw.routes;
  page.measures = Array.isArray(raw.measures) ? raw.measures.map((m) => (isObj(m) ? { id: m.id, scaleId: m.scaleId ?? null, a: plainPt(m.a), b: plainPt(m.b) } : m)) : raw.measures;
  if (Array.isArray(page.scales) && Array.isArray(page.routes)) checkReserved(page, where);
  return page;
}

function buildDoc(raw, index) {
  const where = typeof raw.name === 'string' && raw.name ? `“${oneLine(raw.name).slice(0, 60)}”` : `PDF ${index + 1}`;
  if (!Number.isInteger(raw.pageCount) || raw.pageCount < 0) throw damaged(`${where} has no valid page count.`);
  if (!Array.isArray(raw.pageSizes) || raw.pageSizes.length !== raw.pageCount) throw damaged(`${where} has no valid list of page sizes.`);
  const sizes = raw.pageSizes.map((s) => (Array.isArray(s) && s.length === 2 && s.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0) ? { width: s[0], height: s[1] } : null));
  if (sizes.includes(null)) throw damaged(`${where} has an invalid page size.`);
  const pages = {};
  sizes.forEach((size, i) => { pages[i] = createPageData(size); });
  const rawPages = isObj(raw.pages) ? raw.pages : {};
  for (const key of Object.keys(rawPages)) {
    if (!/^\d+$/.test(key) || Number(key) >= sizes.length) throw damaged(`${where} has measurements on page ${oneLine(key).slice(0, 12)}, which does not exist.`);
    pages[key] = copyPage(rawPages[key], sizes[Number(key)], `${where} page ${Number(key) + 1}`);
  }
  return {
    id: createId('d'),
    name: safeText(typeof raw.name === 'string' ? baseName(raw.name) : raw.name),
    byteLength: raw.byteLength,
    fingerprint: raw.fingerprint,
    pageCount: raw.pageCount,
    pages,
  };
}

function lineOfError(err, startLine, lines) {
  const m = /position (\d+)/.exec(String(err?.message));
  if (!m) return null;
  const pos = Number(m[1]);
  let seen = 0;
  for (let i = 0; i < lines.length; i++) {
    seen += lines[i].length + 1;
    if (pos < seen) return startLine + i + 1;
  }
  return null;
}

/**
 * Reads a save file. Tolerates a byte order mark, CRLF line ends, trailing spaces and a changed summary.
 * @param {string} text
 * @returns {{ documents: import('./model.js').Doc[], savedAt: string|null, checksumOk: boolean, warnings: string[] }}
 *   `documents` are valid and carry fresh ids. A checksum that does not match is a warning, not an error.
 * @throws {SaveFileError} with a message ready to show
 */
export function parse(text) {
  if (typeof text !== 'string') throw new SaveFileError('not-save-file', 'This is not a PDF Measure save file.');
  if (text.length > LIMITS.textChars) throw new SaveFileError('too-large', 'This file is too large to be a PDF Measure save file.');
  const lines = text.replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const start = lines.findIndex((l) => START_RE.test(l.trim()));
  if (start < 0) {
    if (text.startsWith('%PDF')) throw new SaveFileError('not-save-file', 'This is a PDF drawing, not a save file. Use Open PDFs for drawings, and Load for save files.');
    if (/^\s*ISOMETRIC GEN SHEET/.test(text) || /^\s*\{\s*"format"\s*:\s*"isometric-gen"/.test(text)) {
      throw new SaveFileError('not-save-file', 'This is a sheet of Isometric gen. Press Isometric gen, then Load it there.');
    }
    if (/^\s*\{/.test(text) && /"format"\s*:\s*"/.test(text) && !/"format"\s*:\s*"pdf-measure"/.test(text)) {
      throw new SaveFileError('not-save-file', 'This file is not from PDF Measure. Choose a file saved by PDF Measure (its name ends in .pdf-measure.txt).');
    }
    if (/^\s*PDF MEASURE SAVE FILE/.test(text)) throw damaged('The data section of this save file is missing.');
    throw new SaveFileError('not-save-file', 'This is not a PDF Measure save file. Choose a file saved by PDF Measure (its name ends in .pdf-measure.txt).');
  }
  const expected = START_RE.exec(lines[start].trim())[1];
  let end = lines.findIndex((l, i) => i > start && l.trim() === END_LINE);
  if (end < 0) end = lines.length;
  const block = lines.slice(start + 1, end);
  const json = normaliseBlock(block);
  if (!json) throw damaged('The data section of this save file is empty.');

  let raw;
  try {
    raw = JSON.parse(json);
  } catch (err) {
    const at = lineOfError(err, start + 1, block);
    throw damaged(`The data section could not be read${at ? ` (a problem near line ${at})` : ''}.${end === lines.length ? ' The end of the file is missing.' : ''}`);
  }
  if (!isObj(raw) || raw.format !== SAVE_FORMAT) throw new SaveFileError('not-save-file', 'This file is not from PDF Measure. Choose a file saved by PDF Measure (its name ends in .pdf-measure.txt).');
  if (!Number.isInteger(raw.version) || raw.version < 1) throw damaged('The version of this save file is not valid.');
  if (raw.version > SAVE_VERSION) {
    throw new SaveFileError('newer-version', `This save file was made by a newer version of PDF Measure (file version ${raw.version}; this one reads version ${SAVE_VERSION}). Reload this page to get the latest version, then try again. Nothing was changed.`);
  }
  checkLimits(raw);

  const documents = raw.documents.map(buildDoc);
  const checked = validateProject({ documents });
  if (!checked.ok) {
    const more = checked.errors.length > 1 ? ` (and ${checked.errors.length - 1} more problems)` : '';
    throw damaged(`${oneLine(checked.errors[0])}${more}.`);
  }
  const seen = new Set();
  for (const d of documents) {
    if (seen.has(d.fingerprint)) throw damaged(`The same PDF (\u201c${oneLine(d.name).slice(0, 60)}\u201d) is listed twice, so it is not clear which measurements belong to it.`);
    seen.add(d.fingerprint);
  }
  const checksumOk = checksum(json) === expected;
  const warnings = checksumOk ? [] : ['The file has been changed since PDF Measure saved it, or it is damaged. Its data looks valid, so it was loaded. Check your routes before you rely on them.'];
  return { documents, savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : null, checksumOk, warnings };
}

// ------------------------------------------------------------------ matching

/**
 * How the PDFs in a save file line up with the PDFs that are open (or otherwise held, such as measurements waiting for a PDF).
 * Fingerprint first, so a renamed PDF still matches; then the same name with a different fingerprint, which is a changed drawing.
 * An open PDF is used for at most one saved PDF.
 * @param {import('./model.js').Doc[]} savedDocs
 * @param {import('./model.js').Doc[]} openDocs
 * @returns {Array<{ saved: any, kind: 'same'|'changed'|'missing', open: any|null, renamed: boolean,
 *                   pageCountDiffers: boolean, sizeDiffers: number[] }>}
 *   `sizeDiffers` lists the pages (from 0) whose size is not the same sheet size.
 */
export function match(savedDocs, openDocs) {
  const taken = new Set();
  const found = new Map();
  savedDocs.forEach((saved, i) => {
    const open = openDocs.find((d) => !taken.has(d) && d.fingerprint === saved.fingerprint);
    if (open) { taken.add(open); found.set(i, { kind: 'same', open }); }
  });
  savedDocs.forEach((saved, i) => {
    if (found.has(i)) return;
    const name = baseName(saved.name).toLowerCase();
    const open = openDocs.find((d) => !taken.has(d) && baseName(d.name).toLowerCase() === name);
    if (open) { taken.add(open); found.set(i, { kind: 'changed', open }); }
  });
  return savedDocs.map((saved, i) => {
    const { kind = 'missing', open = null } = found.get(i) ?? {};
    const sizeDiffers = [];
    let pageCountDiffers = false;
    if (open) {
      pageCountDiffers = open.pageCount !== saved.pageCount;
      for (let p = 0; p < Math.min(open.pageCount, saved.pageCount); p++) {
        if (comparePageSize(saved.pages[p], open.pages[p]).kind !== 'same') sizeDiffers.push(p);
      }
    }
    return { saved, kind, open, renamed: !!open && kind === 'same' && baseName(open.name) !== baseName(saved.name), pageCountDiffers, sizeDiffers };
  });
}

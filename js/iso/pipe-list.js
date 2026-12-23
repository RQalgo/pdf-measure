// The pipe list: one row per pipe between two fittings, in flow order, as CSV (docs/ISOMETRIC.md section 1). PDF Measure
// writes it (core/pipe-rows.js), Isometric gen reads and writes it, and a person can type it in Excel. Pure: no DOM.

import { DN_TYPED_MAX, nearestDn } from '../core/dn-sizes.js';
import { plainMetres, rowsToCsv } from '../core/results.js';

/**
 * @typedef {'N'|'NE'|'E'|'SE'|'S'|'SW'|'W'|'NW'|'Up'|'Down'} Direction
 * @typedef {''|'Tee'|'Tee (straight)'|'Tee (branch)'|'Elbow 90'|'Elbow 45'|'None'|'Pump'|'Tank'|'Fitting'} End
 * @typedef {{ line?: number, no: number|null, floor: string, route: string, direction: Direction, length: number|null,
 *   dn: number|null, end: End, branch: Direction|'', from: number|''|'Pump'|'Tank'|'Start' }} PipeRow
 *   `length` is in metres, null when blank. `from` blank: the pipe follows the row above. `line` is the row of the file
 *   as Excel counts it (the header is row 1); only rows that were read have it.
 * @typedef {'90'|'45'|'tee-straight'|'tee-branch'|null} EndKind  what the end of a pipe counts
 */

export const COLUMNS = ['No.', 'Floor', 'Route', 'Direction', 'Length (m)', 'DN', 'End', 'Branch', 'From'];
const KEYS = ['no', 'floor', 'route', 'direction', 'length', 'dn', 'end', 'branch', 'from'];

/** The eight directions on the sheet, clockwise from N, then the two vertical ones. */
export const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'Up', 'Down'];
export const OPPOSITE = { N: 'S', NE: 'SW', E: 'W', SE: 'NW', S: 'N', SW: 'NE', W: 'E', NW: 'SE', Up: 'Down', Down: 'Up' };
/** The most a length of one pipe, and a floor level either way, can be, in metres. */
export const MAX_METRES = 10000;
export const ENDS = ['Tee', 'Tee (straight)', 'Tee (branch)', 'Elbow 90', 'Elbow 45', 'None', 'Pump', 'Tank', 'Fitting'];
const STARTS = ['Pump', 'Tank', 'Start'];

/** A value without case, spaces, degree signs, brackets, dots and hyphens: "Elbow 90°" is "elbow90". */
const loose = (text) => String(text).toLowerCase().replace(/[\s°().\-]/g, '');

const DIRECTION_WORDS = new Map(DIRECTIONS.map((d) => [loose(d), d]));
['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'].forEach((word, i) => DIRECTION_WORDS.set(word, DIRECTIONS[i]));
const END_WORDS = new Map(ENDS.map((e) => [loose(e), e]));
END_WORDS.set('90elbow', 'Elbow 90').set('45elbow', 'Elbow 45');
const START_WORDS = new Map(STARTS.map((s) => [loose(s), s]));

// ------------------------------------------------------------------ what an end counts

/** The angle between two directions in degrees: 0, 45, 90, 135 or 180. */
export function turnBetween(a, b) {
  if (a === b) return 0;
  const i = DIRECTIONS.indexOf(a);
  const k = DIRECTIONS.indexOf(b);
  if (i < 8 && k < 8) return Math.min(Math.abs(i - k), 8 - Math.abs(i - k)) * 45;
  return i >= 8 && k >= 8 ? 180 : 90;
}

/** The elbow that a change of direction of this angle is, if any. */
export const elbowFor = (angle) => (angle === 45 ? '45' : angle === 90 || angle === 135 ? '90' : null);

/**
 * What a plain `Tee` means. With a next pipe in the same path it is straight when that pipe goes on in the same
 * direction. At the end of a path it is straight when a pipe that leaves it by From goes on, or when none leaves.
 * @param {Direction} direction of the pipe that ends at the tee @param {Direction|null} next @param {Direction[]} leaving
 * @returns {'straight'|'branch'}
 */
export function plainTee(direction, next, leaving) {
  const straight = next ? next === direction : !leaving.length || leaving.includes(direction);
  return straight ? 'straight' : 'branch';
}

/** The next pipe of the same path and the pipes leaving each row's end by From, for every row. */
function neighbours(rows) {
  const leaving = new Map();
  for (const row of rows) {
    if (typeof row.from !== 'number') continue;
    if (!leaving.has(row.from)) leaving.set(row.from, []);
    leaving.get(row.from).push(row.direction);
  }
  return rows.map((row, i) => ({ next: rows[i + 1]?.from === '' ? rows[i + 1].direction : null, leaving: leaving.get(row.no) ?? [] }));
}

/** How the pipe goes on, in words. */
const goesOn = (angle) => (angle === 0 ? 'the pipe goes straight on' : angle === 180 ? 'the pipe doubles back' : `the pipe turns ${angle}\u00b0`);

/** The words of a mark: what End says, what the directions say, and what is counted. */
const disagreement = (end, but, counted) => `End says ${end}, but ${but}. ${counted}, the drawing follows the directions.`;

/**
 * What one row's end counts. `mark` says how End and the directions disagree, or is null; `back` is true where a blank
 * End meets a pipe that doubles back.
 */
function judge({ direction, end }, { next, leaving }) {
  const angle = next ? turnBetween(direction, next) : null;
  const elbow = elbowFor(angle);
  if (end === '') return { kind: elbow, mark: null, back: angle === 180 };
  if (end.startsWith('Tee')) {
    const plain = plainTee(direction, next, leaving);
    const kind = end === 'Tee' ? plain : end === 'Tee (straight)' ? 'straight' : 'branch';
    const differs = end !== 'Tee' && (next !== null || leaving.length > 0) && kind !== plain;
    return { kind: `tee-${kind}`, mark: differs ? disagreement(end, `the directions make it a ${plain} tee`, `A ${kind} tee is counted`) : null };
  }
  if (end === 'Elbow 90' || end === 'Elbow 45') {
    const kind = end.slice(-2);
    return { kind, mark: angle !== null && elbow !== kind ? disagreement(end, goesOn(angle), 'The elbow is counted') : null };
  }
  // `None` is how a turn that counts nothing is written; a pump, tank or other fitting on a turn counts none either.
  return { kind: null, mark: end !== 'None' && angle ? disagreement(end, goesOn(angle), 'No elbow is counted') : null };
}

/** What is wrong with a row's Branch, to follow "Row 4 ", or null. */
function branchMark({ direction, end, branch }, near) {
  if (!branch) return null;
  if (!end.startsWith('Tee')) return 'has a Branch but no Tee, so no tee is counted.';
  if (branch === near.next) return `has Branch ${branch}, the way the next pipe goes. Is the Branch right?`;
  // Straight on from a branch tee is open; from a straight tee it is the pipe itself, unless a pipe goes on that way by From.
  const alongAhead = branch === direction && !near.leaving.includes(branch) && judge({ direction, end }, near).kind === 'tee-straight';
  const along = alongAhead || (turnBetween(branch, direction) === 180);
  return along ? `has Branch ${branch}, which lies along the pipe itself. Is the Branch right?` : null;
}

/**
 * What the end of every row counts, in the order of the rows. End decides; a blank End follows from the directions.
 * @param {PipeRow[]} rows @returns {EndKind[]}
 */
export function endKinds(rows) {
  const near = neighbours(rows);
  return rows.map((row, i) => judge(row, near[i]).kind);
}

/** How the End and the directions of each row disagree, in words, or null. @param {PipeRow[]} rows */
export function endMarks(rows) {
  const near = neighbours(rows);
  return rows.map((row, i) => judge(row, near[i]).mark);
}

// ------------------------------------------------------------------ writing

/** The list as CSV text: the header, then one line per row, lengths with two decimals. @param {PipeRow[]} rows */
export function writePipeList(rows) {
  return rowsToCsv([COLUMNS, ...rows.map((r) => [
    String(r.no ?? ''), { text: r.floor.trim() }, { text: r.route.trim() }, r.direction, r.length === null ? '' : plainMetres(r.length),
    String(r.dn ?? ''), r.end, r.branch, String(r.from),
  ])]);
}

// ------------------------------------------------------------------ reading

/**
 * The text of a file's bytes: UTF-8 with or without a byte order mark, UTF-16 with one, else windows-1252, which is
 * how Excel saves a plain CSV.
 * @param {Uint8Array|ArrayBuffer} bytes
 */
export function decodeText(bytes) {
  const b = new Uint8Array(bytes);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('windows-1252').decode(b);
  }
}

/**
 * The records of delimited text. A field that starts with a quote runs to the closing quote; "" in it is one quote.
 * A lone quote (a ditto mark, a remark) would silently take in the rows after it, so what gives it away is reported as
 * `error`: a quote that is never closed, text after a closing quote, or a tab inside a quoted cell of tab-separated text.
 * @returns {{ all: string[][], error: string|null }}
 */
function records(text, delimiter) {
  const out = [];
  let record = [];
  let field = '';
  let quoted = false;
  let opened = 0; // the record the last quote opened in
  let error = null;
  const wrong = (what) => { error ??= `Row ${opened + 1}: ${what} Is there a quotation mark on its own, like a ditto mark?`; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') {
        field += c;
        if (c === '\t' && delimiter === '\t') wrong('a quoted cell has a tab in it.');
      } else if (text[i + 1] === '"') field += text[i++];
      else {
        quoted = false;
        const next = text[i + 1];
        if (next !== undefined && next !== delimiter && next !== '\n' && next !== '\r') wrong('there is text after a closing quotation mark.');
      }
    } else if (c === '"' && field === '') {
      quoted = true;
      opened = out.length;
    }
    else if (c === delimiter) {
      record.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      out.push([...record, field]);
      record = [];
      field = '';
    } else field += c;
  }
  if (quoted) wrong('a quotation mark is opened and never closed.');
  if (field !== '' || record.length || quoted) out.push([...record, field]);
  return { all: out, error };
}

const HEADER_NAMES = new Map([['no', 'no'], ['number', 'no'], ...KEYS.slice(1).map((k) => [k, k]), ['lengthm', 'length']]);

/** Which column a header cell names, or null. "Length (m)" is Length; a length in another unit is not. */
const columnOf = (cell) => HEADER_NAMES.get(String(cell).toLowerCase().replace(/\(\s*m\s*\)/, '').replace(/[\s.]/g, '')) ?? null;

const isBlank = (record) => record.every((c) => c.trim() === '');

/** True when score `a` is higher than `b`, compared place by place. */
function beats(a, b) {
  const i = a.findIndex((v, k) => v !== b[k]);
  return i >= 0 && a[i] > b[i];
}

/** The records cut with the delimiter that fits best: most header names, then most rows with a direction in its place. */
function cut(text) {
  let best = null;
  for (const delimiter of [',', ';', '\t']) {
    const { all, error } = records(text, delimiter);
    const first = all.find((r) => !isBlank(r)) ?? [];
    const score = [
      first.filter(columnOf).length,
      all.slice(0, 20).filter((r) => DIRECTION_WORDS.has(loose(r[3] ?? ''))).length,
      first.length,
    ];
    if (!best || beats(score, best.score)) best = { all, error, score, delimiter };
  }
  return best;
}

/** An export of the two tables that came before the pipe list. */
function isOldExport(header) {
  const names = header.map(loose);
  return names.includes('fittingatitsend') || (names.includes('runs') && names.includes('scale1:n'));
}

/**
 * Where each column is. With no known header name in the first row it is data, and the standard order is assumed.
 * @returns {{ header: boolean, at: Record<string, number>, errors: string[], notes: string[] }}
 */
function columns(first) {
  const header = first.some(columnOf) && !DIRECTION_WORDS.has(loose(first[3] ?? ''));
  if (!header) return { header, at: Object.fromEntries(KEYS.map((k, i) => [k, i])), errors: [], notes: [] };
  const at = {};
  const notes = [];
  first.forEach((cell, i) => {
    const key = columnOf(cell);
    if (key && !(key in at)) at[key] = i;
    else if (cell.trim()) notes.push(`Column \u201c${cell.trim()}\u201d is ignored.`);
  });
  const errors = ['direction', 'length'].filter((k) => !(k in at))
    .map((k) => `There is no ${k === 'direction' ? 'Direction' : 'Length (m)'} column.`);
  return { header, at, errors, notes };
}

/** A name as it was before the CSV writer guarded it against being run as a formula: one apostrophe less. */
const unguard = (text) => text.replace(/^'(?='*[=+\-@])/, '');

/** Metres, 0 or more; null when blank. @returns {{ value: number|null }|{ error: string }} */
function readLength(text) {
  if (!text) return { value: null };
  const number = text.replace(/\s*(m|metres?|meters?)$/i, '');
  if (/^(\d+(\.\d*)?|\.\d+)$/.test(number)) {
    return Number(number) <= MAX_METRES ? { value: Number(number) } : { error: `Length \u201c${text}\u201d is over ${MAX_METRES} m.` };
  }
  if (/^-/.test(number)) return { error: `Length \u201c${text}\u201d is negative.` };
  return { error: `Length \u201c${text}\u201d is not a length in metres. Write it like 3.2, with a dot for decimals.` };
}

/** A standard size, rounded with a note when it is not one; null when blank. */
function readDn(text) {
  if (!text) return { value: null };
  const number = text.replace(/^dn\s*/i, '');
  const n = /^\d+(\.0+)?$/.test(number) ? Number(number) : NaN;
  // Sizes above what the DN field takes can only come from a save file; they are kept as they are.
  const value = n > DN_TYPED_MAX && n <= 2400 ? n : nearestDn(n);
  if (value === null) return { error: `DN \u201c${text}\u201d is not a pipe size. Write it like 100.` };
  return { value, note: value === n ? null : `DN ${n} is not a standard size, so it is read as ${value}.` };
}

/** One of a column's words, or blank. */
function readWord(text, words, column, example) {
  if (!text) return { value: '' };
  const value = words.get(loose(text));
  return value ? { value } : { error: `${column} \u201c${text}\u201d is not known. Write ${example}.` };
}

function readFrom(text) {
  if (!text) return { value: '' };
  if (/^\d+(\.0+)?$/.test(text)) return { value: Number(text) };
  return readWord(text, START_WORDS, 'From', 'a row number, Pump, Tank or Start');
}

/** One record as a row, with what is wrong with it. */
function readRow(record, at, line) {
  const cell = (key) => (record[at[key]] ?? '').trim();
  const errors = [];
  const notes = [];
  const take = (result) => {
    if (result.error) errors.push(`Row ${line}: ${result.error}`);
    if (result.note) notes.push(`Row ${line}: ${result.note}`);
    return result.value;
  };
  const row = {
    line,
    no: /^\d+(\.0+)?$/.test(cell('no')) ? Number(cell('no')) : null,
    floor: unguard(cell('floor')),
    route: unguard(cell('route')),
    direction: take(cell('direction') ? readWord(cell('direction'), DIRECTION_WORDS, 'Direction', 'N, NE, E, SE, S, SW, W, NW, Up or Down')
      : { error: 'Direction is blank.' }),
    length: take(readLength(cell('length'))),
    dn: take(readDn(cell('dn'))),
    end: take(readWord(cell('end'), END_WORDS, 'End', 'Tee, Elbow 90, Elbow 45, None, Pump, Tank or Fitting')),
    branch: take(readWord(cell('branch'), DIRECTION_WORDS, 'Branch', 'a direction, like N or Up')),
    from: take(readFrom(cell('from'))),
  };
  return { row, errors, notes };
}

/**
 * Read a pipe list: CSV text, or rows pasted from Excel. When a row can't be read nothing is loaded: `rows` is empty and
 * `errors` names every such row. `marks` are rows whose End and directions disagree; they never stop an import.
 * `notes` are things to tell the person.
 * @param {string} input
 * @returns {{ rows: PipeRow[], errors: string[], marks: { line: number, text: string }[], notes: string[] }}
 */
export function readPipeList(input) {
  const refuse = (errors) => ({ rows: [], errors, marks: [], notes: [] });
  const { all, error, delimiter } = cut(String(input).replace(/^\uFEFF/, ''));
  if (error) return refuse([error]);
  const start = all.findIndex((r) => !isBlank(r));
  if (start < 0) return refuse(['There are no rows.']);
  if (isOldExport(all[start])) return refuse(['This is an export from before the pipe list. Export it again from PDF Measure.']);
  const { header, at, errors, notes } = columns(all[start]);
  if (errors.length) return refuse(errors);
  if (header) {
    const without = { from: 'every row follows the row above', end: 'elbows follow from the directions and no tees are counted', floor: 'the rows have no floor' };
    for (const [key, so] of Object.entries(without)) {
      if (!(key in at)) notes.push(`There is no ${key[0].toUpperCase()}${key.slice(1)} column, so ${so}.`);
    }
  }

  const rows = [];
  for (let i = header ? start + 1 : start; i < all.length; i++) {
    if (isBlank(all[i])) continue;
    const read = readRow(all[i], at, i + 1);
    rows.push(read.row);
    // A cell too many shifts the ones after it, so whatever else seems wrong with such a row is beside the point.
    // Without a header, a comma in a number can push a blank cell past the last column; only pasted rows (tabs) carry
    // blank cells beyond it without harm.
    const extra = header ? all[i].length > all[start].length
      : all[i].length > COLUMNS.length && (delimiter !== '\t' || !isBlank(all[i].slice(COLUMNS.length)));
    if (extra) errors.push(`Row ${i + 1} has more cells than ${header ? 'the header' : 'there are columns'}. Is there a comma in a number or name?`);
    else errors.push(...read.errors);
    notes.push(...read.notes);
  }
  if (!rows.length) return refuse(['There are no rows.']);
  if (rows[0].from === '') rows[0].from = 'Start';

  const numbered = new Map();
  for (const row of rows) {
    if (row.no === null) continue;
    if (!numbered.has(row.no)) numbered.set(row.no, []);
    numbered.get(row.no).push(row);
  }
  for (const row of rows) {
    if (typeof row.from !== 'number') continue;
    const named = numbered.get(row.from) ?? [];
    if (named.length > 1) errors.push(`Row ${row.line}: From is ${row.from}, but more than one row has that number.`);
    // A named row whose End could not be read is already listed.
    else if (!named.length || named[0].line >= row.line || (named[0].end !== undefined && !named[0].end.startsWith('Tee'))) {
      errors.push(`Row ${row.line}: From is ${row.from}, but no earlier row with that number ends at a tee.`);
    }
  }

  const marks = [];
  if (!errors.length) {
    const near = neighbours(rows);
    rows.forEach((row, i) => {
      const { mark, back } = judge(row, near[i]);
      if (back) errors.push(`Row ${row.line}: the next pipe doubles back on this one. Change its direction, or write the End.`);
      const say = (text) => marks.push({ line: row.line, text });
      if (mark) say(`Row ${row.line}: ${mark}`);
      const branch = branchMark(row, near[i]);
      if (branch) say(`Row ${row.line} ${branch}`);
      const above = rows[i - 1]?.route;
      if (row.from === '' && row.route && above && row.route !== above) say(`Row ${row.line} follows ${above} but is ${row.route}. Is its From missing?`);
    });
  }
  return errors.length ? refuse(errors) : { rows, errors, marks, notes };
}

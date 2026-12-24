// The sheet file of Isometric gen: writing a state and reading it back. Pure, no browser needed.
//
// Shaped as PDF Measure's save file (core/project.js): a few readable lines for people on top, which are not read back,
// then one marked data block of JSON with the whole state. Only typed values are in the state, so nothing that is worked
// out from others (automatic riser lengths, derived levels) is written. Reading trusts nothing: the file is taken whole or
// refused whole.

import { oneLine, pretty } from '../core/project.js';
import { brokenRule, LABEL_KEY } from './invariants.js';
import { MAX_SQUARES } from './model-hand.js';
import { DIRECTIONS, ENDS, MAX_METRES, readPipeList } from './pipe-list.js';
import { PUMPS_MOST, SET_JOINS, SHAPES, SIZE_LEAST, SIZE_MOST, TANK_JOINS } from './ends.js';

const FORMAT = 'isometric-gen';
/**
 * 2: a route can say which default name its name was made from; the title block has Project, Date and Drawn by; a tank
 * has its own shape and size, and a pump can be a set of pumps. Files of version 1, and earlier ones of 2, are read as
 * they are.
 */
const VERSION = 2;
const HEADING = 'ISOMETRIC GEN SHEET';
const START_LINE = '----- ISOMETRIC GEN DATA START -----';
const END_LINE = '----- ISOMETRIC GEN DATA END -----';

/** Limits that keep a damaged or hostile file from using up the browser. */
export const LIMITS = { textChars: 30_000_000, floors: 500, pieces: 5_000, pipes: 20_000, notes: 20_000, stringChars: 100_000 };

/** A sheet file that cannot be used; the message is ready to show. */
export class SheetFileError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SheetFileError';
  }
}

/** `<title>.isometric.txt` and the other names of what is saved: the title as a file name. */
export const fileStem = (title) => String(title).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 80) || 'isometric';
export const sheetFileName = (title) => `${fileStem(title)}.isometric.txt`;

// ------------------------------------------------------------------ the shape of a state

const fail = (what) => { throw new SheetFileError(`This sheet file can\u2019t be used: ${what}. Nothing was changed.`); };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A check takes a value and the name of where it is, and gives a fresh copy of it or fails. */
const check = (test, what) => (value, where) => (test(value) ? value : fail(`${where} is not ${what}`));
const text = check((v) => typeof v === 'string' && v.length <= LIMITS.stringChars, 'a text');
const yesNo = check((v) => typeof v === 'boolean', 'yes or no');
const whole = (least, most) => check((v) => Number.isInteger(v) && v >= least && v <= most, 'a whole number in range');
const oneOf = (words) => check((v) => words.includes(v), 'one of the known words');
const number = (least, most) => check((v) => typeof v === 'number' && v >= least && v <= most, 'a number in range');
const id = (letter) => {
  const pattern = new RegExp(`^${letter}[1-9]\\d{0,14}$`);
  return check((v) => typeof v === 'string' && pattern.test(v), 'an id');
};
const orNull = (of) => (value, where) => (value === null ? null : of(value, where));
const list = (of, most) => (value, where) => {
  if (!Array.isArray(value)) fail(`${where} is not a list`);
  if (value.length > most) fail(`${where} is longer than Isometric gen reads (${most})`);
  return value.map((item) => of(item, where));
};
/** An object with these fields and no others; those named in `optional` may be left out. */
const record = (fields, optional = []) => {
  const run = (value, where) => {
    if (!isObj(value)) fail(`${where} is missing or damaged`);
    const unknown = Object.keys(value).find((key) => !Object.hasOwn(fields, key));
    if (unknown !== undefined) fail(`${where} holds \u201c${oneLine(unknown).slice(0, 40)}\u201d, which is not known`);
    const out = {};
    for (const [key, of] of Object.entries(fields)) {
      if (Object.hasOwn(value, key)) out[key] = of(value[key], `${where}, ${key}`);
      else if (!optional.includes(key)) fail(`${where} has no \u201c${key}\u201d`);
    }
    return out;
  };
  run.fields = Object.keys(fields);
  return run;
};
/** An object whose keys are of one pattern, each with a value of one kind. */
const keyed = (pattern, of, most) => (value, where) => {
  if (!isObj(value)) fail(`${where} is missing or damaged`);
  const entries = Object.entries(value);
  if (entries.length > most) fail(`${where} is longer than Isometric gen reads (${most})`);
  return Object.fromEntries(entries.map(([key, item]) => (pattern.test(key) ? [key, of(item, where)] : fail(`${where} has a key that is not known`))));
};

const FAR = 1e9;
const coordinate = number(-FAR, FAR);
const pairOf = (of) => (value, where) => (Array.isArray(value) && value.length === 2 ? value.map((v) => of(v, where)) : fail(`${where} is not a point`));
const pair = pairOf(coordinate);
/** A lattice point; a drawing is nowhere near this wide, and one that was would take all the browser's memory. */
const latticePoint = pairOf(whole(-1e5, 1e5));

const direction = oneOf(DIRECTIONS);
const end = oneOf(['', ...ENDS]);
const place = record({ pipe: id('p'), at: oneOf(['start', 'end']) });

const size = whole(SIZE_LEAST, SIZE_MOST);
const TANK = record({ shape: oneOf(SHAPES), length: size, width: size, height: size, join: oneOf(TANK_JOINS) });
const SET = record({ pumps: whole(2, PUMPS_MOST), join: oneOf(SET_JOINS) });
const PIPE = record({
  id: id('p'), direction, length: orNull(number(0, MAX_METRES)), dn: orNull(number(10, 2400)), end, branch: oneOf(['', ...DIRECTIONS]),
  squares: orNull(number(1e-6, MAX_SQUARES)), wasEnd: end, half: yesNo, over: number(-1e5, 1e5), guess: id('p'), tank: TANK, set: SET,
}, ['wasEnd', 'half', 'over', 'guess', 'tank', 'set']);
const PIECE = record({
  id: id('r'), kind: oneOf(['route', 'riser']), name: text, floor: orNull(id('f')), source: text, start: oneOf(['Start', 'Pump', 'Tank']),
  from: orNull(record({ pipe: id('p') })), pipes: list(PIPE, LIMITS.pipes), startBefore: oneOf(['Pump', 'Tank']), madeFor: id('r'),
  startFitting: yesNo, auto: text, copy: whole(2, 1e6), startTank: TANK, startSet: SET,
}, ['startBefore', 'madeFor', 'startFitting', 'auto', 'copy', 'startTank', 'startSet']);
const FLOOR = record({ id: id('f'), name: text, ffl: orNull(number(-MAX_METRES, MAX_METRES)) });
const SETTINGS = record({
  title: text, footer: text, project: text, date: text, drawnBy: text, detailed: yesNo, showFloor: yesNo, showDn: yesNo,
  showRisers: yesNo, showFlow: yesNo,
}, ['project', 'date', 'drawnBy']);
const PLACED = record({ square: number(1e-4, 1000), origin: pair, roots: keyed(/^r[1-9]\d*$/, latticePoint, LIMITS.pieces) });
const NOTE = record({ text, piece: orNull(id('r')) });
const STATE = record({
  floors: list(FLOOR, LIMITS.floors), pieces: list(PIECE, LIMITS.pieces), settings: SETTINGS, placed: orNull(PLACED),
  notes: list(NOTE, LIMITS.notes), nextId: whole(1, 1e12),
  hidden: list(check((v) => typeof v === 'string' && /^(none|[fr][1-9]\d*)$/.test(v), 'an id'), LIMITS.floors + LIMITS.pieces),
  path: orNull(record({ from: place, to: place })), labels: keyed(LABEL_KEY, pair, 3 * LIMITS.pipes),
});

/** The fields a sheet file knows, by what holds them. */
export const FIELDS = {
  state: STATE.fields, floor: FLOOR.fields, piece: PIECE.fields, pipe: PIPE.fields, settings: SETTINGS.fields,
  placed: PLACED.fields, note: NOTE.fields, place: place.fields,
};

/** A key that the reader would refuse. A file is never written with one: it could not be loaded again. */
function unknownKey(state) {
  const groups = [
    ['state', [state]], ['floor', state.floors], ['piece', state.pieces], ['pipe', state.pieces.flatMap((p) => p.pipes)],
    ['settings', [state.settings]], ['placed', state.placed ? [state.placed] : []], ['note', state.notes],
    ['place', state.path ? [state.path.from, state.path.to] : []],
  ];
  for (const [kind, things] of groups) {
    for (const thing of things) {
      const key = Object.keys(thing).find((k) => thing[k] !== undefined && !FIELDS[kind].includes(k));
      if (key !== undefined) return `${kind}.${key}`;
    }
  }
  return null;
}

// ------------------------------------------------------------------ writing

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The text of a sheet file. It is read back before it is given out, so a file that can't be loaded is never written.
 * @param {import('./model-base.js').State} state
 * @param {{ savedAt?: Date|string }} [meta]
 * @returns {string}
 * @throws {SheetFileError} when the sheet holds something that the file can't
 */
export function writeSheet(state, { savedAt } = {}) {
  const unknown = unknownKey(state);
  if (unknown) throw new Error(`The sheet file has no place for ${unknown}`);
  const when = new Date(savedAt ?? Date.now()).toISOString();
  const json = pretty({ format: FORMAT, version: VERSION, savedAt: when, state });
  const of = (kind) => state.pieces.filter((p) => p.kind === kind);
  const text = [
    HEADING,
    '='.repeat(HEADING.length),
    'This file holds one sheet of Isometric gen: its floors, routes and risers, and how it is drawn.',
    'To carry on later: open Isometric gen and choose Load, or drop this file on the page.',
    '',
    `Saved: ${when.slice(0, 16).replace('T', ' ')} UTC`,
    `Title: ${oneLine(state.settings.title) || '(none)'}`,
    `${count(state.floors.length, 'floor')}, ${count(of('route').length, 'route')}, ${count(of('riser').length, 'riser')}`,
    ...of('route').map((p) => `  ${oneLine(p.name).slice(0, 80)}`),
    '',
    'These lines are for reading only. Only the data block below is read back.',
    START_LINE,
    json,
    END_LINE,
    '',
  ].join('\n');
  try {
    readSheet(text);
  } catch (err) {
    const why = err.message.replace(/^This sheet file can\u2019t be used: /, '').replace(/ Nothing was changed\.$/, '');
    throw new SheetFileError(`It would not load again: ${why}`);
  }
  return text;
}

// ------------------------------------------------------------------ reading

/**
 * What kind of file a text is, by what is in it.
 * @param {string} content @returns {'sheet'|'pdf'|'pdf-measure'|'workbook'|'csv'|'other'}
 */
export function kindOfFile(content) {
  const head = content.slice(0, 4000).replace(/^\uFEFF/, '').trimStart();
  if (head.startsWith('%PDF')) return 'pdf';
  if (head.startsWith('PK\u0003\u0004')) return 'workbook';
  if (head.startsWith(HEADING) || head.startsWith(START_LINE) || /^\{\s*"format"\s*:\s*"isometric-gen"/.test(head)) return 'sheet';
  if (head.startsWith('PDF MEASURE SAVE FILE') || /^\{\s*"format"\s*:\s*"pdf-measure"/.test(head)) return 'pdf-measure';
  if (content.length <= LIMITS.textChars && !readPipeList(content).errors.length) return 'csv';
  return 'other';
}

const ELSEWHERE = {
  pdf: 'This is a PDF drawing. Open it in PDF Measure, then press Isometric gen there.',
  'pdf-measure': 'This is a PDF Measure save file. Load it in PDF Measure, then press Isometric gen there.',
  workbook: 'This is an Excel workbook, not a sheet file. Use Load list for a pipe list.',
  csv: 'This is a pipe list (CSV). Use Load list for it.',
  other: 'This is not a sheet of Isometric gen. Choose a file saved here (its name ends in .isometric.txt).',
};

/** The JSON of the file: between the marks, or the whole file when there are none. */
function dataBlock(content) {
  const lines = content.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const start = lines.findIndex((l) => l.trimEnd() === START_LINE);
  if (start < 0) return content.replace(/^\uFEFF/, '');
  const stop = lines.findIndex((l, i) => i > start && l.trimEnd() === END_LINE);
  if (stop < 0) fail('the end of the file is missing');
  return lines.slice(start + 1, stop).join('\n');
}

/**
 * The state in a sheet file.
 * @param {string} content
 * @returns {import('./model-base.js').State}
 * @throws {SheetFileError} with a sentence ready to show
 */
export function readSheet(content) {
  if (content.length > LIMITS.textChars) throw new SheetFileError('This file is too large to be a sheet of Isometric gen.');
  const kind = kindOfFile(content);
  if (kind !== 'sheet') throw new SheetFileError(ELSEWHERE[kind]);
  let raw;
  try {
    raw = JSON.parse(dataBlock(content));
  } catch (err) {
    if (err instanceof SheetFileError) throw err;
    fail('its data is damaged or cut off');
  }
  if (!isObj(raw) || raw.format !== FORMAT) fail('its data is not that of a sheet');
  if (Number.isInteger(raw.version) && raw.version > VERSION) {
    throw new SheetFileError('This sheet was saved by a newer version of Isometric gen. Reload this page to get the latest, then try again. Nothing was changed.');
  }
  if (raw.version !== VERSION && raw.version !== 1) fail('its version is not known');
  const state = STATE(raw.state, 'the sheet');
  // Files from before the title block have none of its cells.
  state.settings = { project: '', date: '', drawnBy: '', ...state.settings };
  const total = state.pieces.reduce((n, p) => n + p.pipes.length, 0);
  if (total > LIMITS.pipes) fail(`it has more pipes than Isometric gen reads (${LIMITS.pipes})`);
  const broken = brokenRule(state);
  if (broken) fail(broken);
  return state;
}

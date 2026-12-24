// The sheet file: what is written comes back, and whatever is wrong with a file is refused with the reason.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRows, moveLabel, newState, setFfl, setHidden, setLength, setPath, setSettings, tidy, freeze } from '../../js/iso/model.js';
import { LIMITS, SheetFileError, kindOfFile, readSheet, sheetFileName, writeSheet } from '../../js/iso/save-file.js';
import { parse, serialise } from '../../js/core/project.js';
import {  } from '../../js/iso/pipe-list.js';
import { writePipeList } from '../csv.mjs';
import { rowsOf } from '../../js/iso/model-base.js';
import { ORDINARY } from './iso-helpers.mjs';

function sample() {
  let state = addRows(newState(), ORDINARY.floors, 'floors', ['A note about the list']);
  state = setSettings(state, { title: 'Invented loop', footer: 'Draft' });
  state = setFfl(state, state.floors[0].id, 0);
  const [first] = state.pieces;
  state = setHidden(state, 'none', true);
  state = setPath(state, { pipe: first.pipes[0].id, at: 'start' }, { pipe: first.pipes.at(-1).id, at: 'end' }).state;
  state = moveLabel(state, `${first.pipes[0].id}:start`, [1.25, -2]);
  return freeze(state);
}

/** The text of a sheet file whose data was changed by hand. */
function changed(state, how) {
  const data = { format: 'isometric-gen', version: 1, state: structuredClone(state) };
  const replaced = how(data.state, data);
  return JSON.stringify(replaced ?? data);
}

const refused = (content, reason) => assert.throws(() => readSheet(content), (err) => {
  assert.ok(err instanceof SheetFileError, err.stack);
  assert.match(err.message, reason);
  return true;
});

test('a written sheet reads back as it was, with every length to the last digit and nothing worked out', () => {
  let state = sample();
  const pipe = state.pieces[0].pipes[0].id;
  state = setLength(state, pipe, 10 / 3);
  const text = writeSheet(state, { savedAt: '2026-03-04T05:06:00Z' });
  assert.match(text, /^ISOMETRIC GEN SHEET\n/);
  assert.match(text, /Saved: 2026-03-04 05:06 UTC\nTitle: Invented loop\n4 floors, /);
  const back = readSheet(text);
  assert.deepEqual(back, JSON.parse(JSON.stringify(state)));
  assert.equal(back.pieces[0].pipes[0].length, 10 / 3);
  // The riser lengths that follow from levels, and derived levels, stay out: only the one typed level is there.
  assert.deepEqual(back.floors.map((f) => f.ffl), [0, null, null, null]);
  // A byte order mark and Windows line ends, as an editor may leave them.
  assert.deepEqual(readSheet(`\uFEFF${text.replaceAll('\n', '\r\n')}`), back);
  assert.deepEqual(readSheet(writeSheet(newState())), newState());
  assert.deepEqual(readSheet(writeSheet(tidy(state))).labels, {});
});

test('the lists of the tests read back as they were', () => {
  for (const rows of Object.values(ORDINARY)) {
    const state = addRows(newState(), rows, 'x');
    assert.equal(writePipeList(rowsOf(readSheet(writeSheet(state))).rows), writePipeList(rowsOf(state).rows));
  }
});

test('the file is named after the title', () => {
  assert.equal(sheetFileName('Plant: level 2/3'), 'Plant  level 2 3.isometric.txt');
  assert.equal(sheetFileName('  '), 'isometric.isometric.txt');
});

test('a key that the writer does not know stops the writing, wherever it is', () => {
  const state = sample();
  const extra = { ...state.pieces[0].pipes[0], colour: 'red' };
  const pieces = [{ ...state.pieces[0], pipes: [extra, ...state.pieces[0].pipes.slice(1)] }, ...state.pieces.slice(1)];
  assert.throws(() => writeSheet({ ...state, pieces }), /pipe\.colour/);
  assert.throws(() => writeSheet({ ...state, zoom: 1 }), /state\.zoom/);
  assert.throws(() => writeSheet({ ...state, floors: state.floors.map((f) => ({ ...f, height: 3 })) }), /floor\.height/);
  assert.throws(() => writeSheet({ ...state, settings: { ...state.settings, theme: 'x' } }), /settings\.theme/);
});

test('files of other kinds are each said to be what they are', () => {
  refused('%PDF-1.7\nstuff', /PDF drawing.*PDF Measure/);
  refused(serialise({ documents: [] }), /PDF Measure save file\. Load it in PDF Measure/);
  refused(writePipeList(rowsOf(sample()).rows), /pipe list \(CSV\)\. Use Load list/);
  refused('hello', /not a sheet of Isometric gen/);
  refused('', /not a sheet of Isometric gen/);
  assert.equal(kindOfFile(writeSheet(sample())), 'sheet');
  assert.throws(() => parse(writeSheet(sample())), /sheet of Isometric gen\. Press Isometric gen, then Load/);
});

test('a cut off, damaged, newer or too large file is refused', () => {
  const text = writeSheet(sample());
  refused(text.slice(0, text.length / 2), /end of the file is missing/);
  refused(text.replace('"nextId"', '"nextId'), /damaged or cut off/);
  refused(changed(sample(), (_, data) => { data.version = 3; }), /newer version.*Reload this page/);
  // A file of the version before is read as it is.
  assert.deepEqual(readSheet(changed(sample(), (_, data) => { data.version = 1; })), sample());
  refused(changed(sample(), (_, data) => { data.version = 0; }), /version is not known/);
  refused(changed(sample(), (_, data) => { data.format = 'other'; }), /not a sheet/);
  refused(' '.repeat(LIMITS.textChars + 1), /too large/);
});

const piece = (s) => s.pieces[0];
const pipe = (s) => s.pieces[0].pipes[0];
const riser = (s) => s.pieces.find((p) => p.kind === 'riser');
const joined = (s) => s.pieces.find((p) => p.from);

/** Each thing that can be wrong, and what is said of it. */
const WRONG = [
  ['a missing field', (s) => { delete s.labels; }, /has no \u201clabels\u201d/],
  ['a field that is not known', (s) => { pipe(s).colour = 'red'; }, /holds \u201ccolour\u201d, which is not known/],
  ['a list that is none', (s) => { s.floors = {}; }, /floors is not a list/],
  ['a text that is none', (s) => { piece(s).name = 7; }, /name is not a text/],
  ['a setting that is not yes or no', (s) => { s.settings.showDn = 'yes'; }, /showDn is not yes or no/],
  ['a title that is far too long', (s) => { s.settings.title = 'x'.repeat(LIMITS.stringChars + 1); }, /title is not a text/],
  ['an unknown direction', (s) => { pipe(s).direction = 'NNE'; }, /direction is not one of the known words/],
  ['an unknown End', (s) => { pipe(s).end = 'Valve'; }, /end is not one of the known words/],
  ['a DN that is no size', (s) => { pipe(s).dn = 5000; }, /dn is not a number in range/],
  ['a negative length', (s) => { pipe(s).length = -1; }, /length is not a number in range/],
  ['a length that is no number', (s) => { pipe(s).length = '3'; }, /length is not a number in range/],
  ['a square size of nothing', (s) => { s.placed.square = 1e-9; }, /square is not a number in range/],
  ['a point with one number', (s) => { s.placed.origin = [1]; }, /origin is not a point/],
  ['a reserved word as an id', (s) => { pipe(s).id = '__proto__'; }, /id is not an id/],
  ['a reserved word as a key', (s) => { s.labels = JSON.parse('{"__proto__": [1, 2]}'); }, /key that is not known/],
  ['a reserved word as a place', (s) => { s.placed.roots = JSON.parse('{"constructor": [1, 2]}'); }, /key that is not known/],
  ['a reserved word as a field', (s) => JSON.parse(JSON.stringify({ format: 'isometric-gen', version: 1, state: s }).replace('"floors"', '"__proto__":{},"floors"')), /which is not known/],
  ['one id twice', (s) => { s.pieces[1].id = piece(s).id; }, /same id/],
  ['a next id in use', (s) => { s.nextId = 2; }, /next free id is already in use/],
  ['a piece without pipes', (s) => { joined(s).pipes = []; }, /has no pipes/],
  ['a level pipe in a riser', (s) => { riser(s).pipes[0].direction = 'N'; }, /not Up or Down/],
  ['a floor that is not there', (s) => { piece(s).floor = 'f999'; }, /floor that is not there/],
  ['a start at a pipe that is not there', (s) => { joined(s).from = { pipe: 'p999' }; }, /starts at a pipe that is not there/],
  ['pipes in a circle', (s) => { const p = joined(s); p.from = { pipe: p.pipes.at(-1).id }; }, /circle/],
  ['a note about nothing', (s) => { s.notes[0].piece = 'r999'; }, /note is about something/],
  ['something hidden that is not there', (s) => { s.hidden.push('r999'); }, /something hidden is not there/],
  ['a path on a pipe that is not there', (s) => { s.path.to.pipe = 'p999'; }, /end of the table/],
  ['a path from a point to itself', (s) => { s.path.to = { ...s.path.from }; }, /starts and ends at one point/],
  ['a place for nothing', (s) => { s.placed.roots.r999 = [0, 0]; }, /place is kept/],
  ['a label of nothing', (s) => { s.labels.p999 = [0, 0]; }, /moved label belongs/],
  ['too many floors', (s) => { s.floors = Array.from({ length: LIMITS.floors + 1 }, (_, i) => ({ id: `f${i + 1}`, name: 'F', ffl: null })); }, /floors is longer/],
];

for (const [what, how, reason] of WRONG) {
  test(`a file with ${what} is refused`, () => {
    const state = sample();
    assert.ok(state.notes.length && state.path && riser(state), 'the sample has what is changed');
    refused(changed(state, how), reason);
  });
}

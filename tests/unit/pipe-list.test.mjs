// Reading and writing the pipe list. All rows here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLUMNS, decodeText, endKinds, plainTee, readPipeList, writePipeList } from '../../js/iso/pipe-list.js';

const HEADER = COLUMNS.join(',');
const SAMPLE = [
  HEADER,
  '1,B2,Route 1,N,3.20,100,Tee,E,Pump',
  '2,B2,Route 1,N,6.00,100,Elbow 90,,',
  '3,B2,Route 1,E,2.50,100,Elbow 90,,',
  '4,Riser,,Up,18.00,100,,,',
  '5,B2,Route 2,E,4.00,50,Fitting,,1',
].map((l) => `${l}\r\n`).join('');

const read = (...lines) => readPipeList(lines.join('\n'));
/** A list with the standard header and these rows. */
const rows = (...lines) => read(HEADER, ...lines);
const errorsOf = (...lines) => rows(...lines).errors;

test('the sample reads, and writing it gives the same text', () => {
  const out = readPipeList(SAMPLE);
  assert.deepEqual([out.errors, out.marks, out.notes], [[], [], []]);
  assert.deepEqual(out.rows[0], { line: 2, no: 1, floor: 'B2', route: 'Route 1', direction: 'N', length: 3.2, dn: 100, end: 'Tee', branch: 'E', from: 'Pump' });
  assert.deepEqual(out.rows[3], { line: 5, no: 4, floor: 'Riser', route: '', direction: 'Up', length: 18, dn: 100, end: '', branch: '', from: '' });
  assert.equal(writePipeList(out.rows), `\uFEFF${SAMPLE}`);
});

test('what the ends count: End decides, a blank End follows from the directions', () => {
  assert.deepEqual(endKinds(readPipeList(SAMPLE).rows), ['tee-straight', '90', '90', null, null]);
  const bends = rows(',,,N,1,,', ',,,NE,1,,', ',,,SE,1,,', ',,,NW,1,,', ',,,Up,1,,', ',,,E,1,,', ',,,E,1,,');
  assert.deepEqual(bends.errors, ['Row 4: the next pipe doubles back on this one. Change its direction, or write the End.']);
  const fine = rows(',,,N,1,,', ',,,NE,1,,', ',,,SE,1,,', ',,,Up,1,,', ',,,E,1,,', ',,,E,1,,', ',,,SW,1,,');
  assert.deepEqual(endKinds(fine.rows), ['45', '90', '90', '90', null, '90', null]);
});

test('a plain Tee is straight when the pipe goes on, else a branch', () => {
  assert.equal(plainTee('E', 'E', []), 'straight');
  assert.equal(plainTee('E', 'S', ['E']), 'branch', 'the next pipe of the path decides');
  assert.equal(plainTee('E', null, []), 'straight');
  assert.equal(plainTee('E', null, ['N', 'E']), 'straight');
  assert.equal(plainTee('E', null, ['N', 'S']), 'branch');
  assert.deepEqual(endKinds(rows('1,,,E,1,,Tee,,', '2,,,N,1,,,,1', '3,,,S,1,,,,1').rows), ['tee-branch', null, null]);
});

test('when End and the directions disagree, End counts and the row is marked', () => {
  const marked = (end, next) => {
    const out = rows(`1,,,E,1,,${end},,`, `2,,,${next},1,,,,`);
    assert.deepEqual(out.errors, []);
    return [endKinds(out.rows)[0], out.marks.map((m) => m.text).join()];
  };
  const mark = (end, but, counted) => `Row 2: End says ${end}, but ${but}. ${counted}, the drawing follows the directions.`;
  const elbow = 'The elbow is counted';
  assert.deepEqual(marked('Elbow 90', 'N'), ['90', '']);
  assert.deepEqual(marked('Elbow 90', 'E'), ['90', mark('Elbow 90', 'the pipe goes straight on', elbow)]);
  assert.deepEqual(marked('Elbow 90', 'NE'), ['90', mark('Elbow 90', 'the pipe turns 45\u00b0', elbow)]);
  assert.deepEqual(marked('Elbow 90', 'W'), ['90', mark('Elbow 90', 'the pipe doubles back', elbow)], 'doubling back is only a mark with the elbow written');
  assert.deepEqual(marked('None', 'N'), [null, '']);
  assert.deepEqual(marked('Fitting', 'E'), [null, '']);
  assert.deepEqual(marked('Pump', 'N'), [null, mark('Pump', 'the pipe turns 90\u00b0', 'No elbow is counted')]);
  assert.deepEqual(marked('Tee (straight)', 'N'), ['tee-straight', mark('Tee (straight)', 'the directions make it a branch tee', 'A straight tee is counted')]);
  assert.deepEqual(marked('Tee (branch)', 'N'), ['tee-branch', '']);
  assert.deepEqual(rows('1,,,E,1,,Elbow 90,,').marks, [], 'nothing follows, so nothing disagrees');
  assert.deepEqual(rows('1,,,E,1,,Tee (branch),,').marks, []);
});

test('columns are found by name in any order; unknown ones are ignored and named', () => {
  const out = read('Length,Notes,direction,No,floor', '2.5 m,spare,north,7,"Level 1, plant"');
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.notes, ['Column \u201cNotes\u201d is ignored.']);
  assert.deepEqual(out.rows[0], { line: 2, no: 7, floor: 'Level 1, plant', route: '', direction: 'N', length: 2.5, dn: null, end: '', branch: '', from: 'Start' });
});

test('values are matched without case, spaces and degree signs', () => {
  const out = rows('1,,,north,1,DN100,90° elbow,,start', '2,,,E,1,dn 100,Elbow 90°,,', '3,,,South East,1,,tee straight,up,', '4,,,ne,1,,45elbow,,');
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.rows.map((r) => [r.direction, r.dn, r.end, r.branch, r.from]), [
    ['N', 100, 'Elbow 90', '', 'Start'], ['E', 100, 'Elbow 90', '', ''], ['SE', null, 'Tee (straight)', 'Up', ''], ['NE', null, 'Elbow 45', '', ''],
  ]);
});

test('as Excel saves it: semicolons, tabs, no byte order mark, LF, trimmed zeros, empty rows, blank and repeated numbers', () => {
  const plain = writePipeList(readPipeList(SAMPLE).rows);
  for (const text of [
    SAMPLE.replace(/,/g, ';'), SAMPLE.replace(/,/g, '\t'), SAMPLE.replace(/\r\n/g, '\n'), SAMPLE.replace(/\.00,/g, ',').replace('3.20', '3.2'),
    SAMPLE.replace(/\r\n/g, ',,\r\n'),
  ]) assert.equal(writePipeList(readPipeList(text).rows), plain, text);
  const gaps = rows('1,,,E,1,,,,', ',,,,,,,,', ',,,E,0,,,,', '1,,,E,.5,,,,', '');
  assert.deepEqual(gaps.errors, []);
  assert.deepEqual(gaps.rows.map((r) => [r.line, r.no, r.length]), [[2, 1, 1], [4, null, 0], [5, 1, 0.5]]);
});

test('rows pasted without a header are read in the standard order', () => {
  const out = readPipeList('1\tB1\tMain, east\tE\t2\t50\tElbow 90\t\tStart\n2\tB1\tMain, east\tS\t3\t50\n');
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.rows.map((r) => [r.line, r.route, r.direction, r.length]), [[1, 'Main, east', 'E', 2], [2, 'Main, east', 'S', 3]]);
});

test('names: quoted, and the guard against formulas is undone', () => {
  const named = readPipeList(SAMPLE).rows.map((r, i) => ({ ...r, route: ['=A1', '+B', '-C "x"', '@d, e', 'two\nlines'][i] }));
  const text = writePipeList(named);
  assert.match(text, /,'=A1,/);
  const back = readPipeList(text);
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.rows.map((r) => r.route), named.map((r) => r.route));
  assert.equal(writePipeList(back.rows), text);
});

test('a blank length is allowed; metres only', () => {
  assert.equal(rows('1,,,E,,,,,').rows[0].length, null);
  assert.equal(rows('1,,,E,3.2m,,,,').rows[0].length, 3.2);
  for (const bad of ['3200 mm', '"3,2"', '"1,200"', 'about 3']) {
    assert.match(errorsOf(`1,,,E,${bad},,,,`)[0], /^Row 2: Length .* is not a length in metres\. Write it like 3\.2/, bad);
  }
  assert.deepEqual(errorsOf('1,,,E,-2,,,,'), ['Row 2: Length \u201c-2\u201d is negative.']);
});

test('a DN that is not standard is rounded and noted; one that is no number stops the import', () => {
  const out = rows('1,,,E,1,110,,,', '2,,,E,1,2000,,,');
  assert.deepEqual(out.rows.map((r) => r.dn), [100, 2000]);
  assert.deepEqual(out.notes, ['Row 2: DN 110 is not a standard size, so it is read as 100.']);
  assert.match(errorsOf('1,,,E,1,big,,,')[0], /^Row 2: DN /);
});

test('every row that can\u2019t be read is listed by number, and nothing is loaded', () => {
  const out = rows('1,,,E,1,,,,', '2,,,,1,,,,', '3,,,X,1,,,,', '4,,,E,x,,Bend,Left,Here', '', '6,,,E,1,,,,9', '7,,,E,1,,,,1', '8,,,E,1,,,,10', '9,,,E,1,,Tee,,', '10,,,E,1,,Tee,,', '10,,,E,1,,,,');
  assert.deepEqual(out.rows, []);
  assert.deepEqual(out.errors.map((e) => e.split(' ').slice(0, 3).join(' ')), [
    'Row 3: Direction', 'Row 4: Direction', 'Row 5: Length', 'Row 5: End', 'Row 5: Branch', 'Row 5: From',
    'Row 7: From', 'Row 8: From', 'Row 9: From',
  ]);
  assert.equal(out.errors[6], 'Row 7: From is 9, but no earlier row with that number ends at a tee.');
  assert.equal(out.errors[8], 'Row 9: From is 10, but more than one row has that number.');
});

test('a header without Direction or Length is refused by name, an old export as such, and an empty paste', () => {
  assert.deepEqual(read('No.,Floor,Length (m)', '1,a,2').errors, ['There is no Direction column.']);
  assert.deepEqual(read('No.,Direction,Length (mm)', '1,E,2').errors, ['There is no Length (m) column.']);
  assert.deepEqual(read('Floor,DN', 'a,50').errors, ['There is no Direction column.', 'There is no Length (m) column.']);
  const old = ['This is an export from before the pipe list. Export it again from PDF Measure.'];
  assert.deepEqual(read('\uFEFFPage,Route,Runs,Length (m),90° elbows,45° elbows,Tees (straight),Tees (branch),Scale 1:N', '1,Route 1,1,2.00,0,0,0,0,100').errors, old);
  assert.deepEqual(read('Page,Route,Run,Length (m),DN,From start (m),Fitting at its end,Direction,Branch / inlet,Note').errors, old);
  assert.deepEqual(readPipeList('\n\n').errors, ['There are no rows.']);
  assert.deepEqual(read(HEADER).errors, ['There are no rows.']);
});

test('bytes are read as UTF-8, UTF-16 with a byte order mark, or windows-1252', () => {
  const text = 'Floor é, 90°';
  const utf8 = new TextEncoder().encode(text);
  assert.equal(decodeText(utf8), text);
  assert.equal(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8])), text);
  const le = Buffer.from(`\uFEFF${text}`, 'utf16le');
  assert.equal(decodeText(new Uint8Array(le)), text);
  assert.equal(decodeText(new Uint8Array(Buffer.from(le).swap16())), text);
  assert.equal(decodeText(new Uint8Array(Buffer.from(text, 'latin1'))), text);
});

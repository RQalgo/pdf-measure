// Excel workbooks: what is written reads back, files made in other ways are read, and what can't be read is refused.
// All names and figures here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import { XlsxError, isWorkbook, readXlsx, writeXlsx } from '../../js/core/xlsx.js';
import { addRows, newState, rowsOf } from '../../js/iso/model.js';
import { COLUMNS, pipeListSheet, readPipeList, readWorkbookList } from '../../js/iso/pipe-list.js';
import { writePipeList } from '../csv.mjs';
import { listOf, randomLists } from './iso-helpers.mjs';

const throughWorkbook = async (rows) => readWorkbookList((await readXlsx(await writeXlsx([pipeListSheet(rows)]))).sheets);

/** Through a workbook gives exactly what through the old CSV text gives. */
async function same(rows, context) {
  const csv = readPipeList(writePipeList(rows));
  assert.deepEqual(await throughWorkbook(rows), csv, context);
  return csv;
}

test('random lists, and the lists of sheets made from them, load the same from a workbook as from CSV', async () => {
  let loaded = 0;
  for (const [n, rows] of randomLists(600, 11).entries()) {
    const out = await same(rows, `list ${n}`);
    if (out.errors.length) continue;
    loaded += 1;
    await same(rowsOf(addRows(newState(), out.rows, 'a.csv')).rows, `state ${n}`);
  }
  assert.ok(loaded > 200, `${loaded}`);
});

test('names stay text, whatever they look like, and figures are numbers', async () => {
  const names = ['1-2', '0012', '=x', "'=x", "''+y", '-B2 drain', '@home', "'quoted'", 'a,b;c', 'say "hi" <&>', 'two\nlines', 'cr\r\nlf', 'tab\there',
    '_x0041_', '_x005F_', 'bell\u0007', 'lone \ud800', '\u00e9\u6c34\ud83d\udca7', '  spaced  out  ', 'TRUE', '1e5'];
  const rows = names.map((name, i) => ({ no: i + 1, floor: name, route: name, direction: 'E', length: 1.005 + i, dn: 100, end: '', branch: '', from: 'Start' }));
  const out = await same(rows);
  assert.deepEqual(out.rows.map((r) => r.route), names.map((n) => n.trim()));
  const [sheet] = (await readXlsx(await writeXlsx([pipeListSheet(rows)]))).sheets;
  assert.equal(sheet.name, 'Pipe list');
  assert.deepEqual(sheet.rows[0], COLUMNS);
  assert.equal(sheet.rows[3][2], '=x', 'no apostrophe is needed in a workbook');
  assert.equal(sheet.rows[4][2], "''=x", 'but one is for a name that would lose its own');
});

test('no rows, blank lengths and DN, every From', async () => {
  await same([]);
  await same(listOf('1,,,E,,,Tee,N,Pump', '2,,,E,0,,,,', ',,,N,3.5,,,,1', '4,,,S,10000,2000,,,Tank'));
});

// ------------------------------------------------------------------ workbooks made by hand

/** A ZIP as other programs make them: `deflate` the entries; `descriptor` leaves the sizes out of the local headers. */
function zip(files, { deflate = true, descriptor = false, lie = {} } = {}) {
  const le = (value, size) => {
    const b = Buffer.alloc(size);
    b.writeUIntLE(value >>> 0, 0, size);
    return b;
  };
  const local = [];
  const central = [];
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const name = Buffer.from(path);
    const data = Buffer.from(content);
    const packed = deflate ? deflateRawSync(data) : data;
    const [flags, method] = [lie.flags ?? (descriptor ? 8 : 0), deflate ? 8 : 0];
    const sizes = [le(lie.crc ?? crc32(data), 4), le(packed.length, 4), le(lie.size ?? data.length, 4)];
    const head = [le(0x04034b50, 4), le(20, 2), le(flags, 2), le(method, 2), le(0, 4), ...(descriptor ? [le(0, 12 - 8), le(0, 4), le(0, 4)] : sizes), le(name.length, 2), le(4, 2), name, le(0, 4)];
    const entry = [...head, packed, ...(descriptor ? [le(0x08074b50, 4), ...sizes] : [])];
    local.push(...entry);
    central.push(le(0x02014b50, 4), le(20, 2), le(20, 2), le(flags, 2), le(method, 2), le(0, 4), ...sizes, le(name.length, 2), le(0, 4), le(0, 4), le(0, 4), le(offset, 4), name);
    offset += Buffer.concat(entry).length;
  }
  const size = Buffer.concat(central).length;
  const count = Object.keys(files).length;
  return new Uint8Array(Buffer.concat([...local, ...central, le(0x06054b50, 4), le(0, 4), le(count, 2), le(count, 2), le(size, 4), le(offset, 4), le(0, 2)]));
}

/** The parts of a ZIP that this app wrote, as text. */
function unzip(bytes) {
  const buffer = Buffer.from(bytes);
  const out = {};
  for (let at = 0; buffer.readUInt32LE(at) === 0x04034b50;) {
    const [packed, length] = [buffer.readUInt32LE(at + 18), buffer.readUInt16LE(at + 26)];
    const data = at + 30 + length;
    out[buffer.toString('utf8', at + 30, data)] = inflateRawSync(buffer.subarray(data, data + packed)).toString('utf8');
    at = data + packed;
  }
  return out;
}

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (...list) => `<?xml version="1.0"?><Relationships>${list
  .map(([id, kind, target]) => `<Relationship Id="${id}" Type="${REL}/${kind}" Target="${target}"/>`).join('')}</Relationships>`;
const workbookXml = (names, p = '') => `<?xml version="1.0"?><${p}workbook xmlns:rel="${REL}"><${p}sheets>${names
  .map((name, i) => `<${p}sheet name="${name}" sheetId="${i + 7}" rel:id="id${i}"/>`).join('')}</${p}sheets></${p}workbook>`;

/** A package with the given worksheets (name -> the inside of sheetData), shared strings and styles. */
function book(sheets, { shared, styles, p = '', target = (i) => `worksheets/s${i}.xml`, ...how } = {}) {
  const names = Object.keys(sheets);
  return zip({
    '_rels/.rels': rels(['r1', 'officeDocument', '/xl/book.xml']),
    'xl/book.xml': workbookXml(names, p),
    'xl/_rels/book.xml.rels': rels(...names.map((_, i) => [`id${i}`, 'worksheet', target(i)]), ...(shared ? [['s', 'sharedStrings', 'strings.xml']] : []), ...(styles ? [['t', 'styles', 'styles.xml']] : [])),
    ...(styles ? { 'xl/styles.xml': styles } : {}),
    ...(shared ? { 'xl/strings.xml': `<${p}sst>${shared}</${p}sst>` } : {}),
    ...Object.fromEntries(names.map((name, i) => [`xl/worksheets/s${i}.xml`, `<${p}worksheet><!-- made by hand --><${p}sheetData>${sheets[name]}</${p}sheetData></${p}worksheet>`])),
  }, how);
}

const inline = (ref, text) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;
const HEAD = `<row r="1">${inline('A1', 'Direction')}${inline('B1', 'Length (m)')}</row>`;

test('deflated or stored, shared and rich strings, a namespace prefix, absolute targets and data descriptors are all read', async () => {
  const shared = '<x:si><x:t>Direction</x:t></x:si><x:si><x:t>Length (m)</x:t></x:si><x:si><x:r><x:rPr><x:b/></x:rPr><x:t xml:space="preserve">Route </x:t></x:r>'
    + '<x:r><x:t>One</x:t></x:r><x:rPh sb="0" eb="1"><x:t>not this</x:t></x:rPh><x:phoneticPr fontId="1"/></x:si>'
    + '<x:si><x:t>A &amp; B &#233;&#x41;_x000D__x005F_x0041_</x:t></x:si><x:si><x:t/></x:si>';
  const data = '<x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c></x:row>'
    + '<x:row r="3"><x:c r="B3" t="s"><x:v>2</x:v></x:c><x:c r="D3" t="s"><x:v>3</x:v></x:c><x:c t="s"><x:v>4</x:v></x:c><x:c r="F3" s="1"/></x:row>'
    + '<x:row><x:c><x:v>3.2000000000000002</x:v></x:c><x:c><x:v>1E-7</x:v></x:c><x:c><x:v>1.5E+22</x:v></x:c><x:c t="b"><x:v>1</x:v></x:c>'
    + '<x:c t="e"><x:v>#REF!</x:v></x:c><x:c t="str"><x:f>A1&amp;"x"</x:f><x:v>made</x:v></x:c><x:c><x:f>1+1</x:f><x:v>2</x:v></x:c>'
    + '<x:c t="str"><x:f>""</x:f><x:v></x:v></x:c></x:row><x:row r="9" spans="1:1"/>';
  const expected = [['Direction', 'Length (m)'], [], ['', 'Route One', '', 'A & B \u00e9A\r_x0041_'],
    ['3.2', '0.0000001', '15000000000000000000000', 'TRUE', '#REF!', 'made', '2']];
  for (const how of [{}, { deflate: false }, { descriptor: true }, { target: (i) => `/xl/worksheets/s${i}.xml` }, { target: (i) => `../xl/worksheets/s${i}.xml` }]) {
    const { sheets } = await readXlsx(book({ 'Sheet &amp; one': data }, { shared, p: 'x:', ...how }));
    assert.deepEqual(sheets, [{ name: 'Sheet & one', rows: expected, error: null }], Object.keys(how).join());
  }
});

test('rows are at the places Excel shows, and a message names them', async () => {
  const bytes = book({ Any: `${HEAD}<row r="7">${inline('A7', 'Sideways')}<c r="B7"><v>2</v></c></row>` });
  assert.match(readWorkbookList((await readXlsx(bytes)).sheets).errors[0], /^Row 7: Direction \u201cSideways\u201d is not known/);
});

test('which sheet is read: Pipe list, else one that looks like a list, else the first with something; never Summary', async () => {
  const list = (direction) => `${HEAD}<row r="2">${inline('A2', direction)}<c r="B2"><v>1</v></c></row>`;
  const remarks = `<row r="1">${inline('A1', 'Notes')}</row>`;
  const read = async (sheets) => readWorkbookList((await readXlsx(book(sheets))).sheets);
  assert.equal((await read({ Other: list('N'), 'PIPE LIST': list('S') })).rows[0].direction, 'S');
  assert.equal((await read({ Summary: list('N'), Notes: remarks, Sheet3: list('W') })).rows[0].direction, 'W');
  // Without a header the columns are in the standard order, and the first sheet with anything is it.
  const bare = `<row r="2">${inline('D2', 'NE')}</row>`;
  assert.equal((await read({ summary: list('N'), Empty: '', Data: bare })).rows[0].direction, 'NE');
  assert.deepEqual((await read({ Summary: list('N'), Empty: '' })).errors, ['There are no rows.']);
});

test('what stands beside the list is ignored with one note; a comma in a number is still refused in CSV', async () => {
  const bytes = book({
    'Pipe list': `${HEAD}<row r="2">${inline('A2', 'N')}<c r="B2"><v>1</v></c></row><row r="3">${inline('A3', 'E')}<c r="B3"><v>2</v></c>${inline('E3', 'check this')}</row>`
      + `<row r="5">${inline('F5', 'and this')}</row>`,
  });
  const out = readWorkbookList((await readXlsx(bytes)).sheets);
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.rows.map((r) => r.direction), ['N', 'E']);
  assert.deepEqual(out.notes.filter((n) => /right of the list/.test(n)), ['Rows 3 and 5 have something to the right of the list. Cells beyond its last column are ignored.']);
  assert.match(readPipeList('Direction,Length\nE,3,2\n').errors[0], /more cells than the header/);
});

test('a formula with no stored value is refused by its cell, on the sheet that is read', async () => {
  for (const cell of ['<c r="B2"><f>1+1</f></c>', '<c r="B2"><f>1+1</f><v></v></c>', '<c r="B2" t="str"><f>1+1</f></c>']) {
    const bytes = book({ 'Pipe list': `${HEAD}<row r="2">${inline('A2', 'N')}${cell}</row>` });
    assert.deepEqual(readWorkbookList((await readXlsx(bytes)).sheets).errors,
      ['Cell B2 of sheet \u201cPipe list\u201d has a formula without a stored value. Open the workbook in Excel and save it.'], cell);
  }
  const elsewhere = book({ 'Pipe list': `${HEAD}<row r="2">${inline('A2', 'N')}</row>`, Working: '<row r="1"><c r="A1"><f>1+1</f></c></row>' });
  assert.equal(readWorkbookList((await readXlsx(elsewhere)).sheets).rows.length, 1);
});

test('what can\u2019t be read is refused with a sentence', async () => {
  const refused = async (bytes, message) => assert.rejects(readXlsx(bytes), (err) => err instanceof XlsxError && message.test(err.message), String(message));
  const good = await writeXlsx([pipeListSheet(listOf('1,,,E,1,,,,'))]);
  assert.ok(isWorkbook(good) && !isWorkbook(Buffer.from('No.,Direction')));
  const old = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  assert.ok(isWorkbook(old));
  await refused(old, /^This is an old \.xls file or a protected workbook\. In Excel, save it as an \.xlsx file without a password\.$/);
  const damaged = /^This workbook can\u2019t be read: it is damaged or cut short\./;
  for (const length of [4, 30, good.length >> 1, good.length - 1]) await refused(good.subarray(0, length), damaged);
  // Bytes spoilt inside a part that is read.
  const noise = good.slice();
  const at = Buffer.from(good).indexOf('xl/workbook.xml') + 20;
  noise.fill(0x55, at, at + 20);
  await refused(noise, damaged);
  const sheet = { 'Pipe list': HEAD };
  await refused(book(sheet, { lie: { crc: 1 } }), damaged);
  await refused(book(sheet, { lie: { flags: 1 } }), damaged);
  await refused(book({ A: '<row r="1"><c r="A1">' }), damaged);
  await refused(book({ A: '<row r="0"/>' }), damaged);
  await refused(book({ A: `<row r="1">${inline('A1', '&#99999999;')}</row>` }), damaged);
  await refused(book({ A: '<row r="1"><c r="A1" t="s"><v>5</v></c></row>' }), damaged);
  await refused(zip({ 'mimetype': 'application/vnd.oasis.opendocument.spreadsheet', 'content.xml': '<a/>' }), /^This is not an Excel workbook/);
});

test('a workbook too large to unpack is stopped while unpacking, whatever size it claims', async () => {
  const large = /^This workbook is too large to read\.$/;
  const files = { 'xl/workbook.xml': `<workbook>${' '.repeat(70 * 1024 * 1024)}</workbook>` };
  for (const lie of [{}, { size: 100 }]) await assert.rejects(readXlsx(zip(files, { lie })), (err) => large.test(err.message));
  // A few cells that are far apart would still take a lot of room as rows and columns.
  const spread = Array.from({ length: 200 }, (_, i) => `<row r="${i + 1}"><c r="XFD${i + 1}"><v>1</v></c></row>`).join('');
  await assert.rejects(readXlsx(book({ A: spread })), (err) => large.test(err.message));
});

// ------------------------------------------------------------------ workbooks that people have edited

/** A row of a sheet: text as text, numbers as numbers, and `{ v, s }` with a cell style; null leaves a cell out. */
const line = (r, ...cells) => `<row r="${r}">${cells.map((cell, i) => {
  if (cell === null) return '';
  const ref = `${String.fromCharCode(65 + i)}${r}`;
  const { v, s } = typeof cell === 'object' ? cell : { v: cell };
  return typeof v === 'number' ? `<c r="${ref}"${s ? ` s="${s}"` : ''}><v>${v}</v></c>` : inline(ref, v);
}).join('')}</row>`;

const readSheets = async (sheets, how) => readWorkbookList((await readXlsx(book(sheets, how))).sheets);
const NAMES = ['No.', 'Floor', 'Route', 'Direction', 'Length (m)', 'DN', 'End', 'Branch', 'From'];
const pipe = (r, from = 'Start') => line(r, r - 1, 'B1', 'Route 1', 'N', 2, 100, null, null, from);

test('a second sheet that looks like a list is named, at once and among the notes', async () => {
  const list = line(1, ...NAMES) + pipe(2);
  const out = await readSheets({ 'Level 1': list, Summary: list, 'Level 2': list });
  assert.equal(out.warning, 'Only sheet \u201cLevel 1\u201d was read. \u201cLevel 2\u201d also looks like a pipe list.');
  assert.equal(out.notes[0], out.warning);
  assert.match((await readSheets({ 'Pipe list': list, B: list, C: list })).warning, /\u201cB\u201d and \u201cC\u201d also look like pipe lists\.$/);
  assert.equal((await readSheets({ 'Pipe list': list, Notes: line(1, 'Notes') })).warning, undefined);
});

/** Styles 1, 2, ... with these format codes, or with a built-in format when a number is given. */
const stylesOf = (...formats) => {
  const quoted = (code) => code.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<styleSheet><numFmts>${formats.map((f, i) => (typeof f === 'string' ? `<numFmt numFmtId="${164 + i}" formatCode="${quoted(f)}"/>` : '')).join('')}</numFmts>`
    + `<cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/>${formats.map((f, i) => `<xf numFmtId="${typeof f === 'string' ? 164 + i : f}"/>`).join('')}</cellXfs></styleSheet>`;
};

/** What a list gives with this number, so formatted, as its Length. */
async function lengthShown(format, value = 3200, column = 4) {
  const cells = [1, 'B1', 'Route 1', 'N', 2, 100, null, null, 'Start'];
  cells[column] = { v: value, s: 1 };
  return readSheets({ 'Pipe list': line(1, ...NAMES) + line(2, ...cells) }, { styles: stylesOf(format) });
}

test('a number shown as something else stops the import, naming the row, the column and what to do', async () => {
  const mm = 'Row 2: Length is shown as \u201cmm\u201d in Excel. Type it in metres, as a plain number.';
  for (const code of ['0" mm"', '#,##0\\ "mm"', '0 \\m\\m', '[$mm] 0', '[Red]0"mm";-0', 'General" mm"']) assert.deepEqual((await lengthShown(code)).errors, [mm], code);
  const said = async (format, column) => (await lengthShown(format, 5, column)).errors;
  for (const format of [14, 17, 22, 27, 36, 50, 58, 'yyyy-mm-dd', '[$-409]d\\-mmm', 'dd/mm/yy;@']) {
    assert.deepEqual(await said(format, 2), ['Row 2: Route is a date in Excel. Format the cell as Text and type it again.'], String(format));
  }
  for (const format of [18, 21, 45, 47, 'h:mm', '[h]:mm:ss', 'mm:ss', 'h:mm AM/PM']) assert.match((await said(format))[0], /^Row 2: Length is a time in Excel\./, String(format));
  for (const format of [9, 10, '0.0%']) assert.match((await said(format))[0], /^Row 2: Length is shown as a percentage/, String(format));
  for (const format of ['#,##0,', '0.0,," "']) assert.match((await said(format))[0], /^Row 2: Length is shown in thousands/, format);
  // "DN " in the DN column says what the column does: the number is read. Anywhere else, or with more letters, it stops.
  for (const format of ['"DN "0', '"dn"0', '"Dn " 0']) assert.deepEqual(await said(format, 5), ['Row 2: DN \u201c5\u201d is not a pipe size. Write it like 100.'], format);
  assert.match((await said('"DN "0', 2))[0], /^Row 2: Route is shown as \u201cDN\u201d/);
  assert.match((await said('"DN "0" mm"', 5))[0], /^Row 2: DN is shown as \u201cDNmm\u201d/);
  assert.match((await said('"m" 0'))[0], /shown as \u201cm\u201d/);
});

test('plain, thousands and fixed formats are read as before, and so is a metre after the number', async () => {
  for (const format of [0, 1, 2, 3, 4, 11, 37, 44, 49, '0.00', '#,##0.000', '0.00" m"', '0 \\m', '[Red]0.00;[Blue]-0.00', '_(* #,##0.00_);_(* (#,##0.00)', '0.0E+00', '0.00;"none"', 'General', '"$"#,##0', '0;0;"nil; none"']) {
    const out = await lengthShown(format, 3.5);
    assert.deepEqual([out.errors, out.rows[0]?.length], [[], 3.5], String(format));
  }
});

test('zeros in front are read as shown in Floor and Route; formulas follow the same rules; cells outside the list never stop it', async () => {
  const styles = stylesOf('0000', 'yyyy-mm-dd');
  const out = await readSheets({ 'Pipe list': line(1, ...NAMES, null, 'Remark') + line(2, 1, { v: 7, s: 1 }, { v: 12, s: 1 }, 'N', 2, { v: 100, s: 1 }, null, null, 'Start', { v: 45000, s: 2 }, { v: 45000, s: 2 }) }, { styles });
  assert.deepEqual([out.errors, out.rows[0].floor, out.rows[0].route, out.rows[0].dn], [[], '0007', '0012', 100]);
  const formula = `<row r="2">${inline('D2', 'N')}<c r="E2" s="2"><f>TODAY()</f><v>45000</v></c></row>`;
  assert.match((await readSheets({ 'Pipe list': line(1, ...NAMES) + formula }, { styles })).errors[0], /^Row 2: Length is a date/);
});

test('the Floor and Route columns are text as a whole, with their blank cells', async () => {
  const rows = [{ no: 1, floor: '', route: '', direction: 'E', length: 1, dn: null, end: '', branch: '', from: 'Start' }];
  const bytes = await writeXlsx([pipeListSheet(rows)]);
  const parts = unzip(bytes);
  const xml = parts['xl/worksheets/sheet1.xml'];
  const text = [...parts['xl/styles.xml'].split('<cellXfs')[1].matchAll(/<xf numFmtId="(\d+)"/g)].findIndex((m) => m[1] === '49');
  for (const column of [2, 3]) assert.match(xml, new RegExp(`<col min="${column}" max="${column}"[^>]* style="${text}"/>`));
  for (const ref of ['B2', 'C2']) assert.ok(xml.includes(`<c r="${ref}" s="${text}"/>`), ref);
  await same(rows);
});

test('every row with something to the right is named; a From just outside the list is refused', async () => {
  const head = line(1, ...NAMES);
  const aside = (r, value) => line(r, r - 1, 'B1', 'Route 1', 'N', 2, 100, null, null, 'Start', value);
  const notes = async (...rows) => (await readSheets({ 'Pipe list': head + rows.join('') })).notes;
  assert.deepEqual(await notes(aside(2, 'a'), pipe(3), aside(4, 'b')), ['Rows 2 and 4 have something to the right of the list. Cells beyond its last column are ignored.']);
  assert.deepEqual(await notes(...[2, 3, 4, 5, 6, 7, 8].map((r) => aside(r, 'x'))), ['Rows 2, 3, 4, 5, 6 and 2 more have something to the right of the list. Cells beyond its last column are ignored.']);
  const pushed = await readSheets({ 'Pipe list': head + pipe(2) + line(3, 2, 'B1', 'Route 1', 'N', 2, 100, null, null, null, 1) });
  assert.deepEqual(pushed.errors, ['Row 3: From is blank, but \u201c1\u201d stands just to the right of the list. Has From been pushed one cell to the right?']);
  // A remark that From would not take, or one beside a row that has its From, is only a remark.
  assert.deepEqual((await readSheets({ 'Pipe list': head + line(2, 1, 'B1', 'R', 'N', 2, 100, null, null, null, 'check') + aside(3, 5) })).errors, []);
});

test('a title above the column names is refused with the row they are in; text is read as before', async () => {
  const sheet = line(1, 'Project') + line(3, ...NAMES) + pipe(4);
  assert.deepEqual((await readSheets({ 'Pipe list': sheet })).errors, ['The column names are in row 3. Delete the rows above them.']);
  assert.equal(readPipeList('Project\n\nNo,Floor,Route,Direction,Length\n1,,,N,2').errors.some((e) => /column names are in row/.test(e)), false);
});

test('a column under a blank title and a missing DN column are noted, in a workbook only', async () => {
  const out = await readSheets({ 'Pipe list': line(1, 'No.', 'Floor', 'Route', 'Direction', 'Length', null, 'End', 'Branch', 'From') + pipe(2) });
  assert.deepEqual(out.notes, ['There is no DN column, so the pipes have no size.', 'Column F has no title, so it is ignored.']);
  assert.deepEqual(readPipeList('No,Floor,Route,Direction,Length,,End,Branch,From\n1,B1,Route 1,N,2,100,,,Start').notes, []);
});

test('a cell with more text than Excel allows is refused', async () => {
  const long = 'x'.repeat(32768);
  const refused = (bytes) => assert.rejects(readXlsx(bytes), (err) => err instanceof XlsxError && /more text than Excel allows/.test(err.message));
  await refused(book({ A: line(1, 'a') }, { shared: `<si><t>${long}</t></si>` }));
  await refused(book({ A: line(1, long) }));
  await refused(book({ A: `<row r="1"><c r="A1" t="str"><v>${long}</v></c></row>` }));
  assert.equal((await readXlsx(book({ A: line(1, long.slice(1)) }))).sheets[0].rows[0][0].length, 32767);
});

test('only a decimal or exponent number is a number: not 0x10, and not spaces', async () => {
  const length = (v) => readSheets({ 'Pipe list': `${line(1, ...NAMES)}<row r="2">${inline('D2', 'N')}<c r="E2"><v>${v}</v></c></row>` });
  assert.match((await length('0x10')).errors[0], /^Row 2: Length \u201c0x10\u201d is not a length/);
  assert.equal((await length('   ')).rows[0].length, null);
  for (const [v, metres] of [['1.5E1', 15], [' 3 ', 3], ['.5', 0.5]]) assert.equal((await length(v)).rows[0].length, metres, v);
});

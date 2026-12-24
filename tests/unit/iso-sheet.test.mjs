// The sheet, its labels and the PDF.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { PDFArray, PDFDocument } from 'pdf-lib';
import { sheetPdf } from '../../js/iso/draw-pdf.js';
import { crosses } from '../../js/iso/labels.js';
import { GRID, INK, PAGE, buildSheet } from '../../js/iso/sheet.js';
import { fitText, textWidth } from '../../js/iso/text-width.js';
import { ORDINARY, listOf, randomLists } from './iso-helpers.mjs';

const texts = (sheet) => sheet.items.filter((i) => i.type === 'text').map((i) => i.text);
const pointsOf = (item) => (item.points ?? (item.type === 'ellipse' ? [[item.cx - item.rx, item.cy], [item.cx + item.rx, item.cy]] : [[item.x, item.y]]));
const inFrame = ([x, y]) => x >= 28 - 0.5 && x <= 567 + 0.5 && y >= 28 - 0.5 && y <= 814 + 0.5;
const overlap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

function inside(sheet, context) {
  for (const item of sheet.items.slice(1)) for (const p of pointsOf(item)) assert.ok(inFrame(p), `${context}: ${item.type} ${item.text ?? ''} at ${p}`);
}

test('text is measured as Helvetica and shortened with an ellipsis', () => {
  assert.equal(textWidth('AB', 10), 13.34);
  assert.equal(textWidth('é', 10), textWidth('e', 10));
  assert.equal(fitText('Point 1', 100, 9), 'Point 1');
  const cut = fitText('A very long name of a section indeed', 60, 9);
  assert.ok(cut.endsWith('\u2026') && textWidth(cut, 9) <= 60, cut);
});

test('on ordinary lists no label lies on a pipe or on another label, and all is inside the frame', () => {
  for (const [name, rows] of Object.entries(ORDINARY)) {
    const sheet = buildSheet(rows, { title: 'Sample', footer: 'Invented' });
    inside(sheet, name);
    assert.deepEqual(sheet.messages, [], name);
    assert.ok(sheet.square >= 8 && sheet.square <= 19);
    sheet.labels.forEach((label, i) => {
      // The short drop into a tank has its length on the tank itself.
      if (name !== 'tank' || label.text !== '1.0 m') assert.ok(label.clear, `${name}: ${label.text}`);
      for (const [a, b] of sheet.segments) if (label.clear) assert.ok(!crosses(a, b, label.box), `${name}: ${label.text} on a pipe`);
      for (const other of sheet.labels.slice(i + 1)) assert.ok(!overlap(label.box, other.box), `${name}: ${label.text} on ${other.text}`);
    });
  }
});

test('lengths have one decimal; "?" when not known; none for a riser that is hidden or a length of 0', () => {
  assert.deepEqual(buildSheet(ORDINARY.tank).labels.map((l) => l.text), ['Point 1', 'Point 2', '4.0 m', '12.0 m', '18.0 m', '12.0 m', '4.0 m', '1.0 m']);
  assert.ok(!buildSheet(ORDINARY.tank, { showRisers: false }).labels.some((l) => l.text === '18.0 m'));
  const blank = buildSheet(listOf('1,A,,E,,100,Elbow 90,,', '2,A,,N,0,100,Elbow 90,,', '3,A,,E,5,100,,,', '4,A,,E,,100,,,'));
  assert.deepEqual(blank.labels.map((l) => l.text), ['?', '5.0 m + ?']);
});

test('the table: two or four fitting columns, notes, and the title and footer', () => {
  const simple = texts(buildSheet(ORDINARY.tank, { title: 'My title', footer: 'My footer', showRisers: false }));
  for (const t of ['Section', 'Floor', 'DN', 'Distance (m)', 'Bends', 'Tees', 'Pump to Point 1', '16.0', 'Riser lengths not included', 'My title', 'My footer']) assert.ok(simple.includes(t), t);
  const detailed = texts(buildSheet(ORDINARY.tank, { detailed: true }));
  for (const t of ['90\u00b0', '45\u00b0', 'straight', 'branch']) assert.ok(detailed.includes(t), t);
});

/** The line between the drawing and the table. */
const divide = (sheet) => sheet.items.find((i) => i.type === 'line' && i.width === 0.9 && i.color === INK && i.points[0][0] === 28
  && sheet.items.some((b) => b.fill === '#e6e8eb' && b.points[0][1] === i.points[0][1])).points[0][1];
const list = (n) => listOf(...Array.from({ length: n }, (_, i) => `${i + 1},F${i},,${i % 2 ? 'E' : 'N'},1,100,Elbow 90,,`));

test('a long table moves the dividing line up and the drawing shrinks; too many sections are said', () => {
  const short = buildSheet(list(3));
  const long = buildSheet(list(25));
  assert.ok(divide(long) < divide(short) - 200);
  assert.deepEqual(long.messages, []);
  inside(long, '25 sections');
  const tooLong = buildSheet(list(60));
  assert.match(tooLong.messages[0], /^The table has too many sections for one sheet: \d+ are not shown\.$/);
  inside(tooLong, '60 sections');
});

test('the grid is only above the table, which stands on the title block', () => {
  const sheet = buildSheet(ORDINARY.booster, { title: 'Sample' });
  const grid = sheet.items.filter((i) => i.type === 'line' && i.color === GRID);
  assert.ok(grid.length > 20);
  assert.ok(grid.every((l) => l.points.every(([, y]) => y >= 28 - 1e-6 && y <= divide(sheet) + 1e-6)));
  const rules = sheet.items.filter((i) => i.type === 'line' && i.width === 0.4 && i.color !== GRID);
  assert.ok(Math.abs(Math.max(...rules.map((l) => l.points[0][1])) - (814 - 46)) < 1e-6);
});

test('the title block has a cell for each word that is filled, and is left out when nothing is', () => {
  const words = (options) => texts(buildSheet(ORDINARY.tank, options));
  const all = words({ title: 'Sample set', project: 'Example house', date: '1 May', drawnBy: 'AB' });
  for (const t of ['Sample set', 'Project', 'Example house', 'Date', '1 May', 'Drawn by', 'AB']) assert.ok(all.includes(t), t);
  const some = words({ project: 'Example house', date: '  ' });
  assert.ok(some.includes('Project') && !some.includes('Date') && !some.includes('Drawn by'));
  assert.ok(divide(buildSheet(ORDINARY.tank)) > divide(buildSheet(ORDINARY.tank, { footer: 'Invented' })) + 45);
  inside(buildSheet(ORDINARY.tank, { title: 'long '.repeat(60), project: 'long '.repeat(60), date: 'x', drawnBy: 'y' }), 'long words');
});

test('a numbered point is a dot and a circle with the number; the table keeps the word', () => {
  const sheet = buildSheet(ORDINARY.tank);
  const point = sheet.labels.find((l) => l.text === 'Point 1');
  assert.equal(point.box.right - point.box.left, 14);
  const drawn = sheet.items.slice(sheet.under, sheet.over);
  assert.ok(!drawn.some((i) => i.type === 'text' && i.text.startsWith('Point')));
  assert.deepEqual(drawn.slice(...point.parts).map((i) => i.text ?? i.type), ['ellipse', '1']);
  assert.ok(drawn.some((i) => i.type === 'ellipse' && i.rx === 2 && i.cx === point.at[0] && i.cy === point.at[1]));
  assert.ok(texts(sheet).includes('Pump to Point 1'));
  assert.ok(texts(sheet).includes('Not to scale'));
});

test('a drawing that doesn\u2019t fit at 8 pt is said to be too large and still stays on the sheet', () => {
  const rows = listOf(...Array.from({ length: 40 }, (_, i) => `${i + 1},A,,E,100,100,,,`));
  const sheet = buildSheet(rows);
  assert.match(sheet.messages.join(), /too large/);
  inside(sheet, 'large');
});

test('random lists, and an empty one, stay on the sheet', () => {
  inside(buildSheet([]), 'empty');
  for (const rows of randomLists(150)) inside(buildSheet(rows, { detailed: true, showRisers: false }), JSON.stringify(rows));
});

/** The texts written on the first page of a PDF. */
async function pdfTexts(bytes) {
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPage(0).node.Contents();
  const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
  const stream = refs.map((r) => inflateSync(Buffer.from((doc.context.lookup(r) ?? r).contents)).toString('latin1')).join('\n');
  return [...stream.matchAll(/<([0-9A-F]*)> Tj/g)].map((m) => Buffer.from(m[1], 'hex').toString('latin1'));
}

test('the PDF opens at A4 and holds the table\u2019s texts; what its font can\u2019t show becomes "?"', async () => {
  const sheet = buildSheet(ORDINARY.booster, { title: 'Snow \u2603 set', footer: 'Invented' });
  const { bytes, replaced } = await sheetPdf(sheet);
  assert.deepEqual(replaced, ['\u2603']);
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 1);
  assert.deepEqual(doc.getPage(0).getSize(), PAGE);
  const found = await pdfTexts(bytes);
  for (const t of ['Snow ? set', 'Section', 'Pump to Point 1', 'Point 3 to Point 4', '10.0', '150', 'Invented']) assert.ok(found.includes(t), t);
});

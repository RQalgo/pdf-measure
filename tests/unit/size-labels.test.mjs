// Reading size labels from the text of a page. The text content is written by hand, the way PDF.js gives it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceInText, sizeInText, sizeLabels } from '../../js/pdf/size-labels.js';

/** The viewport transform of an upright page 600 points high, and of the same page turned by 90 degrees. */
const UPRIGHT = [1, 0, 0, -1, 0, 600];
const TURNED = [0, 1, 1, 0, 0, 0];

/** A text item with its baseline starting at (x, y) in PDF space, 10 points high, 6 points a letter. */
const item = (str, x, y) => ({ str, transform: [10, 0, 0, 10, x, y], width: 6 * str.length, height: 10 });
const read = (items, transform = UPRIGHT, visible) => sizeLabels({ items }, transform, visible);

test('the ways of writing a pipe size', () => {
  assert.equal(sizeInText('DN 25'), 25);
  assert.equal(sizeInText('dn65 TEST'), 65);
  assert.equal(sizeInText('65\u00d8'), 65);
  assert.equal(sizeInText('\u00d840 TEST'), 40);
  assert.equal(sizeInText('90mm DIA'), 90);
  assert.equal(sizeInText('\u2205125, SAMPLE'), 125);
});

test('what is not a pipe size', () => {
  assert.equal(sizeInText('1234mm DIA. x 5678mm'), null, 'a tank or an opening');
  assert.equal(sizeInText('1234mm DIA x 5678mm(H)'), null);
  assert.equal(sizeInText('\u22056.5 bolts'), null, 'too small, with a fraction');
  assert.equal(sizeInText('\u220512.5 bolts'), null, 'two figures and a fraction');
  assert.equal(sizeInText('ROOM 100'), null);
  assert.equal(sizeInText('7.00m FALL'), null);
  assert.equal(sizeInText('300 x 150 SAMPLE'), null);
  assert.equal(sizeInText('DN 5000'), null);
});

test('a count or a multiplier after a size does not hide it', () => {
  assert.equal(sizeInText('DN50 x 2'), 50);
  assert.equal(sizeInText('100\u00d8 x 2 OFF'), 100);
  assert.equal(sizeInText('DN100 AT 2 x 45 BENDS'), 100);
});

test('a symbol and a number in separate items are one label, in page space', () => {
  const [label, ...rest] = read([item('\u00d8', 100, 500), item('80', 106, 500)]);
  assert.equal(rest.length, 0);
  assert.equal(label.dn, 80);
  assert.deepEqual([Math.round(label.ux), Math.round(label.uy), Math.round(label.half), Math.round(label.h)], [1, 0, 9, 10]);
  assert.ok(Math.abs(label.x - 109) < 1e-6, 'the middle of the text');
  assert.ok(Math.abs(label.y - 96.4) < 1e-6, 'a little above the baseline, y down');
});

test('on a rotated page the reading direction turns with it', () => {
  const [label] = read([item('DN 40', 100, 500)], TURNED);
  assert.deepEqual([Math.round(label.ux), Math.round(label.uy)], [0, 1]);
  assert.ok(label.y > 100 && label.x > 500);
});

test('text on a hidden layer is not read', () => {
  const items = [{ type: 'beginMarkedContentProps', id: 'layer1' }, item('DN 25', 0, 100), { type: 'endMarkedContent' }, item('DN 32', 0, 300)];
  assert.deepEqual(read(items, UPRIGHT, (group) => group.id !== 'layer1').map((l) => l.dn), [32]);
  assert.deepEqual(read(items).map((l) => l.dn), [25, 32]);
});

test('a second line under a label makes its block taller on that side', () => {
  const [label, ...rest] = read([item('\u2205125, SAMPLE', 100, 500), item('7.00m FALL', 100, 488)]);
  assert.equal(rest.length, 0);
  assert.equal(label.up, 5);
  assert.ok(label.down > 15);
});

test('longer numbers, other things than pipes and long texts give no size', () => {
  assert.equal(sizeInText('1,200\u00d8'), null, 'not 200');
  assert.equal(sizeInText('1,200mm DIA'), null);
  assert.equal(sizeInText('\u00d812,000'), null);
  assert.equal(sizeInText('\u00d8100, SAMPLE'), 100);
  assert.equal(sizeInText('\u00d8100 TO MANHOLE'), 100);
  assert.equal(sizeInText('DIA 100'), 100);
  assert.equal(sizeInText('DIA. 80 TEST'), 80);
  assert.equal(sizeInText('MEDIA 100'), null);
  for (const text of ['REBAR \u00d816', '\u00d812 BOLTS', '150\u00d8 HOLE', '\u00d8100x5', '100\u00d8x5', 'DN100\u00d75']) assert.equal(sizeInText(text), null, text);
  assert.equal(sizeInText(`${'A '.repeat(100)}DN 100`), null);
});

test('the service named after the size is read', () => {
  assert.deepEqual(['Ø40 TEST', 'Ø777 mm ABC X/Y', 'Ø40QR', 'Ø55MM ZED LOW', '90mm DIA OPQ', 'DN 65', 'Ø40 to riser'].map(serviceInText), ['TEST', 'ABC', 'QR', 'ZED', 'OPQ', null, null]);
});

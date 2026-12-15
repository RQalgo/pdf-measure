import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ScaleError, checkScale, comparePageSize, describeScale, formatSizeMm, isoName, metres, mmToPt, nFromFactor,
  nFromRatio, nFromReference, paperMm, parseLength, parseRatio, ptToMm, realMm,
} from '../../js/core/scale.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ScaleError, String(e)); assert.ok(e.message.length > 5); return e.code; } return null; };

test('unit conversions', () => {
  near(ptToMm(72), 25.4);
  near(mmToPt(25.4), 72);
  near(mmToPt(ptToMm(123.456)), 123.456);
  near(paperMm([{ x: 0, y: 0 }, { x: 72, y: 0 }, { x: 72, y: 72 }]), 50.8);
  assert.equal(paperMm([]), 0);
});

test('worked examples from the plan', () => {
  near(metres(238.1102, 100), 8.4, 1e-4);
  near(realMm(65.9, 200), 4650, 1);
  near(realMm(238.1102362, 100), 8400, 1e-3);
});

test('N from two reference points', () => {
  const a = { x: 100, y: 50 };
  const b = { x: 100 + 238.1102362, y: 50 };
  near(nFromReference(a, b, 8400), 100, 1e-6);
  near(nFromReference(b, a, 8400), 100, 1e-6);
  near(nFromReference({ x: 0, y: 0 }, { x: 3, y: 4 }, 100), 100 / ptToMm(5));
});

test('N from a reference is rejected for bad input', () => {
  const a = { x: 0, y: 0 };
  assert.equal(code(() => nFromReference(a, { x: 1, y: 0 }, 1000)), 'points-too-close');
  assert.equal(code(() => nFromReference(a, a, 1000)), 'points-too-close');
  assert.equal(code(() => nFromReference(a, { x: 100, y: 0 }, 0)), 'length-not-positive');
  assert.equal(code(() => nFromReference(a, { x: 100, y: 0 }, -5)), 'length-not-positive');
  assert.equal(code(() => nFromReference(a, { x: 100, y: 0 }, NaN)), 'length-not-positive');
  assert.equal(code(() => nFromReference(a, { x: NaN, y: 0 }, 100)), 'points-too-close');
});

test('N from a ratio or a factor', () => {
  assert.equal(nFromRatio(100), 100);
  assert.equal(nFromRatio(0.5), 0.5);
  for (const bad of [0, -1, NaN, Infinity, '100', null]) assert.equal(code(() => nFromRatio(bad)), 'ratio-invalid');
  near(nFromFactor(1, 100), 100);
  near(nFromFactor(2.5, 250), 100);
  assert.equal(code(() => nFromFactor(0, 5)), 'factor-invalid');
  assert.equal(code(() => nFromFactor(5, -1)), 'factor-invalid');
});

test('checkScale accepts a close second dimension and rejects a wrong one', () => {
  const a = { x: 0, y: 0 };
  const pt = (mm, n) => mmToPt(mm / n);
  const good = checkScale(a, { x: pt(8400, 100), y: 0 }, 8400, 100);
  assert.equal(good.ok, true);
  near(good.measuredMm, 8400, 1e-6);
  near(good.diffMm, 0, 1e-6);
  near(good.diffPct, 0, 1e-9);
  const slightly = checkScale(a, { x: pt(8400 * 1.008, 100), y: 0 }, 8400, 100);
  assert.equal(slightly.ok, true);
  near(slightly.diffPct, 0.8, 1e-9);
  const off = checkScale(a, { x: pt(8400 * 1.02, 100), y: 0 }, 8400, 100);
  assert.equal(off.ok, false);
  assert.ok(off.diffMm > 0);
  const short = checkScale(a, { x: pt(8400 * 0.95, 100), y: 0 }, 8400, 100);
  assert.equal(short.ok, false);
  assert.ok(short.diffPct < 0);
});

test('checkScale tolerance is the larger of 1% and 0.5 mm on paper', () => {
  const a = { x: 0, y: 0 };
  const pt = (mm, n) => mmToPt(mm / n);
  // short dimension at 1:100: 1% is 20 mm but 0.5 mm on paper is 50 mm
  const small = checkScale(a, { x: pt(2040, 100), y: 0 }, 2000, 100);
  near(small.toleranceMm, 50, 1e-9);
  assert.equal(small.ok, true, '40 mm out on a 2 m dimension is within a click');
  assert.equal(checkScale(a, { x: pt(2060, 100), y: 0 }, 2000, 100).ok, false);
  // long dimension: 1% dominates
  const long = checkScale(a, { x: pt(50000, 100), y: 0 }, 50500, 100);
  near(long.toleranceMm, 505, 1e-9);
  assert.equal(long.ok, true);
  assert.equal(code(() => checkScale(a, a, 0, 100)), 'length-not-positive');
  assert.equal(code(() => checkScale(a, a, 1000, 0)), 'ratio-invalid');
});

test('parseLength: plain numbers and metric units', () => {
  const cases = [
    ['8400', 8400], ['8,400', 8400], ['8400mm', 8400], ['8400 mm', 8400], ['8.4 m', 8400], ['8.4m', 8400],
    ['84 cm', 840], ['  8400  ', 8400], ['8 400', 8400], ['1,234,567', 1234567], ['1,234.5', 1234.5],
    ['1.234,5', 1234.5], ['0.5', 0.5], ['.5 m', 500], ['8.400', 8.4], ['8.4 METRES', 8400], ['12 Mm', 12], ['8400.0', 8400],
  ];
  for (const [text, mm] of cases) near(parseLength(text), mm, 1e-9);
  near(parseLength('8.4', 'm'), 8400);
  near(parseLength('84', 'cm'), 840);
  near(parseLength('8,400', 'm'), 8400000);
});

test('parseLength: feet and inches', () => {
  const ft = 304.8;
  const cases = [
    [`27'6"`, 27.5 * ft], [`27' 6"`, 27.5 * ft], ['27 ft 6 in', 27.5 * ft], ['27ft 6in', 27.5 * ft], [`27'-6"`, 27.5 * ft],
    ['27 ft', 27 * ft], [`27'`, 27 * ft], ['5.23 in', 5.23 * 25.4], ['5.23"', 5.23 * 25.4], ['18.36 in', 18.36 * 25.4],
    ['6 inches', 152.4], [`3' 6 1/2"`, (3 * 12 + 6.5) * 25.4], ['1/2"', 12.7], ['2 feet 3 inches', 27 * 25.4],
    ['27′6″', 27.5 * ft],
  ];
  for (const [text, mm] of cases) near(parseLength(text), mm, 1e-9);
  near(parseLength('5.23', 'in'), 5.23 * 25.4);
  near(parseLength('3', 'ft'), 3 * ft);
});

test('parseLength: a lone comma is thousands only when three digits follow', () => {
  assert.equal(parseLength('8,400'), 8400);
  assert.equal(parseLength('12,345'), 12345);
  for (const text of ['8,4', '8,40', '8,4000', '0,5', '8,4 m', '12345,6']) {
    assert.equal(code(() => parseLength(text)), 'ambiguous-comma', text);
  }
  for (const text of ['8,,400', '8,40,0', '1,23,456', ',400', '8,']) {
    assert.equal(code(() => parseLength(text)), 'bad-number', text);
  }
});

test('parseLength rejects nonsense, negatives and zero with a code', () => {
  const cases = [
    ['', 'empty'], ['   ', 'empty'], ['abc', 'bad-number'], ['m', 'bad-number'], ['8.4.2', 'bad-number'], ['8..4', 'bad-number'],
    ['5.', 'bad-number'], ['1e5', 'bad-number'], ['8400 parsecs', 'unknown-unit'], ['8 4', 'bad-number'],
    ['-8400', 'negative'], ['-8.4 m', 'negative'], ['−8 m', 'negative'], ['0', 'zero'], ['0 m', 'zero'], ['0.00', 'zero'],
    [`0'0"`, 'zero'], ['--5', 'bad-number'], ['8400 mm mm', 'bad-number'], ['1/0"', 'bad-number'],
  ];
  for (const [text, expected] of cases) assert.equal(code(() => parseLength(text)), expected, JSON.stringify(text));
  assert.equal(code(() => parseLength(undefined)), 'empty');
  assert.equal(code(() => parseLength('5', 'yards')), 'unknown-unit');
});

test('parseRatio', () => {
  const cases = [['100', 100], ['1:100', 100], ['1 : 100', 100], ['1/100', 100], [' 1:100 ', 100], ['2:1', 0.5], ['1:141.4', 141.4],
    ['1:1,000', 1000], ['1:1', 1], ['5:1', 0.2], ['1 / 50', 50], ['0.5', 0.5]];
  for (const [text, n] of cases) near(parseRatio(text), n, 1e-12);
  const bad = [['', 'empty'], ['1:', 'ratio-invalid'], [':100', 'ratio-invalid'], ['1:2:3', 'ratio-invalid'], ['1:0', 'ratio-invalid'],
    ['0:1', 'ratio-invalid'], ['0', 'ratio-invalid'], ['abc', 'bad-number'], ['1:abc', 'bad-number'], ['-100', 'bad-number'], ['1:1,5', 'ambiguous-comma']];
  for (const [text, expected] of bad) assert.equal(code(() => parseRatio(text)), expected, JSON.stringify(text));
});

test('describeScale text and nearest standard suggestion', () => {
  assert.deepEqual(describeScale(100), { text: '1:100', nearest: null });
  assert.deepEqual(describeScale(141.42135), { text: '1:141.4', nearest: null });
  assert.deepEqual(describeScale(100.3), { text: '1:100.3', nearest: 100 });
  assert.deepEqual(describeScale(99.6), { text: '1:99.6', nearest: 100 });
  assert.deepEqual(describeScale(100.0000001), { text: '1:100', nearest: null });
  assert.deepEqual(describeScale(100.04), { text: '1:100', nearest: null }, 'reads as 100 already');
  assert.deepEqual(describeScale(102), { text: '1:102', nearest: null }, 'beyond 0.5%');
  assert.deepEqual(describeScale(49.8), { text: '1:49.8', nearest: 50 });
  assert.deepEqual(describeScale(2.51), { text: '1:2.51', nearest: null });
  assert.deepEqual(describeScale(5.01), { text: '1:5.01', nearest: 5 });
  assert.deepEqual(describeScale(1000.4 + 3), { text: '1:1003.4', nearest: 1000 });
  assert.deepEqual(describeScale(75.2), { text: '1:75.2', nearest: 75 });
  assert.deepEqual(describeScale(0.5), { text: '2:1', nearest: null });
  assert.equal(describeScale(1 / 3).text, '3:1');
  assert.equal(describeScale(123.456789).text, '1:123.5');
  assert.ok(!/\.\d{3,}/.test(describeScale(Math.PI * 33.3333333).text));
  assert.equal(code(() => describeScale(0)), 'ratio-invalid');
});

test('ISO names in either orientation with a small tolerance', () => {
  assert.equal(isoName(2383.94, 3370.39), 'A0');
  assert.equal(isoName(3370.39, 2383.94), 'A0');
  assert.equal(isoName(1683.78, 2383.94), 'A1');
  assert.equal(isoName(1190.55, 1683.78), 'A2');
  assert.equal(isoName(841.89, 1190.55), 'A3');
  assert.equal(isoName(1190.55, 841.89), 'A3');
  assert.equal(isoName(595.28, 841.89), 'A4');
  assert.equal(isoName(mmToPt(212), mmToPt(295)), 'A4', 'a couple of mm out');
  assert.equal(isoName(mmToPt(220), mmToPt(297)), null);
  assert.equal(isoName(612, 792), null, 'US Letter');
  assert.equal(isoName(1500, 1200), null);
});

test('size text', () => {
  assert.equal(formatSizeMm(2383.94, 3370.39), '841 × 1189 mm');
  assert.equal(formatSizeMm(841.89, 595.28), '297 × 210 mm');
});

test('comparePageSize', () => {
  const A4 = { width: 595.28, height: 841.89 };
  const A3 = { width: 841.89, height: 1190.55 };
  const A1 = { width: 1683.78, height: 2383.94 };
  assert.equal(comparePageSize(A4, A4).kind, 'same');
  assert.equal(comparePageSize(A4, { width: A4.height, height: A4.width }).kind, 'same', 'rotated sheet');
  assert.equal(comparePageSize(A4, { width: 590, height: 838 }).kind, 'same', 'small plot margin');
  assert.equal(comparePageSize(A3, { width: 841.89 - 6, height: 1190.55 - 6 }).kind, 'same');
  const r = comparePageSize(A3, A1);
  assert.equal(r.kind, 'resized');
  near(r.ratio, 2, 0.01);
  const half = comparePageSize(A3, A4);
  assert.equal(half.kind, 'resized');
  near(half.ratio, 1 / Math.SQRT2, 0.01);
  const landscapeA1 = comparePageSize(A3, { width: A1.height, height: A1.width });
  assert.equal(landscapeA1.kind, 'resized');
  near(landscapeA1.ratio, 2, 0.01);
  assert.equal(comparePageSize(A4, { width: 612, height: 792 }).kind, 'different');
  assert.equal(comparePageSize(A4, { width: 842, height: 842 }).kind, 'different');
  assert.equal(comparePageSize(A4, { width: 0, height: 0 }).kind, 'different');
});

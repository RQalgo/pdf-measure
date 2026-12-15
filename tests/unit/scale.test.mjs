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
  assert.deepEqual(Object.keys(nFromReference(a, b, 8400)).sort(), ['n', 'shortReference']);
  near(nFromReference(a, b, 8400).n, 100, 1e-6);
  near(nFromReference(b, a, 8400).n, 100, 1e-6);
  assert.equal(nFromReference(a, b, 8400).shortReference, false);
  near(nFromReference({ x: 0, y: 0 }, { x: 30, y: 40 }, 100).n, 100 / ptToMm(50));
});

test('references under 10 mm of paper are refused and 10 to 25 mm carry a warning flag', () => {
  const a = { x: 0, y: 0 };
  const at = (mm) => ({ x: mmToPt(mm), y: 0 });
  assert.equal(code(() => nFromReference(a, at(9.9), 1000)), 'points-too-close');
  assert.equal(code(() => nFromReference(a, at(1), 1000)), 'points-too-close');
  assert.equal(nFromReference(a, at(10.01), 1000).shortReference, true);
  assert.equal(nFromReference(a, at(24.9), 1000).shortReference, true);
  assert.equal(nFromReference(a, at(25.1), 1000).shortReference, false);
});

test('N from a reference is rejected for bad input', () => {
  const a = { x: 0, y: 0 };
  assert.equal(code(() => nFromReference(a, { x: 20, y: 0 }, 1000)), 'points-too-close');
  assert.equal(code(() => nFromReference(a, a, 1000)), 'points-too-close');
  assert.equal(code(() => nFromReference(a, { x: 100, y: 0 }, 0)), 'length-not-positive');
  assert.equal(code(() => nFromReference(a, { x: 100, y: 0 }, -5)), 'length-not-positive');
  assert.equal(code(() => nFromReference(a, { x: 100, y: 0 }, NaN)), 'length-not-positive');
  assert.equal(code(() => nFromReference(a, { x: NaN, y: 0 }, 100)), 'points-too-close');
});

test('N from a ratio or a factor', () => {
  assert.equal(nFromRatio(100), 100);
  assert.equal(nFromRatio(0.5), 0.5);
  for (const bad of [0, -1, NaN, Infinity, '100', null, 0.001, 1e6]) assert.equal(code(() => nFromRatio(bad)), 'ratio-invalid');
  near(nFromFactor(1, 100), 100);
  near(nFromFactor(2.5, 250), 100);
  assert.equal(code(() => nFromFactor(0, 5)), 'factor-invalid');
  assert.equal(code(() => nFromFactor(5, -1)), 'factor-invalid');
  assert.equal(code(() => nFromFactor(1e-9, 1e9)), 'factor-invalid');
});

test('checkScale accepts a close second dimension and rejects a wrong one', () => {
  const a = { x: 0, y: 0 };
  const pt = (mm, n) => mmToPt(mm / n);
  const good = checkScale(a, { x: pt(8400, 100), y: 0 }, 8400, 100);
  assert.equal(good.status, 'ok');
  assert.equal(good.shortReference, false);
  near(good.measuredMm, 8400, 1e-6);
  near(good.diffMm, 0, 1e-6);
  near(good.diffPct, 0, 1e-9);
  const slightly = checkScale(a, { x: pt(8400 * 1.008, 100), y: 0 }, 8400, 100);
  assert.equal(slightly.status, 'ok');
  near(slightly.diffPct, 0.8, 1e-9);
  const off = checkScale(a, { x: pt(8400 * 1.02, 100), y: 0 }, 8400, 100);
  assert.equal(off.status, 'off');
  assert.ok(off.diffMm > 0);
  const short = checkScale(a, { x: pt(8400 * 0.95, 100), y: 0 }, 8400, 100);
  assert.equal(short.status, 'off');
  assert.ok(short.diffPct < 0);
});

test('checkScale cannot pass with nothing measured or a dimension too short to tell', () => {
  const a = { x: 0, y: 0 };
  const pt = (mm, n) => mmToPt(mm / n);
  assert.equal(checkScale(a, a, 5000, 100).status, 'too-short', 'same point twice');
  assert.equal(checkScale(a, a, 50, 100).status, 'too-short');
  assert.equal(checkScale(a, { x: pt(900, 100), y: 0 }, 1000, 100).status, 'too-short', '9 mm on paper, even if close');
  assert.equal(checkScale(a, { x: pt(500, 100), y: 0 }, 500, 100).status, 'too-short', '5 mm on paper');
  const twenty = checkScale(a, { x: pt(2000, 100), y: 0 }, 2000, 100);
  assert.equal(twenty.status, 'ok');
  assert.equal(twenty.shortReference, true, '20 mm on paper: usable, flagged');
  // a wrong measurement that is too short is not reported as off either
  assert.equal(checkScale(a, { x: pt(100, 100), y: 0 }, 5000, 100).status, 'too-short');
});

test('checkScale tolerance is the larger of 1% and 0.5 mm on paper', () => {
  const a = { x: 0, y: 0 };
  const pt = (mm, n) => mmToPt(mm / n);
  // 40 mm paper dimension at 1:100: 1% is 40 mm but 0.5 mm on paper is 50 mm
  const small = checkScale(a, { x: pt(4040, 100), y: 0 }, 4000, 100);
  near(small.toleranceMm, 50, 1e-9);
  assert.equal(small.status, 'ok', '40 mm out on a 4 m dimension is within a click');
  assert.equal(checkScale(a, { x: pt(4060, 100), y: 0 }, 4000, 100).status, 'off');
  const long = checkScale(a, { x: pt(50000, 100), y: 0 }, 50500, 100);
  near(long.toleranceMm, 505, 1e-9);
  assert.equal(long.status, 'ok');
  assert.equal(checkScale(a, { x: pt(50000, 100), y: 0 }, 50600, 100).status, 'off');
  assert.equal(code(() => checkScale(a, a, 0, 100)), 'length-not-positive');
  assert.equal(code(() => checkScale(a, a, 1000, 0)), 'ratio-invalid');
});

test('parseLength: plain numbers and metric units', () => {
  const cases = [
    ['8400', 8400], ['8,400', 8400], ['8400mm', 8400], ['8400 mm', 8400], ['8.4 m', 8400], ['8.4m', 8400],
    ['84 cm', 840], ['  8400  ', 8400], ['8 400', 8400], ['1,234,567', 1234567], ['1,234.5', 1234.5],
    ['0.5', 0.5], ['.5 m', 500], ['8.400 m', 8400], ['8.4 METRES', 8400], ['12 Mm', 12], ['8400.0', 8400], ['8.40', 8.4],
    ['1.250 m', 1250], ['5.230 in', 5.23 * 25.4], ['8,400 mm', 8400],
  ];
  for (const [text, mm] of cases) near(parseLength(text), mm, 1e-9);
  near(parseLength('8.4', 'm'), 8400);
  near(parseLength('84', 'cm'), 840);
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

test('parseLength: commas and dots that could be read two ways are refused with an example', () => {
  assert.equal(parseLength('8,400'), 8400);
  assert.equal(parseLength('12,345'), 12345);
  for (const text of ['8,4', '8,40', '8,4000', '0,5', '8,4 m', '12345,6', '0,500', '0,400', '0,500 m', '00,500', '8,400 m', '8,400 cm', '8,400 ft', '8,400 in']) {
    const e = (() => { try { parseLength(text); } catch (err) { return err; } return null; })();
    assert.equal(e?.code, 'ambiguous-comma', text);
    assert.match(e.message, /for example|use a dot/i, text);
  }
  assert.equal(code(() => parseLength('8,400', 'm')), 'ambiguous-comma', 'default unit m');
  assert.equal(code(() => parseLength('8 400 m')), 'ambiguous-comma');
  for (const text of ['8.400', '8.400 mm', '1.250', '0.500', '8400.000']) assert.equal(code(() => parseLength(text)), 'ambiguous-dot', text);
  assert.equal(code(() => parseLength('8.400', 'm')), null, 'a dot with three digits is a decimal in metres');
  for (const text of ['1.234,5', '8,,400', '8,40,0', '1,23,456', ',400', '8,']) {
    assert.ok(['bad-number', 'ambiguous-comma'].includes(code(() => parseLength(text))), text);
  }
  for (const text of ['8,,400', '8,40,0', '1,23,456', ',400', '8,']) assert.equal(code(() => parseLength(text)), 'bad-number', text);
});

test('parseLength: feet and inches must be unambiguous', () => {
  for (const text of [`8'400`, `27'18"`, `27'12"`, `5'12 in`, `27 ft 13 in`]) assert.equal(code(() => parseLength(text)), 'bad-inches', text);
  for (const text of [`27.5'6"`, `27.5 ft 6 in`, `6.5 1/2"`]) assert.equal(code(() => parseLength(text)), 'bad-number', text);
  near(parseLength(`27'11"`), (27 * 12 + 11) * 25.4);
  near(parseLength(`27'11.5"`), (27 * 12 + 11.5) * 25.4);
  near(parseLength('27.5 ft'), 27.5 * 304.8);
  near(parseLength('6 1/2"'), 6.5 * 25.4);
});

test('parseLength refuses numbers that overflow', () => {
  assert.equal(code(() => parseLength('9'.repeat(400))), 'bad-number');
  assert.equal(code(() => parseLength(`${'9'.repeat(400)} m`)), 'bad-number');
  assert.equal(code(() => parseLength('1'.repeat(307) + ' ft')), 'bad-number');
});

test('parseLength rejects nonsense, negatives and zero with a code', () => {
  const cases = [
    ['', 'empty'], ['   ', 'empty'], ['abc', 'bad-number'], ['m', 'bad-number'], ['8.4.2', 'bad-number'], ['8..4', 'bad-number'],
    ['5.', 'bad-number'], ['1e5', 'bad-number'], ['8400 parsecs', 'unknown-unit'], ['8 4', 'bad-number'], ['1'.repeat(400), 'bad-number'],
    ['-8400', 'negative'], ['-8.4 m', 'negative'], ['−8 m', 'negative'], ['0', 'zero'], ['0 m', 'zero'], ['0.00', 'zero'],
    [`0'0"`, 'zero'], ['--5', 'bad-number'], ['8400 mm mm', 'bad-number'], ['1/0"', 'bad-number'],
  ];
  for (const [text, expected] of cases) assert.equal(code(() => parseLength(text)), expected, JSON.stringify(text));
  assert.equal(code(() => parseLength(undefined)), 'empty');
  assert.equal(code(() => parseLength('5', 'yards')), 'unknown-unit');
});

test('parseRatio', () => {
  const cases = [['100', 100], ['1:100', 100], ['1 : 100', 100], ['1/100', 100], [' 1:100 ', 100], ['2:1', 0.5], ['1:141.4', 141.4],
    ['1:1,000', 1000], ['1:1', 1], ['1:1.25', 1.25], ['1:0.5', 0.5], ['100:1', 0.01], ['5:1', 0.2], ['1 / 50', 50], ['0.5', 0.5]];
  for (const [text, n] of cases) near(parseRatio(text), n, 1e-12);
  const bad = [['', 'empty'], ['1:', 'ratio-invalid'], [':100', 'ratio-invalid'], ['1:2:3', 'ratio-invalid'], ['1:0', 'ratio-invalid'],
    ['0:1', 'ratio-invalid'], ['0', 'ratio-invalid'], ['abc', 'bad-number'], ['1:abc', 'bad-number'], ['-100', 'bad-number'], ['1:1,5', 'ambiguous-comma'],
    ['1:1.000', 'ambiguous-dot'], ['1:1.250', 'ambiguous-dot'], ['1:0,100', 'ambiguous-comma'], ['1:141.421', 'ambiguous-dot'],
    ['1:' + '9'.repeat(400), 'bad-number'], ['1:1000000', 'ratio-invalid'],
    ['1000:1', 'ratio-invalid'], ['1:0.001', 'ambiguous-dot'], ['1:0.002', 'ambiguous-dot'], ['1:0.0001', 'ratio-invalid']];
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

test('ISO tolerance is a few mm and no more', () => {
  const a4 = (dw, dh) => isoName(mmToPt(210 + dw), mmToPt(297 + dh));
  assert.equal(a4(2.9, -2.9), 'A4');
  assert.equal(a4(-2.9, 2.9), 'A4');
  assert.equal(a4(3.5, 0), null);
  assert.equal(a4(0, -3.5), null);
  assert.equal(a4(5, 5), null);
  assert.equal(a4(9, 9), null);
});

test('typed-ratio hints show a ratio example, not a length', () => {
  for (const text of ['1:100 @ A1', 'abc', '1:x']) {
    const e = (() => { try { parseRatio(text); } catch (err) { return err; } return null; })();
    assert.ok(e, text);
    assert.match(e.message, /1:100/);
    assert.doesNotMatch(e.message, /27'6/);
  }
});

test('size text', () => {
  assert.equal(formatSizeMm(2383.94, 3370.39), '841 × 1189 mm');
  assert.equal(formatSizeMm(841.89, 595.28), '297 × 210 mm');
});

test('comparePageSize', () => {
  const A4 = { width: 595.28, height: 841.89 };
  const A3 = { width: 841.89, height: 1190.55 };
  const A1 = { width: 1683.78, height: 2383.94 };
  assert.deepEqual(comparePageSize(A4, A4), { kind: 'same', ratio: 1 });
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

test('comparePageSize reports the real ratio for same and does not depend on argument order', () => {
  const mm = (w, h) => ({ width: mmToPt(w), height: mmToPt(h) });
  const big = mm(841, 594);
  const small = mm(832.6, 594); // 8.4 mm narrower: inside 1% of the larger page
  const ab = comparePageSize(big, small);
  const ba = comparePageSize(small, big);
  assert.equal(ab.kind, 'same');
  assert.equal(ba.kind, 'same');
  assert.ok(ab.ratio < 1 && ab.ratio > 0.99, `ratio ${ab.ratio}`);
  near(ab.ratio * ba.ratio, 1, 0.001);
  // an A1 plot cropped by a 10 mm margin is resized by about 0.97: callers warn, they must not rescale N
  const cropped = comparePageSize(mm(841, 594), mm(821, 574));
  assert.equal(cropped.kind, 'resized');
  near(cropped.ratio, 0.971, 0.002);
});

test('comparePageSize tolerances: same up to 1% or 3 mm, resize shape up to 2%', () => {
  const mm = (w, h) => ({ width: mmToPt(w), height: mmToPt(h) });
  const base = mm(1000, 700);
  assert.equal(comparePageSize(base, mm(1009, 700)).kind, 'same');
  assert.notEqual(comparePageSize(base, mm(1025, 700)).kind, 'same', '2.5% is not the same size');
  assert.equal(comparePageSize(base, mm(2000, 1400 * 1.015)).kind, 'resized');
  assert.equal(comparePageSize(base, mm(2000, 1400 * 1.08)).kind, 'different', '8% shape change');
  assert.equal(comparePageSize(base, mm(2000, 1400 * 1.03)).kind, 'different', '3% shape change');
});

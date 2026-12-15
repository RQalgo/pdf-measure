import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatCount, formatMetres, formatMm, formatPaperMm, formatPercent, roundHalf } from '../../js/core/format.js';

test('metres with two decimals', () => {
  assert.equal(formatMetres(13.28), '13.28 m');
  assert.equal(formatMetres(8.4), '8.40 m');
  assert.equal(formatMetres(0), '0.00 m');
  assert.equal(formatMetres(1234.5), '1,234.50 m');
  assert.equal(formatMetres(46.634), '46.63 m');
  assert.equal(formatMetres(46.636), '46.64 m');
  assert.equal(formatMetres(1.5, 1), '1.5 m');
});

test('rounds half away from zero on the decimal value', () => {
  assert.equal(formatMetres(1.005), '1.01 m');
  assert.equal(formatMetres(2.675), '2.68 m');
  assert.equal(formatMetres(0.125), '0.13 m');
  assert.equal(formatMetres(-0.125), '-0.13 m');
  assert.equal(formatMm(2.5), '3 mm');
  assert.equal(formatMm(-2.5), '-3 mm');
  assert.equal(formatMm(0.49999), '0 mm');
  assert.equal(roundHalf(1.45, 1), 1.5);
  assert.equal(roundHalf(1e-7, 3), 0);
  assert.equal(roundHalf(Infinity), Infinity);
});

test('never prints a negative zero', () => {
  assert.equal(formatMetres(-0), '0.00 m');
  assert.equal(formatMetres(-0.004), '0.00 m');
  assert.equal(formatMetres(-0.0049999), '0.00 m');
  assert.equal(formatMm(-0.4), '0 mm');
  assert.equal(formatPaperMm(-0.04), '0.0 mm');
  assert.equal(formatPercent(-0.04), '0.0%');
  assert.equal(formatPercent(-0.04, { signed: true }), '0.0%');
  assert.equal(formatCount(-0.2), '0');
  assert.equal(formatMetres(-0.006), '-0.01 m');
});

test('whole mm with thousands separators', () => {
  assert.equal(formatMm(8400), '8,400 mm');
  assert.equal(formatMm(72725), '72,725 mm');
  assert.equal(formatMm(999.5), '1,000 mm');
  assert.equal(formatMm(1234567.4), '1,234,567 mm');
  assert.equal(formatMm(950), '950 mm');
  assert.equal(formatMm(-12345), '-12,345 mm');
});

test('paper mm with one decimal', () => {
  assert.equal(formatPaperMm(84), '84.0 mm');
  assert.equal(formatPaperMm(84.05), '84.1 mm');
  assert.equal(formatPaperMm(1234.56), '1,234.6 mm');
});

test('percentages', () => {
  assert.equal(formatPercent(1.234), '1.2%');
  assert.equal(formatPercent(1.25), '1.3%');
  assert.equal(formatPercent(0), '0.0%');
  assert.equal(formatPercent(12, { digits: 0 }), '12%');
  assert.equal(formatPercent(0.4, { signed: true }), '+0.4%');
  assert.equal(formatPercent(-0.4, { signed: true }), '-0.4%');
  assert.equal(formatPercent(0.04, { signed: true }), '0.0%');
});

test('counts', () => {
  assert.equal(formatCount(3), '3');
  assert.equal(formatCount(1234), '1,234');
  assert.equal(formatCount(1, 'elbow'), '1 elbow');
  assert.equal(formatCount(0, 'elbow'), '0 elbows');
  assert.equal(formatCount(2, 'elbow'), '2 elbows');
  assert.equal(formatCount(2, 'valve', 'valves'), '2 valves');
  assert.equal(formatCount(2, 'tee'), '2 tees');
  assert.equal(formatCount(1500, 'pipe', 'pipes'), '1,500 pipes');
});

test('missing or invalid values show a dash, never NaN', () => {
  for (const v of [null, undefined, NaN, Infinity, '5']) {
    for (const f of [formatMetres, formatMm, formatPaperMm, formatPercent, formatCount]) {
      assert.equal(f(v), '—');
    }
  }
});

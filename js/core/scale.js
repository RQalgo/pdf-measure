// Pure scale maths. Every scale is reduced to one number N, as in 1:N, so that
//   paper mm = points * 25.4 / 72        real mm = paper mm * N
// Functions that cannot give a sensible answer throw a ScaleError whose `code` is stable (for code to branch on)
// and whose `message` is plain English ready to show to the user.

import { distance } from './geometry.js';

export const MM_PER_INCH = 25.4;
export const PT_PER_INCH = 72;

/** Reference points closer than this on paper (points, about 1 mm) are rejected: the scale would be mostly click noise. */
export const MIN_REFERENCE_PT = 3;

/** Scale check tolerance: the larger of this percentage of the expected length ... */
export const CHECK_TOLERANCE_PCT = 1;
/** ... and this many millimetres on paper (about the precision of a mouse click on a zoomed drawing), times N. */
export const CHECK_TOLERANCE_PAPER_MM = 0.5;

/** Scales offered as a suggestion by describeScale. */
export const STANDARD_SCALES = [1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 10000];
/** describeScale suggests a standard scale when N is within this fraction of it. */
export const NEAREST_TOLERANCE = 0.005;

export class ScaleError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = 'ScaleError';
    this.code = code;
  }
}

// ------------------------------------------------------------------ units

/** @param {number} pt @returns {number} millimetres on paper */
export const ptToMm = (pt) => (pt * MM_PER_INCH) / PT_PER_INCH;
/** @param {number} mm @returns {number} points */
export const mmToPt = (mm) => (mm * PT_PER_INCH) / MM_PER_INCH;

/**
 * Length of a polyline on paper, in mm.
 * @param {{ x: number, y: number }[]} points
 */
export function paperMm(points) {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += distance(points[i - 1], points[i]);
  return ptToMm(sum);
}

const isPositive = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * Real length in mm of a length measured on the page. @param {number} lengthPt @param {number} n
 * @returns {number}
 */
export function realMm(lengthPt, n) {
  return ptToMm(lengthPt) * n;
}

/** Real length in metres of a length measured on the page. @param {number} lengthPt @param {number} n */
export function metres(lengthPt, n) {
  return realMm(lengthPt, n) / 1000;
}

// ------------------------------------------------------------------ making N

/**
 * N from two clicked points and the real distance between them.
 * Codes: `points-too-close`, `length-not-positive`.
 * @param {{ x: number, y: number }} a @param {{ x: number, y: number }} b @param {number} lengthMm
 */
export function nFromReference(a, b, lengthMm) {
  if (!isPositive(lengthMm)) throw new ScaleError('length-not-positive', 'The known length must be more than zero.');
  const pt = distance(a, b);
  if (!(pt >= MIN_REFERENCE_PT)) {
    throw new ScaleError('points-too-close', 'The two points are too close together. Pick two points further apart, ideally the ends of a long dimension.');
  }
  return lengthMm / ptToMm(pt);
}

/**
 * N from a ratio value such as 100 for 1:100 (0.5 for 2:1). Code: `ratio-invalid`.
 * @param {number} value
 */
export function nFromRatio(value) {
  if (!isPositive(value)) throw new ScaleError('ratio-invalid', 'The ratio must be a number above zero, for example 1:100.');
  return value;
}

/**
 * N from a length on paper and the length it stands for, in mm. Code: `factor-invalid`.
 * @param {number} paperLengthMm @param {number} realLengthMm
 */
export function nFromFactor(paperLengthMm, realLengthMm) {
  if (!isPositive(paperLengthMm) || !isPositive(realLengthMm)) {
    throw new ScaleError('factor-invalid', 'Both lengths must be more than zero.');
  }
  return realLengthMm / paperLengthMm;
}

// ------------------------------------------------------------------ checking

/**
 * Compare a second known dimension with what the scale gives.
 * `ok` when the difference is within the larger of 1% of the expected length and 0.5 mm on paper (times N), because a
 * click on a zoomed drawing is rarely more accurate than that. `toleranceMm` is the limit that was used.
 * @param {{ x: number, y: number }} a @param {{ x: number, y: number }} b @param {number} expectedMm @param {number} n
 * @returns {{ measuredMm: number, diffMm: number, diffPct: number, ok: boolean, toleranceMm: number }}
 */
export function checkScale(a, b, expectedMm, n) {
  if (!isPositive(expectedMm)) throw new ScaleError('length-not-positive', 'The known length must be more than zero.');
  if (!isPositive(n)) throw new ScaleError('ratio-invalid', 'There is no scale to check.');
  const measuredMm = realMm(distance(a, b), n);
  const diffMm = measuredMm - expectedMm;
  const toleranceMm = Math.max((CHECK_TOLERANCE_PCT / 100) * expectedMm, CHECK_TOLERANCE_PAPER_MM * n);
  return { measuredMm, diffMm, diffPct: (diffMm / expectedMm) * 100, ok: Math.abs(diffMm) <= toleranceMm, toleranceMm };
}

// ------------------------------------------------------------------ parsing

const UNIT_ALIASES = {
  mm: 'mm', millimetre: 'mm', millimetres: 'mm', millimeter: 'mm', millimeters: 'mm',
  cm: 'cm', centimetre: 'cm', centimetres: 'cm', centimeter: 'cm', centimeters: 'cm',
  m: 'm', metre: 'm', metres: 'm', meter: 'm', meters: 'm',
  in: 'in', inch: 'in', inches: 'in', '"': 'in',
  ft: 'ft', foot: 'ft', feet: 'ft', "'": 'ft',
};
const MM_PER_UNIT = { mm: 1, cm: 10, m: 1000, in: MM_PER_INCH, ft: 12 * MM_PER_INCH };

const BAD_NUMBER = (text) => new ScaleError('bad-number', `"${text}" is not a number. Type something like 8400, 8.4 m or 27'6".`);

/**
 * Read a number as typed. Rules:
 * - A dot is always the decimal point: "8.4" is 8.4, "8.400" is 8.4.
 * - A comma is a thousands separator only when exactly three digits follow it: "8,400" is 8400 and "1,234,567" is
 *   1234567. A lone comma with anything else after it ("8,4", "8,40", "8,4000") could be a European decimal or a
 *   typing slip, so it is rejected with code `ambiguous-comma` rather than guessed.
 * - A dot and a comma together: the one that comes last is the decimal point ("1,234.5" and "1.234,5" are both 1234.5).
 * - Spaces may group thousands in threes ("8 400"); a leading dot ("0.5" or ".5") is fine; a trailing dot is not.
 * @param {string} raw @returns {number}
 */
function parseNumber(raw) {
  const s = raw.trim();
  if (s === '') throw new ScaleError('empty', 'Type a length first.');
  let body = s;
  if (/^\d{1,3}( \d{3})+(\.\d+)?$/.test(body)) body = body.replace(/ /g, ',');
  if (!/^[0-9.,]+$/.test(body)) throw BAD_NUMBER(raw);
  const lastDot = body.lastIndexOf('.');
  const lastComma = body.lastIndexOf(',');
  const grouped = /^\d{1,3}(?:,\d{3})+$/;
  let normal;
  if (lastComma === -1) {
    normal = body;
  } else if (lastDot === -1) {
    if (!grouped.test(body)) {
      if (/^\d+,\d+$/.test(body)) {
        throw new ScaleError('ambiguous-comma', `"${raw.trim()}" could mean a decimal or thousands. Use a dot for decimals (8.4) and no separator or "8,400" for thousands.`);
      }
      throw BAD_NUMBER(raw);
    }
    normal = body.replace(/,/g, '');
  } else if (lastComma > lastDot) {
    const intPart = body.slice(0, lastComma);
    if (!/^\d{1,3}(\.\d{3})+$/.test(intPart) || !/^\d+$/.test(body.slice(lastComma + 1))) throw BAD_NUMBER(raw);
    normal = intPart.replace(/\./g, '') + '.' + body.slice(lastComma + 1);
  } else {
    const intPart = body.slice(0, lastDot);
    if (!grouped.test(intPart) || !/^\d+$/.test(body.slice(lastDot + 1))) throw BAD_NUMBER(raw);
    normal = intPart.replace(/,/g, '') + '.' + body.slice(lastDot + 1);
  }
  if (!/^(\d+(\.\d+)?|\.\d+)$/.test(normal)) throw BAD_NUMBER(raw);
  return Number(normal);
}

/** Inches may be "6", "6.5", "1/2" or "6 1/2". */
function parseInches(raw) {
  const m = /^(?:(\d+(?:\.\d+)?)\s+)?(\d+)\/(\d+)$/.exec(raw.trim());
  if (m) {
    if (Number(m[3]) === 0) throw BAD_NUMBER(raw);
    return (m[1] ? Number(m[1]) : 0) + Number(m[2]) / Number(m[3]);
  }
  return parseNumber(raw);
}

function tidy(text) {
  return String(text)
    .replace(/[   ]/g, ' ')
    .replace(/[′’‘]/g, "'")
    .replace(/[″”“]/g, '"')
    .replace(/[−–]/g, '-')
    .trim()
    .toLowerCase();
}

/**
 * Read a length typed by a person and return it in millimetres.
 * Accepts "8400", "8,400", "8400mm", "8.4 m", "8.4m", "84 cm", and feet and inches as 27'6", 27' 6", 27 ft 6 in,
 * 27ft, 5.23 in, 5.23", 6 1/2". A bare number uses `defaultUnit`. See `parseNumber` rules for dots and commas.
 * Codes: `empty`, `bad-number`, `ambiguous-comma`, `negative`, `zero`, `unknown-unit`.
 * @param {string} text
 * @param {'mm'|'cm'|'m'|'in'|'ft'} [defaultUnit='mm']
 * @returns {number} millimetres, always above zero
 */
export function parseLength(text, defaultUnit = 'mm') {
  if (typeof text !== 'string' && typeof text !== 'number') throw new ScaleError('empty', 'Type a length first.');
  let s = tidy(text);
  if (s === '') throw new ScaleError('empty', 'Type a length first.');
  const negative = s.startsWith('-');
  if (negative) s = s.slice(1).trim();

  let mm;
  const feetInches = /^(\d[\d.,\s]*?)\s*(?:'|ft|feet|foot)\s*-?\s*(\d[\d./\s]*?)\s*(?:"|in|inch|inches)?$/.exec(s);
  if (feetInches && /\S/.test(feetInches[2])) {
    mm = (parseNumber(feetInches[1]) * 12 + parseInches(feetInches[2])) * MM_PER_INCH;
  } else {
    const m = /^([\d.,\s/]+?)\s*([a-z"']*)$/.exec(s);
    if (!m) throw BAD_NUMBER(text);
    const unit = m[2] === '' ? defaultUnit : UNIT_ALIASES[m[2]];
    if (!unit || !(unit in MM_PER_UNIT)) {
      throw new ScaleError('unknown-unit', `"${m[2] || defaultUnit}" is not a unit I know. Use mm, cm, m, ft or in.`);
    }
    const value = unit === 'in' ? parseInchesOrNumber(m[1]) : parseNumber(m[1]);
    mm = value * MM_PER_UNIT[unit];
  }
  if (negative) throw new ScaleError('negative', 'A length cannot be negative.');
  if (!(mm > 0)) throw new ScaleError('zero', 'A length must be more than zero.');
  return mm;
}

function parseInchesOrNumber(raw) {
  return raw.includes('/') ? parseInches(raw) : parseNumber(raw);
}

/**
 * Read a scale ratio and return N. "100", "1:100", "1 : 100" and "1/100" are all N = 100; "2:1" is N = 0.5 (enlarged).
 * Codes: `empty`, `bad-number`, `ambiguous-comma`, `ratio-invalid`.
 * @param {string} text
 */
export function parseRatio(text) {
  const s = tidy(text);
  if (s === '') throw new ScaleError('empty', 'Type a scale first, for example 1:100.');
  const parts = s.split(/\s*[:/]\s*/);
  if (parts.length > 2) throw new ScaleError('ratio-invalid', 'Write the scale as 1:100.');
  if (parts.some((p) => p.trim() === '')) throw new ScaleError('ratio-invalid', 'Write the scale as 1:100.');
  const nums = parts.map((p) => parseNumber(p));
  if (nums.some((v) => !(v > 0))) throw new ScaleError('ratio-invalid', 'The ratio must be a number above zero, for example 1:100.');
  return nums.length === 1 ? nums[0] : nums[1] / nums[0];
}

// ------------------------------------------------------------------ describing

/** Round to `digits` decimals and drop trailing zeros, without exponent notation for sensible values. */
function shortNumber(v, digits) {
  const f = 10 ** digits;
  return String(Math.round(v * f) / f);
}

/**
 * Short text for a scale: "1:100", "1:141.4" (one decimal at most from 10 up, two below 10), "2:1" for enlargements.
 * If N is within 0.5% of a standard scale it is not the same number, `nearest` holds that standard value as a
 * suggestion. N itself is never changed and `nearest` is null when N already reads as the standard value.
 * @param {number} n
 * @returns {{ text: string, nearest: number|null }}
 */
export function describeScale(n) {
  if (!isPositive(n)) throw new ScaleError('ratio-invalid', 'There is no valid scale.');
  if (n < 1) return { text: `${shortNumber(1 / n, 2)}:1`, nearest: null };
  const shown = Number(shortNumber(n, n < 10 ? 2 : 1));
  let nearest = null;
  for (const s of STANDARD_SCALES) {
    if (Math.abs(n - s) / s <= NEAREST_TOLERANCE && shown !== s) {
      nearest = s;
      break;
    }
  }
  return { text: `1:${shown}`, nearest };
}

// ------------------------------------------------------------------ page sizes

const ISO_A_MM = [
  ['A0', 841, 1189], ['A1', 594, 841], ['A2', 420, 594], ['A3', 297, 420],
  ['A4', 210, 297], ['A5', 148, 210], ['A6', 105, 148],
];
/** isoName allows this many mm either way on each side. */
export const ISO_TOLERANCE_MM = 3;

/**
 * ISO A size name of a page given in points, in either orientation, or null.
 * @param {number} width points @param {number} height points
 * @returns {string|null}
 */
export function isoName(width, height) {
  const w = ptToMm(width);
  const h = ptToMm(height);
  const short = Math.min(w, h);
  const long = Math.max(w, h);
  for (const [name, s, l] of ISO_A_MM) {
    if (Math.abs(short - s) <= ISO_TOLERANCE_MM && Math.abs(long - l) <= ISO_TOLERANCE_MM) return name;
  }
  return null;
}

/**
 * Page size as text in the given orientation, for example "841 × 594 mm".
 * @param {number} width points @param {number} height points
 */
export function formatSizeMm(width, height) {
  return `${Math.round(ptToMm(width))} × ${Math.round(ptToMm(height))} mm`;
}

/** Page sizes whose sides differ by at most this fraction (or `SAME_SIZE_MIN_MM`) count as the same. */
export const SAME_SIZE_FRACTION = 0.01;
/** Absolute allowance in mm on each side, for plot margins and cropping. */
export const SAME_SIZE_MIN_MM = 3;
/** The two sides of a resized page may disagree on the ratio by this fraction. */
export const RESIZE_ASPECT_TOLERANCE = 0.02;

/**
 * Compare two page sizes before carrying a scale from one page to another. Orientation is ignored (a scale means the
 * same on a rotated sheet), so the longer sides are compared with each other.
 * - `same`: both sides agree within the larger of 1% and 3 mm (small plot margins).
 * - `resized`: the shape matches within 2% but the size differs; `ratio` is b's size divided by a's (A3 to A1
 *   is 2). The same printed scale then means a different real length, so the caller should warn.
 * - `different`: anything else.
 * @param {{ width: number, height: number }} a @param {{ width: number, height: number }} b
 * @returns {{ kind: 'same' | 'resized' | 'different', ratio: number }}
 */
export function comparePageSize(a, b) {
  const sa = [Math.max(a.width, a.height), Math.min(a.width, a.height)];
  const sb = [Math.max(b.width, b.height), Math.min(b.width, b.height)];
  if (!(sa[1] > 0) || !(sb[1] > 0)) return { kind: 'different', ratio: NaN };
  const ratios = [sb[0] / sa[0], sb[1] / sa[1]];
  const close = sa.every((v, i) => Math.abs(sb[i] - v) <= Math.max(SAME_SIZE_FRACTION * v, mmToPt(SAME_SIZE_MIN_MM)));
  const ratio = (ratios[0] + ratios[1]) / 2;
  if (close) return { kind: 'same', ratio: 1 };
  if (Math.abs(ratios[0] - ratios[1]) / ratio <= RESIZE_ASPECT_TOLERANCE) return { kind: 'resized', ratio };
  return { kind: 'different', ratio };
}

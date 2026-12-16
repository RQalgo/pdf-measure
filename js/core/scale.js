// Pure scale maths. Every scale is reduced to one number N, as in 1:N, so that
//   paper mm = points * 25.4 / 72        real mm = paper mm * N
// Functions that cannot give a sensible answer throw a ScaleError whose `code` is stable (for code to branch on)
// and whose `message` is plain English ready to show to the user.

import { distance } from './geometry.js';

export const MM_PER_INCH = 25.4;
export const PT_PER_INCH = 72;

/** A reference shorter than this on paper (mm) is refused: a 0.5 mm click error would be 5% or more. */
export const MIN_REFERENCE_MM = 10;
/** A reference shorter than this on paper (mm) is accepted but flagged `shortReference`. */
export const WARN_REFERENCE_MM = 25;
/** Smallest and largest N accepted from a typed ratio or factor (1:0.01 is 100:1, 1:100000 is a site plan). */
export const MIN_N = 0.01;
export const MAX_N = 100000;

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
 * N from two clicked points and the real distance between them. Returns `{ n, shortReference }`; `shortReference`
 * is true when the points are 10 to 25 mm apart on paper, where click error is noticeable, so the caller should warn
 * and suggest a longer dimension.
 * Codes: `points-too-close` (under 10 mm on paper), `length-not-positive`.
 * @param {{ x: number, y: number }} a @param {{ x: number, y: number }} b @param {number} lengthMm
 * @returns {{ n: number, shortReference: boolean }}
 */
export function nFromReference(a, b, lengthMm) {
  if (!isPositive(lengthMm)) throw new ScaleError('length-not-positive', 'The known length must be more than zero.');
  const onPaper = ptToMm(distance(a, b));
  if (!(onPaper >= MIN_REFERENCE_MM)) {
    throw new ScaleError('points-too-close', 'The two points are too close together to set a scale. Pick two points at least 10 mm apart on the sheet, ideally the ends of a long dimension.');
  }
  const n = lengthMm / onPaper;
  if (!isPositive(n)) throw new ScaleError('length-not-positive', 'That length gives no usable scale.');
  return { n, shortReference: onPaper < WARN_REFERENCE_MM };
}

/**
 * N from a ratio value such as 100 for 1:100 (0.5 for 2:1). Must be between `MIN_N` and `MAX_N`. Code: `ratio-invalid`.
 * @param {number} value
 */
export function nFromRatio(value) {
  if (!isPositive(value) || value < MIN_N || value > MAX_N) {
    throw new ScaleError('ratio-invalid', 'The ratio must be a number above zero, for example 1:100.');
  }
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
  const n = realLengthMm / paperLengthMm;
  if (!isPositive(n) || n < MIN_N || n > MAX_N) throw new ScaleError('factor-invalid', 'Those lengths give a scale that is out of range.');
  return n;
}

// ------------------------------------------------------------------ checking

/**
 * Compare a second known dimension with what the scale gives. `status` is
 * - 'too-short': the dimension is under 10 mm on paper (measured or expected), so a click error is a large part of it
 *   and the check proves nothing. Pick a longer dimension.
 * - 'ok': within the larger of 1% of the expected length and 0.5 mm on paper (times N), about what a click on a zoomed
 *   drawing can achieve.
 * - 'off': outside that.
 * `shortReference` is true from 10 to 25 mm on paper: usable, but a longer dimension would be better.
 * `toleranceMm` is the limit used.
 * @param {{ x: number, y: number }} a @param {{ x: number, y: number }} b @param {number} expectedMm @param {number} n
 * @returns {{ status: 'ok'|'off'|'too-short', measuredMm: number, diffMm: number, diffPct: number, toleranceMm: number, shortReference: boolean }}
 */
export function checkScale(a, b, expectedMm, n) {
  if (!isPositive(expectedMm)) throw new ScaleError('length-not-positive', 'The known length must be more than zero.');
  if (!isPositive(n)) throw new ScaleError('ratio-invalid', 'There is no scale to check.');
  const measuredMm = realMm(distance(a, b), n);
  const diffMm = measuredMm - expectedMm;
  const toleranceMm = Math.max((CHECK_TOLERANCE_PCT / 100) * expectedMm, CHECK_TOLERANCE_PAPER_MM * n);
  const shortest = Math.min(measuredMm, expectedMm) / n;
  let status = Math.abs(diffMm) <= toleranceMm ? 'ok' : 'off';
  if (shortest < MIN_REFERENCE_MM) status = 'too-short';
  return { status, measuredMm, diffMm, diffPct: (diffMm / expectedMm) * 100, toleranceMm, shortReference: shortest < WARN_REFERENCE_MM };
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

const badNumber = (text, example) => new ScaleError('bad-number', `"${String(text).trim()}" is not a number I can read. Type something like ${example}.`);
const LENGTH_EXAMPLE = `8400, 8.4 m or 27'6"`;
const RATIO_EXAMPLE = '1:100';

/**
 * Read a number as typed, refusing anything that could be read two ways instead of guessing.
 * - A dot is the decimal point. Options: with `strictDot`, a dot followed by exactly three digits ("8.400") is refused
 *   (`ambiguous-dot`), because it could be thousands.
 * - A comma or space is a thousands separator only with `groups`, only in groups of exactly three digits, and only
 *   when the first group does not start with 0: "8,400" and "1,234.5" are fine; "8,4", "8,40", "0,500" are refused as
 *   `ambiguous-comma`. Without `groups` any comma is refused.
 * - Anything that is not a finite number is `bad-number`.
 * @param {string} raw
 * @param {{ groups?: boolean, strictDot?: boolean, example?: string, decimalExample?: string, ratio?: boolean }} [o] `ratio` words the dot message for a ratio, where a unit makes no sense
 * @returns {number}
 */
function parseNumber(raw, { groups = false, strictDot = false, example = LENGTH_EXAMPLE, decimalExample = '8.4 m', ratio = false } = {}) {
  const s = raw.trim();
  if (s === '') throw new ScaleError('empty', 'Type a length first.');
  let body = s;
  if (/^[1-9]\d{0,2}( \d{3})+(\.\d+)?$/.test(body)) {
    if (!groups) throw new ScaleError('ambiguous-comma', `"${s}" could be read two ways. Write it without spaces, for example ${decimalExample}.`);
    body = body.replace(/ /g, ',');
  }
  if (!/^[0-9.,]+$/.test(body)) throw badNumber(raw, example);
  if (body.includes(',')) {
    const ambiguous = new ScaleError('ambiguous-comma', `"${s}" could mean a decimal or thousands. Use a dot for decimals, for example ${decimalExample}, and no separator for thousands.`);
    if (/^\d+,\d+$/.test(body) && !/^[1-9]\d{0,2},\d{3}$/.test(body)) throw ambiguous;
    if (!groups || !/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(body)) {
      if (/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(body)) throw ambiguous;
      throw badNumber(raw, example);
    }
    body = body.replace(/,/g, '');
  }
  if (!/^(\d+(\.\d+)?|\.\d+)$/.test(body)) throw badNumber(raw, example);
  if (strictDot && /\.\d{3}$/.test(body)) {
    const thousands = body.replace(/\.(\d{3})$/, '$1');
    if (ratio) {
      // A unit makes no sense in a ratio, so offer both readings as plain numbers.
      const decimal = Number(Number(body).toFixed(2));
      throw new ScaleError('ambiguous-dot', `"${s}" could be read two ways: ${decimal} or ${Number(thousands)}. Write ${Number(thousands)} for thousands, or ${decimal} for the decimal.`);
    }
    throw new ScaleError('ambiguous-dot', `"${s}" could mean a decimal or thousands. Write ${thousands} for thousands or add a unit such as m for a decimal.`);
  }
  const value = Number(body);
  if (!Number.isFinite(value)) throw badNumber(raw, example);
  return value;
}

/** Inches may be "6", "6.5", "1/2" or "6 1/2" (a whole number before the fraction). */
function parseInches(raw) {
  const m = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(raw.trim());
  if (m) {
    if (Number(m[3]) === 0) throw badNumber(raw, LENGTH_EXAMPLE);
    return (m[1] ? Number(m[1]) : 0) + Number(m[2]) / Number(m[3]);
  }
  if (/^\d+\s+\d/.test(raw.trim())) throw badNumber(raw, LENGTH_EXAMPLE);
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
 * Read a length typed by a person and return it in millimetres, refusing anything that could be read two ways.
 * Accepts "8400", "8,400", "8400mm", "8.4 m", "8.4m", "84 cm", and feet and inches as 27'6", 27' 6", 27 ft 6 in,
 * 27ft, 5.23 in, 5.23", 6 1/2". A bare number uses `defaultUnit`.
 * - Thousands separators (comma or space, groups of three, first group not starting with 0) are accepted for mm only:
 *   "8,400 m" or "8,4" could be a decimal comma, so they are refused. "0,500" is refused everywhere.
 * - In mm, a dot with exactly three digits ("8.400") is refused as it could be thousands; "8.400 m" is fine.
 * - After feet, inches must be a whole number or fraction under 12; feet before inches must be whole.
 * Codes: `empty`, `bad-number`, `ambiguous-comma`, `ambiguous-dot`, `bad-inches`, `negative`, `zero`, `unknown-unit`.
 * @param {string} text
 * @param {'mm'|'cm'|'m'|'in'|'ft'} [defaultUnit='mm']
 * @returns {number} millimetres, finite and above zero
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
    if (!/^\d+$/.test(feetInches[1].trim())) {
      throw new ScaleError('bad-number', `"${text}" mixes decimal feet with inches. Write whole feet then inches, for example 27'6", or one unit such as 27.5 ft.`);
    }
    const inches = parseInches(feetInches[2]);
    if (inches >= 12) throw new ScaleError('bad-inches', `Inches must be under 12 after feet. Write ${Math.floor(inches / 12) + Number(feetInches[1])}'${inches % 12 ? ` ${inches % 12}"` : ''} if you meant that.`);
    mm = (Number(feetInches[1]) * 12 + inches) * MM_PER_INCH;
  } else {
    const m = /^([\d.,\s/]+?)\s*([a-z"']*)$/.exec(s);
    if (!m) throw badNumber(text, LENGTH_EXAMPLE);
    const unit = m[2] === '' ? defaultUnit : UNIT_ALIASES[m[2]];
    if (!unit || !(unit in MM_PER_UNIT)) {
      throw new ScaleError('unknown-unit', `"${m[2] || defaultUnit}" is not a unit I know. Use mm, cm, m, ft or in.`);
    }
    const options = { groups: unit === 'mm', strictDot: unit === 'mm' };
    const value = unit === 'in' && m[1].includes('/') ? parseInches(m[1]) : parseNumber(m[1], options);
    mm = value * MM_PER_UNIT[unit];
  }
  if (!Number.isFinite(mm)) throw badNumber(text, LENGTH_EXAMPLE);
  if (negative) throw new ScaleError('negative', 'A length cannot be negative.');
  if (!(mm > 0)) throw new ScaleError('zero', 'A length must be more than zero.');
  return mm;
}

/**
 * Read a scale ratio and return N. "100", "1:100", "1 : 100" and "1/100" are all N = 100; "2:1" is N = 0.5 (enlarged).
 * Commas group thousands as in lengths ("1:1,000"); "1:1.000", "1:1,5" and "1:0,100" are refused as ambiguous.
 * N must be between `MIN_N` and `MAX_N`.
 * Codes: `empty`, `bad-number`, `ambiguous-comma`, `ambiguous-dot`, `ratio-invalid`.
 * @param {string} text
 */
export function parseRatio(text) {
  const s = tidy(text);
  if (s === '') throw new ScaleError('empty', 'Type a scale first, for example 1:100.');
  const parts = s.split(/\s*[:/]\s*/);
  if (parts.length > 2 || parts.some((p) => p.trim() === '')) throw new ScaleError('ratio-invalid', 'Write the scale as 1:100.');
  const options = { groups: true, strictDot: true, example: RATIO_EXAMPLE, decimalExample: '1:141.4', ratio: true };
  const nums = parts.map((p) => parseNumber(p, options));
  if (nums.some((v) => !(v > 0))) throw new ScaleError('ratio-invalid', 'The ratio must be a number above zero, for example 1:100.');
  return nFromRatio(nums.length === 1 ? nums[0] : nums[1] / nums[0]);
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
 * same on a rotated sheet), so the longer sides are compared with each other. The result does not depend on argument
 * order, apart from `ratio` being b's size over a's.
 * - `same`: both sides agree within the larger of 1% and 3 mm, measured against the larger page (small plot margins).
 * - `resized`: the shape matches within 2% but the size differs.
 * - `different`: anything else.
 * `ratio` is always the real size ratio (b over a, average of the two sides), also for `same`.
 * It is only for deciding whether to warn. The caller must never multiply N by it: a cropped plot, for example an A1
 * sheet trimmed by a 10 mm margin, reads as `resized` at about 0.97 while its scale is unchanged.
 * @param {{ width: number, height: number }} a @param {{ width: number, height: number }} b
 * @returns {{ kind: 'same' | 'resized' | 'different', ratio: number }}
 */
export function comparePageSize(a, b) {
  const sa = [Math.max(a.width, a.height), Math.min(a.width, a.height)];
  const sb = [Math.max(b.width, b.height), Math.min(b.width, b.height)];
  if (!(sa[1] > 0) || !(sb[1] > 0)) return { kind: 'different', ratio: NaN };
  const ratios = [sb[0] / sa[0], sb[1] / sa[1]];
  const ratio = (ratios[0] + ratios[1]) / 2;
  const close = sa.every((v, i) => Math.abs(sb[i] - v) <= Math.max(SAME_SIZE_FRACTION * Math.max(v, sb[i]), mmToPt(SAME_SIZE_MIN_MM)));
  if (close) return { kind: 'same', ratio };
  if (Math.abs(Math.log(ratios[0] / ratios[1])) <= RESIZE_ASPECT_TOLERANCE) return { kind: 'resized', ratio };
  return { kind: 'different', ratio };
}

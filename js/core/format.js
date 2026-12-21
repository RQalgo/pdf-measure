// Number and unit formatting. Output is fixed (English, comma thousands, dot decimals) and does not depend on the
// browser's locale, so a screenshot, a test and a saved report always agree.

const MISSING = '—';

/**
 * Round half away from zero to `digits` decimals, working on the decimal text so 1.005 gives 1.01 and not 1.00.
 * @param {number} value @param {number} digits @returns {number}
 */
export function roundHalf(value, digits = 0) {
  if (!Number.isFinite(value)) return value;
  const abs = Math.abs(value);
  const text = String(abs);
  const rounded = text.includes('e')
    ? Number(abs.toFixed(digits))
    : Number(`${Math.round(Number(`${text}e${digits}`))}e-${digits}`);
  return value < 0 ? -rounded : rounded;
}

/** Fixed decimals with comma thousands. Never "-0" or "-0.00". */
function fixed(value, digits) {
  const r = roundHalf(value, digits);
  const [int, frac] = Math.abs(r).toFixed(digits).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = r < 0 ? '-' : '';
  return sign + grouped + (frac ? `.${frac}` : '');
}

const missing = (v) => typeof v !== 'number' || !Number.isFinite(v);

/** "13.28 m". Missing or non-finite gives an em dash. @param {number|null|undefined} m @param {number} [digits=2] */
export function formatMetres(m, digits = 2) {
  return missing(m) ? MISSING : `${fixed(m, digits)} m`;
}

/** Whole millimetres with thousands separators: "5,600 mm". @param {number|null|undefined} mm */
export function formatMm(mm) {
  return missing(mm) ? MISSING : `${fixed(mm, 0)} mm`;
}

/** Millimetres on paper with one decimal: "84.0 mm". @param {number|null|undefined} mm */
export function formatPaperMm(mm) {
  return missing(mm) ? MISSING : `${fixed(mm, 1)} mm`;
}

/**
 * "1.2%". With `signed`, positive values get a plus: "+1.2%".
 * @param {number|null|undefined} pct already a percentage (1.2 means 1.2%)
 * @param {{ digits?: number, signed?: boolean }} [options]
 */
export function formatPercent(pct, { digits = 1, signed = false } = {}) {
  if (missing(pct)) return MISSING;
  const text = fixed(pct, digits);
  return `${signed && roundHalf(pct, digits) > 0 ? '+' : ''}${text}%`;
}

/**
 * A whole number with thousands separators, optionally with a noun: formatCount(3) is "3",
 * formatCount(1, 'elbow') is "1 elbow", formatCount(2, 'elbow') is "2 elbows".
 * @param {number|null|undefined} n @param {string} [noun] @param {string} [plural] defaults to noun + "s"
 */
export function formatCount(n, noun, plural) {
  if (missing(n)) return MISSING;
  const text = fixed(n, 0);
  if (!noun) return text;
  return `${text} ${Math.round(n) === 1 ? noun : (plural ?? `${noun}s`)}`;
}

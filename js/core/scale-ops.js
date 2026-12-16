// Pure scale operations for the scale panel and tool: changing a page's scales, counting what uses them, wording the
// results in plain English, and deciding what may be carried over from another page. No DOM and no store.
// The maths itself (N from a reference, checks, parsing) stays in scale.js.

import { formatCount, formatMm, formatPercent } from './format.js';
import { createScale, applyFirstScale } from './model.js';
import {
  MAX_N, MIN_N, ScaleError, checkScale, comparePageSize, describeScale, formatSizeMm, isoName, nFromFactor, nFromReference, parseLength, ptToMm,
} from './scale.js';

/** @typedef {import('./model.js').PageData} PageData */

/** "1:100", for display only. Never feed this text back in as N: it is rounded. */
export const scaleText = (n) => describeScale(n).text;

/**
 * The number as typed into a field: one decimal from 10 up, two from 1 up, four below 1. Never exactly three decimals,
 * because the ratio reader refuses those as possibly meaning thousands.
 */
export function nFieldText(n) {
  for (let digits = n >= 10 ? 1 : n >= 1 ? 2 : 4; ; digits += 1) {
    const text = String(Number(n.toFixed(digits)));
    if (!/\.\d{3}$/.test(text)) return text;
  }
}

const sameN = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(a, b);

// ------------------------------------------------------------------ use and counts

/**
 * What uses a scale on a page.
 * @param {PageData} page @param {string} scaleId
 * @returns {{ routes: number, measures: number, total: number }}
 */
export function usage(page, scaleId) {
  const routes = page.routes.filter((r) => r.scaleId === scaleId).length;
  const measures = page.measures.filter((m) => m.scaleId === scaleId).length;
  return { routes, measures, total: routes + measures };
}

/** "3 routes and 1 measurement", "2 routes", "nothing". */
export function usageText({ routes, measures }) {
  const parts = [];
  if (routes) parts.push(formatCount(routes, 'route'));
  if (measures) parts.push(formatCount(measures, 'measurement'));
  return parts.length ? parts.join(' and ') : 'nothing';
}

/** "Scale 1", "Scale 2" ...: one more than the highest number in use. */
export function nextScaleName(page) {
  let highest = 0;
  for (const s of page.scales) {
    const m = /^Scale (\d+)/.exec(s.name);
    if (m) highest = Math.max(highest, Number(m[1]));
  }
  return `Scale ${highest + 1}`;
}

export const METHOD_TEXT = { reference: 'from a dimension', ratio: 'ratio', factor: 'factor' };

// ------------------------------------------------------------------ changing a page (call on a commit draft)

/**
 * Adds a scale to a page draft and makes it the active one. The first scale on a page also goes to every route and
 * measurement drawn before it (`applyFirstScale`).
 * @param {PageData} page
 * @param {{ n: number, method: 'reference'|'ratio'|'factor', ref?: any, name?: string, id?: string }} init
 * @returns {{ scale: import('./model.js').Scale, first: boolean, applied: { routes: number, measures: number } }}
 */
export function addScale(page, { n, method, ref = null, name, id }) {
  if (!(n >= MIN_N && n <= MAX_N)) throw new ScaleError('ratio-invalid', 'That scale is out of range.');
  const scale = createScale({ id, name: name ?? nextScaleName(page), n, method, ref });
  const waiting = {
    routes: page.routes.filter((r) => r.scaleId === null).length,
    measures: page.measures.filter((m) => m.scaleId === null).length,
  };
  page.scales.push(scale);
  const first = page.scales.length === 1;
  if (first) applyFirstScale(page, scale.id);
  else page.activeScaleId = scale.id;
  return { scale, first, applied: first ? waiting : { routes: 0, measures: 0 } };
}

/** Makes a scale the one new routes use. @returns {boolean} whether it changed */
export function useScale(page, scaleId) {
  if (!page.scales.some((s) => s.id === scaleId) || page.activeScaleId === scaleId) return false;
  page.activeScaleId = scaleId;
  return true;
}

/**
 * Renames a scale and/or changes N. Lengths are always computed from N, so changing it updates everything that uses
 * it. A new N replaces the method (it is now a typed ratio) and drops the measured reference, which would no longer
 * match. @returns {{ affected: { routes: number, measures: number, total: number }, changed: boolean }}
 */
export function changeScale(page, scaleId, { name, n }) {
  const scale = page.scales.find((s) => s.id === scaleId);
  if (!scale) return { affected: { routes: 0, measures: 0, total: 0 }, changed: false };
  let changed = false;
  if (typeof name === 'string' && name.trim() && name.trim() !== scale.name) {
    scale.name = name.trim();
    changed = true;
  }
  let affected = { routes: 0, measures: 0, total: 0 };
  if (typeof n === 'number' && !sameN(n, scale.n)) {
    scale.n = n;
    scale.method = 'ratio';
    scale.ref = null;
    affected = usage(page, scaleId);
    changed = true;
  }
  return { affected, changed };
}

/**
 * Replaces a scale's value with one measured from a known dimension, for example after a check showed the old one was
 * wrong. Everything that uses the scale follows. @returns {{ affected: { routes: number, measures: number, total: number }, before: number }|null}
 */
export function replaceScaleFromReference(page, scaleId, { n, ref }) {
  const scale = page.scales.find((s) => s.id === scaleId);
  if (!scale || !(n >= MIN_N && n <= MAX_N)) return null;
  const before = scale.n;
  scale.n = n;
  scale.method = 'reference';
  scale.ref = ref;
  return { affected: usage(page, scaleId), before };
}

/**
 * Deletes an unused scale. A scale that routes or measurements use is refused, with the reason to show.
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function removeScale(page, scaleId) {
  const scale = page.scales.find((s) => s.id === scaleId);
  if (!scale) return { ok: false, reason: 'That scale is not on this page.' };
  const used = usage(page, scaleId);
  if (used.total > 0) {
    return {
      ok: false,
      reason: `“${scale.name}” is used by ${usageText(used)}, so it cannot be deleted. Give ${used.total === 1 ? 'it' : 'them'} another scale first, or delete ${used.total === 1 ? 'it' : 'them'}.`,
    };
  }
  page.scales = page.scales.filter((s) => s.id !== scaleId);
  if (page.activeScaleId === scaleId) page.activeScaleId = page.scales[0]?.id ?? null;
  return { ok: true };
}

/** Gives a route another scale of the same page. @returns {boolean} whether it changed */
export function assignRouteScale(page, routeId, scaleId) {
  const route = page.routes.find((r) => r.id === routeId);
  if (!route || route.scaleId === scaleId || !page.scales.some((s) => s.id === scaleId)) return false;
  route.scaleId = scaleId;
  return true;
}

// ------------------------------------------------------------------ pages and sheets

/** "A1, 841 × 594 mm", or just the size when it has no ISO name. */
export function sheetText(page) {
  const iso = isoName(page.width, page.height);
  return iso ? `${iso}, ${formatSizeMm(page.width, page.height)}` : formatSizeMm(page.width, page.height);
}

// ------------------------------------------------------------------ what is believable

/** Scales for a building drawing run from 1:1 to about 1:5000. Anything outside is usually a wrong unit, not a drawing. */
export const PLAUSIBLE_MIN_N = 1;
export const PLAUSIBLE_MAX_N = 5000;
export const isPlausibleN = (n) => n >= PLAUSIBLE_MIN_N && n <= PLAUSIBLE_MAX_N;

/** True for text that is only a number, so it has no unit and the default unit decided what it meant. */
export const isBareNumber = (text) => /^[\d.,\s]+$/.test(String(text).trim()) && /\d/.test(String(text));

// ------------------------------------------------------------------ setting a scale from a factor

/**
 * N from "paper length = real length" as typed: the paper length defaults to mm, the real one to m. Both may carry a
 * unit ("1 cm", "100 mm"). @returns {{ error: string } | { n: number, text: string }}
 */
export function previewFactor(paperText, realText) {
  try {
    const n = nFromFactor(parseLength(paperText, 'mm'), parseLength(realText, 'm'));
    return { n, text: scaleText(n), plausible: isPlausibleN(n) };
  } catch (err) {
    if (err instanceof ScaleError) return { error: err.message };
    throw err;
  }
}

/** For a factor that is not believable: what the real length gives when it is read as millimetres instead of metres. */
export function factorAsMillimetres(paperText, realText) {
  if (!isBareNumber(realText)) return null;
  const p = previewFactor(paperText, `${String(realText).trim()} mm`);
  return p.error || !p.plausible ? null : p;
}

// ------------------------------------------------------------------ setting a scale from two points

const paperMmOf = (a, b) => ptToMm(Math.hypot(b.x - a.x, b.y - a.y));

/** Why two points are too close to set a scale from, or null when they are far enough apart. */
export function refuseReason(a, b) {
  try {
    nFromReference(a, b, 1);
    return null;
  } catch (err) {
    if (err instanceof ScaleError && err.code === 'points-too-close') return err.message;
    throw err;
  }
}

/**
 * What typed text gives for a reference. `error` is a message to show; otherwise `n` is exact, `text` is "1:99.8",
 * `nearest` is a standard value to suggest (never applied by itself) and `shortReference` asks for a warning.
 * @param {{ x: number, y: number }} a @param {{ x: number, y: number }} b @param {string} lengthText
 * `plausible` is false for a scale no building drawing has (below 1:1 or above 1:5000), which is usually a wrong unit.
 * @returns {{ error: string } | { lengthMm: number, n: number, text: string, nearest: number|null, shortReference: boolean, plausible: boolean }}
 */
export function previewReference(a, b, lengthText) {
  try {
    const lengthMm = parseLength(lengthText, 'mm');
    const { n, shortReference } = nFromReference(a, b, lengthMm);
    if (!(n >= MIN_N && n <= MAX_N)) {
      return {
        error: `That length gives a scale of ${describeScale(n).text}, which is out of range. Check the length and its unit: 8.4 is 8.4 mm, so write 8.4 m for metres.`,
      };
    }
    const { text, nearest } = describeScale(n);
    return { lengthMm, n, text, nearest, shortReference, plausible: isPlausibleN(n) };
  } catch (err) {
    if (err instanceof ScaleError) return { error: err.message };
    throw err;
  }
}

/**
 * For a typed length that gives an unbelievable scale: the same number read as metres, when that is believable.
 * @returns {{ typed: string, preview: any } | null}
 */
export function metresReading(a, b, text) {
  if (!isBareNumber(text)) return null;
  const first = previewReference(a, b, text);
  if (first.error || first.plausible) return null;
  const alt = previewReference(a, b, `${String(text).trim()} m`);
  return alt.error || !alt.plausible ? null : { typed: String(text).trim(), preview: alt };
}

/**
 * In a check: a bare number that gave no match as millimetres but matches the scale as metres.
 * @returns {string|null} the sentence to show
 */
export function metresMatch(a, b, text, n, name) {
  if (!isBareNumber(text)) return null;
  try {
    const typed = String(text).trim();
    if (checkScale(a, b, parseLength(typed, 'mm'), n).status === 'ok') return null;
    if (checkScale(a, b, parseLength(typed, 'm'), n).status !== 'ok') return null;
    return `${typed} was read as millimetres. Read as ${typed} m it matches ${name} (${scaleText(n)}). Type ${typed} m to check it that way.`;
  } catch (err) {
    if (err instanceof ScaleError) return null;
    throw err;
  }
}

/** The warning for a reference that is short on paper. */
export function shortReferenceText(a, b) {
  return `The two points are only ${Math.round(paperMmOf(a, b))} mm apart on the sheet, so a small click error shows up in the scale. A longer dimension is more reliable.`;
}

// ------------------------------------------------------------------ checking a scale

/** Ratios of printed to measured length that a resized print gives: half, double, and one ISO step either way. */
const RESIZE_RATIOS = [0.5, 2, Math.SQRT1_2, Math.SQRT2];
const RESIZE_RATIO_TOLERANCE = 0.03;
const SMALL_DIFFERENCE_PCT = 5;
/** Both ends of a check within this many mm on paper of the ends of the reference mean it is the same dimension. */
const SAME_DIMENSION_MM = 2;

/** Whether an error looks like a resized sheet: small, or by a factor a printer's "fit to page" gives. */
export function looksResized(measuredMm, expectedMm) {
  const ratio = measuredMm / expectedMm;
  if (Math.abs(ratio - 1) * 100 < SMALL_DIFFERENCE_PCT) return true;
  return RESIZE_RATIOS.some((r) => Math.abs(ratio / r - 1) <= RESIZE_RATIO_TOLERANCE);
}

/**
 * The result of a check in plain words.
 * `status` is 'ok', 'off', 'too-short' or 'same-dimension' (the points are the ends of the scale's own reference, which
 * proves nothing). For 'off', `newN` is the scale this dimension would give, `kind` is 'resized' when the error looks like
 * a resized sheet and 'other-scale' otherwise (the dimension may be in a part drawn at another scale), and `fits` is
 * another scale of the page that this dimension does match, if any.
 * `otherWay` is one short line suggesting a check in the other direction, only when the check passed or the page is a
 * scan (a scan can be stretched one way).
 * @param {{ x: number, y: number }} a @param {{ x: number, y: number }} b @param {number} expectedMm @param {number} n
 * @param {{ scan?: boolean, others?: { name: string, n: number }[], ref?: { a: any, b: any } | null }} [o]
 */
export function describeCheck(a, b, expectedMm, n, { scan = false, others = [], ref = null } = {}) {
  const r = checkScale(a, b, expectedMm, n);
  if (ref) {
    const close = (p, q) => ptToMm(Math.hypot(p.x - q.x, p.y - q.y)) <= SAME_DIMENSION_MM;
    if ((close(a, ref.a) && close(b, ref.b)) || (close(a, ref.b) && close(b, ref.a))) {
      return { ...r, status: 'same-dimension', text: 'That is the dimension this scale was measured from, so checking against it proves nothing. Pick a different dimension.', otherWay: null, newN: null, kind: null, fits: null };
    }
  }
  const head = `Measured ${formatMm(r.measuredMm)}, printed ${formatMm(expectedMm)}.`;
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const way = dx >= 2 * dy ? 'a vertical' : dy >= 2 * dx ? 'a horizontal' : 'a horizontal and a vertical';
  const stretch = scan ? 'A scan can be stretched one way.' : 'A copy can be stretched one way.';
  const otherWay = `Also check ${way} dimension. ${stretch}`;
  if (r.status === 'too-short') {
    return { ...r, text: 'Too short to tell. Pick a longer dimension.', otherWay: null, newN: null, kind: null, fits: null };
  }
  const abs = Math.abs(r.diffPct);
  if (r.status === 'ok') {
    const warn = r.shortReference ? ' This is a short dimension, so a longer one would be a better test.' : '';
    return {
      ...r,
      text: `${head} Difference ${formatMm(Math.abs(r.diffMm))} (${formatPercent(abs, { digits: abs < 1 ? 2 : 1 })}). Looks right.${warn}`,
      otherWay,
      newN: null,
      kind: null,
      fits: null,
    };
  }
  let newN = null;
  try {
    newN = nFromReference(a, b, expectedMm).n;
  } catch {
    newN = null;
  }
  const fits = others.find((o) => checkScale(a, b, expectedMm, o.n).status === 'ok') ?? null;
  const kind = looksResized(r.measuredMm, expectedMm) ? 'resized' : 'other-scale';
  const fitsText = fits ? ` It fits ${fits.name} (${scaleText(fits.n)}) on this page.` : '';
  const text = kind === 'resized'
    ? `${head} Off by ${formatPercent(abs, { digits: abs >= 10 ? 0 : 1 })}. This sheet may have been resized when printed.${fitsText} Set the scale from this dimension instead?`
    : `${head} Off by ${formatPercent(abs, { digits: abs >= 10 ? 0 : 1 })}. This dimension may be in a part of the sheet drawn at another scale.${fitsText}`;
  return {
    ...r,
    text,
    otherWay: scan ? otherWay : null,
    newN: newN !== null && newN >= MIN_N && newN <= MAX_N ? newN : null,
    kind,
    fits,
  };
}

// ------------------------------------------------------------------ carrying a scale to another page

const keyOf = (n) => Number(n.toPrecision(10));

/**
 * The distinct scales on other pages of any open file, most recent first, each with where it came from and how that
 * page's size compares with the target page. `seqOf(docId, scaleId)` says how recently a scale was made or changed
 * (higher is newer). When one scale is on several pages, the source is the page whose size matches the target if
 * there is one, otherwise the newest.
 * @param {{ documents: import('./model.js').Doc[] }} project
 * @param {{ docId: string, pageIndex: number }} target
 * @param {(docId: string, scaleId: string) => number} seqOf
 */
export function carryCandidates(project, target, seqOf) {
  const targetDoc = project.documents.find((d) => d.id === target.docId);
  const targetPage = targetDoc?.pages[target.pageIndex];
  if (!targetPage) return [];
  /** @type {Map<number, any[]>} */
  const groups = new Map();
  for (const doc of project.documents) {
    for (const [key, page] of Object.entries(doc.pages)) {
      const pageIndex = Number(key);
      if (doc.id === target.docId && pageIndex === target.pageIndex) continue;
      for (const scale of page.scales) {
        const k = keyOf(scale.n);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(sourceOf(doc, pageIndex, scale, targetPage, seqOf(doc.id, scale.id)));
      }
    }
  }
  const list = [...groups.values()].map((sources) => {
    const best = [...sources].sort((x, y) => (y.size.kind === 'same') - (x.size.kind === 'same') || y.seq - x.seq)[0];
    return { n: best.n, text: scaleText(best.n), seq: Math.max(...sources.map((s) => s.seq)), source: best, kind: best.size.kind };
  });
  return list.sort((x, y) => y.seq - x.seq);
}

function sourceOf(doc, pageIndex, scale, targetPage, seq = 0) {
  const page = doc.pages[pageIndex];
  return {
    docId: doc.id, docName: doc.name, pageCount: doc.pageCount, pageIndex, scaleId: scale.id, scaleName: scale.name,
    n: scale.n, seq, page, size: comparePageSize(page, targetPage),
  };
}

/** The candidate for one known scale, for example the one "use for new pages" is set to. */
export function candidateFor(doc, pageIndex, scale, targetPage) {
  const source = sourceOf(doc, pageIndex, scale, targetPage);
  return { n: scale.n, text: scaleText(scale.n), seq: 0, source, kind: source.size.kind };
}

/** Where a scale came from, for a button: "page 2" in the same file, otherwise the file name (with the page when it has several). */
export function sourceLabel(candidate, targetDocId) {
  const s = candidate.source;
  if (s.docId === targetDocId) return `page ${s.pageIndex + 1}`;
  return s.pageCount > 1 ? `${s.docName}, page ${s.pageIndex + 1}` : s.docName;
}

const sheetPhrase = (page) => {
  const iso = isoName(page.width, page.height);
  return iso ? `an ${iso} page` : `a page of ${formatSizeMm(page.width, page.height)}`;
};

/**
 * Whether a scale may be applied to the target page without asking, and the warning to show when not.
 * Only a page of the same size is ever carried over automatically. N is never changed by the size ratio.
 * @returns {{ auto: boolean, warning: string|null }}
 */
export function carryDecision(candidate, targetPage) {
  if (candidate.kind === 'same') return { auto: true, warning: null };
  const here = isoName(targetPage.width, targetPage.height) ?? formatSizeMm(targetPage.width, targetPage.height);
  const there = sheetPhrase(candidate.source.page);
  if (candidate.kind === 'resized') {
    return {
      auto: false,
      warning: `This page is ${here} but the scale was set on ${there}. If it is a resized copy, ${candidate.text} will be wrong. Check it against a known dimension.`,
    };
  }
  return {
    auto: false,
    warning: `This page is ${here} and the scale was set on ${there}. Sheets of different sizes often have different scales. Check ${candidate.text} against a known dimension before you rely on it.`,
  };
}

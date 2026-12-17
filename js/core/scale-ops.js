// Pure scale operations for the scale panel and tool: the page scale and the own scale of a route, counting what uses
// them, wording results in plain English, and grouping the scales other pages could lend. No DOM and no store.
// The maths itself (N from a reference, checks, parsing) stays in scale.js.
//
// A page has one scale, the entry of `page.scales` that `activeScaleId` names. A route uses it when its `scaleId` is that
// id. A route whose `scaleId` is another entry has its own scale. Every own scale is an entry of its own, so changing one
// never changes another route.

import { formatCount, formatMm, formatPercent } from './format.js';
import { applyFirstScale, createScale } from './model.js';
import {
  MAX_N, MIN_N, ScaleError, checkScale, comparePageSize, describeScale, formatSizeMm, isoName, nFromReference, parseLength, ptToMm,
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

// ------------------------------------------------------------------ the page scale and own scales

/** Whether two routes read at the same scale: the same entry, or entries whose ratios agree to 1e-9. Two routes with no scale agree. */
export function sameScale(page, a, b) {
  if (a.scaleId === b.scaleId) return true;
  const sa = page.scales.find((s) => s.id === a.scaleId);
  const sb = page.scales.find((s) => s.id === b.scaleId);
  return !!sa && !!sb && sameN(sa.n, sb.n);
}

/**
 * Gives `routeId` the scale that `otherId` reads at: the page scale when the other uses it, else an entry of its own
 * with the same ratio, method and reference. Returns whether anything changed.
 */
export function matchScale(page, routeId, otherId, id) {
  const other = page.routes.find((r) => r.id === otherId);
  const route = page.routes.find((r) => r.id === routeId);
  if (!other || !route || sameScale(page, route, other)) return false;
  const scale = page.scales.find((s) => s.id === other.scaleId);
  if (!scale) return false;
  if (other.scaleId === page.activeScaleId) return usePageScale(page, routeId);
  return setRouteScale(page, routeId, { n: scale.n, method: scale.method, ref: scale.ref, id }).changed;
}

/** The page's scale, or null. */
export const pageScaleOf = (page) => page.scales.find((s) => s.id === page.activeScaleId) ?? null;

/** True when the route has a scale of its own: an entry other than the page scale. */
export const hasOwnScale = (page, route) => route.scaleId != null && route.scaleId !== page.activeScaleId && page.scales.some((s) => s.id === route.scaleId);

/** The route's own scale, or null when it uses the page scale or has none. */
export const ownScaleOf = (page, route) => (hasOwnScale(page, route) ? page.scales.find((s) => s.id === route.scaleId) : null);

const EMPTY_USE = { routes: 0, measures: 0, total: 0 };

/** Removes entries that nothing uses and that are not the page scale. @returns {number} how many went */
export function pruneScales(page) {
  const used = new Set([page.activeScaleId, ...page.routes.map((r) => r.scaleId), ...page.measures.map((m) => m.scaleId)]);
  const before = page.scales.length;
  page.scales = page.scales.filter((s) => used.has(s.id));
  return before - page.scales.length;
}

const checkRange = (n) => {
  if (!(n >= MIN_N && n <= MAX_N)) throw new ScaleError('ratio-invalid', 'That scale is out of range.');
};

/**
 * Sets the page scale on a page draft. With none yet, a new entry becomes the page scale and goes to every route and
 * measurement that has no scale (routes with an own scale keep it). With one, its value is replaced in place, so everything that
 * uses it follows; a typed value drops a measured reference.
 * @param {PageData} page
 * @param {{ n: number, method: 'reference'|'ratio', ref?: any, id?: string }} init
 * @returns {{ first: boolean, changed: boolean, before: number|null, affected: { routes: number, measures: number, total: number }, scale: import('./model.js').Scale }}
 */
export function setPageScale(page, { n, method, ref = null, id }) {
  checkRange(n);
  const current = pageScaleOf(page);
  if (current) {
    const before = current.n;
    const changed = !sameN(n, current.n) || current.method !== method || JSON.stringify(current.ref) !== JSON.stringify(ref);
    current.n = n;
    current.method = method;
    current.ref = ref;
    return { first: false, changed, before, affected: usage(page, current.id), scale: current };
  }
  const scale = createScale({ id, name: 'Page scale', n, method, ref });
  const affected = { routes: page.routes.filter((r) => r.scaleId === null).length, measures: page.measures.filter((m) => m.scaleId === null).length };
  page.scales.push(scale);
  applyFirstScale(page, scale.id);
  pruneScales(page);
  return { first: true, changed: true, before: null, affected: { ...affected, total: affected.routes + affected.measures }, scale };
}

/**
 * Gives a route a scale of its own. A route that already has one that nothing else uses is changed in place; otherwise
 * (no own scale yet, or one shared after a split) the route gets a new entry, so no other route changes.
 * @returns {{ changed: boolean, scale: import('./model.js').Scale|null }}
 */
export function setRouteScale(page, routeId, { n, method, ref = null, id }) {
  checkRange(n);
  const route = page.routes.find((r) => r.id === routeId);
  if (!route) return { changed: false, scale: null };
  const own = ownScaleOf(page, route);
  let scale;
  let changed = true;
  if (own && usage(page, own.id).total === 1) {
    changed = !sameN(n, own.n) || own.method !== method || JSON.stringify(own.ref) !== JSON.stringify(ref);
    own.n = n;
    own.method = method;
    own.ref = ref;
    scale = own;
  } else {
    scale = createScale({ id, name: 'Route scale', n, method, ref });
    page.scales.push(scale);
    route.scaleId = scale.id;
  }
  pruneScales(page);
  return { changed, scale };
}

/** Takes a route back to the page scale (or to none when the page has none yet). @returns {boolean} whether it changed */
export function usePageScale(page, routeId) {
  const route = page.routes.find((r) => r.id === routeId);
  const target = page.activeScaleId;
  if (!route || route.scaleId === target) return false;
  route.scaleId = target;
  pruneScales(page);
  return true;
}

/** Routes with an own scale, for naming what a dimension fits. */
export function ownScaledRoutes(page) {
  return page.routes.filter((r) => hasOwnScale(page, r)).map((r) => ({ route: r, scale: ownScaleOf(page, r) }));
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
  const fitsText = fits ? ` It fits the own scale of ${fits.name} (${scaleText(fits.n)}).` : '';
  const text = kind === 'resized'
    ? `${head} Off by ${formatPercent(abs, { digits: abs >= 10 ? 0 : 1 })}. This sheet may have been resized when printed.${fitsText} Set the scale from this dimension instead?`
    : `${head} Off by ${formatPercent(abs, { digits: abs >= 10 ? 0 : 1 })}. This dimension may be in a part of the sheet drawn at another scale.${fitsText || ' A route there can have its own scale.'}`;
  return {
    ...r,
    text,
    otherWay: scan ? otherWay : null,
    newN: newN !== null && newN >= MIN_N && newN <= MAX_N ? newN : null,
    kind,
    fits,
  };
}

// ------------------------------------------------------------------ lending a scale to another page

/**
 * "1-4, 7" for page indexes 0, 1, 2, 3, 6: one-based, runs of two or more in a row joined with a dash.
 * @param {number[]} indexes
 */
export function pageRanges(indexes) {
  const sorted = [...new Set(indexes)].sort((a, b) => a - b).map((i) => i + 1);
  const parts = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j += 1;
    if (j > i) parts.push(`${sorted[i]}-${sorted[j]}`);
    else for (let k = i; k <= j; k += 1) parts.push(String(sorted[k]));
    i = j + 1;
  }
  return parts.join(', ');
}

/**
 * The scales other pages could lend a page, one entry per distinct page scale, pages grouped. `here` is the same file; `others`
 * is one entry per other open file that has any. Most used first (then the earliest page). A group is `sizeDiffers` when this page's
 * sheet is not the size of any page in it. Only a page's own page scale counts, never an own scale of a route.
 * @param {{ documents: import('./model.js').Doc[] }} project
 * @param {{ docId: string, pageIndex: number }} target
 * @returns {{ here: Suggestion[], others: { docId: string, docName: string, groups: Suggestion[] }[] }}
 * Suggestion = { n, text, pages: number[], pagesText, sizeDiffers, source: { docId, docName, pageIndex } }
 */
export function suggestScales(project, target) {
  const targetDoc = project.documents.find((d) => d.id === target.docId);
  const targetPage = targetDoc?.pages[target.pageIndex];
  if (!targetPage) return { here: [], others: [] };
  const groupsOf = (doc) => {
    /** @type {Map<string, any>} */
    const groups = new Map();
    for (const key of Object.keys(doc.pages).map(Number).sort((a, b) => a - b)) {
      if (doc.id === target.docId && key === target.pageIndex) continue;
      const page = doc.pages[key];
      const scale = pageScaleOf(page);
      if (!scale) continue;
      // Scales that read the same are one line, whatever their exact values (measured ones differ in the last digits).
      const k = scaleText(scale.n);
      if (!groups.has(k)) groups.set(k, { n: scale.n, text: k, pages: [], exact: new Map(), same: false, source: { docId: doc.id, docName: doc.name, pageIndex: key } });
      const g = groups.get(k);
      g.pages.push(key);
      g.exact.set(scale.n, (g.exact.get(scale.n) ?? 0) + 1);
      if (comparePageSize(page, targetPage).kind === 'same') g.same = true;
    }
    return [...groups.values()]
      .sort((x, y) => y.pages.length - x.pages.length || x.pages[0] - y.pages[0] || x.n - y.n)
      // The button applies the value that most pages have (the first, on a tie).
      .map(({ same, exact, ...g }) => ({ ...g, n: [...exact].reduce((best, e) => (e[1] > best[1] ? e : best))[0], pagesText: `${g.pages.length === 1 ? 'page' : 'pages'} ${pageRanges(g.pages)}`, sizeDiffers: !same }));
  };
  const here = targetDoc ? groupsOf(targetDoc) : [];
  const others = project.documents
    .filter((d) => d.id !== target.docId)
    .map((d) => ({ docId: d.id, docName: d.name, groups: groupsOf(d) }))
    .filter((d) => d.groups.length);
  return { here, others };
}

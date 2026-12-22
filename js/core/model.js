// Data model: factories and validation. Everything here is JSON-safe and holds page-space numbers only.
// See docs/ARCHITECTURE.md, "Data model".

/**
 * @typedef {{ x: number, y: number }} Pt
 * @typedef {{ id: string, name: string, n: number, method: 'reference'|'ratio'|'factor',
 *             ref: { a: Pt, b: Pt, lengthMm: number } | null }} Scale
 * @typedef {{ id: string, x: number, y: number }} RoutePt
 * @typedef {{ id: string, kind: 'tee'|'valve'|'size', pointId: string, t: number, branch?: 'left'|'right'|'ahead'|'behind', dn?: number, from?: number, to?: number }} Marker
 *   A 'size' marker holds a pipe size the user set (`dn`) for the extent `from` to `to` of its segment (core/size-rows.js). It is never drawn or counted.
 *   A tee's `branch` is which way its third opening points, relative to the route's direction of travel (see tee-branch.js).
 * @typedef {{ id: string, name: string, color: string, scaleId: string|null, points: RoutePt[],
 *             bends: Record<string, '90'|'45'|'none'>, markers: Marker[] }} Route
 * @typedef {{ id: string, scaleId: string|null, a: Pt, b: Pt }} Measure
 * @typedef {{ width: number, height: number, scales: Scale[], activeScaleId: string|null,
 *             routes: Route[], measures: Measure[] }} PageData
 * @typedef {{ id: string, name: string, byteLength: number, fingerprint: string, pageCount: number,
 *             pages: Record<number, PageData> }} Doc
 * @typedef {{ documents: Doc[] }} Project
 */

const SCALE_METHODS = ['reference', 'ratio', 'factor'];
const BEND_VALUES = ['90', '45', 'none'];
const MARKER_KINDS = ['tee', 'valve', 'size'];
/** The pipe sizes the user can set. */
export const DN_MIN = 10;
export const DN_MAX = 2400;
export const isDn = (v) => Number.isInteger(v) && v >= DN_MIN && v <= DN_MAX;
const BRANCH_VALUES = ['left', 'right', 'ahead', 'behind'];

let idCounter = 0;

/** A short id that is unique within a session and practically unique across saved files. */
export function createId(prefix = '') {
  idCounter += 1;
  return `${prefix}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** @param {{ width: number, height: number }} size @returns {PageData} */
export function createPageData({ width, height }) {
  return { width, height, scales: [], activeScaleId: null, routes: [], measures: [] };
}

/**
 * @param {{ id?: string, name: string, byteLength: number, fingerprint: string,
 *           pageSizes: { width: number, height: number }[] }} init
 * @returns {Doc} a document with an empty PageData for every page
 */
export function createDoc({ id, name, byteLength, fingerprint, pageSizes }) {
  const pages = {};
  pageSizes.forEach((size, i) => {
    pages[i] = createPageData(size);
  });
  return { id: id ?? createId('d'), name, byteLength, fingerprint, pageCount: pageSizes.length, pages };
}

/** @returns {Project} */
export function createProject() {
  return { documents: [] };
}

/** @returns {Scale} */
export function createScale({ id, name, n, method, ref = null }) {
  return { id: id ?? createId('s'), name, n, method, ref };
}

/** @returns {RoutePt} */
export function createRoutePt({ id, x, y }) {
  return { id: id ?? createId('p'), x, y };
}

/** @returns {Route} */
export function createRoute({ id, name, color, scaleId = null, points = [], bends = {}, markers = [] }) {
  return { id: id ?? createId('r'), name, color, scaleId, points, bends, markers };
}

/** @returns {Marker} */
export function createMarker({ id, kind, pointId, t, branch, dn, from, to }) {
  const marker = { id: id ?? createId('m'), kind, pointId, t };
  if (branch !== undefined) marker.branch = branch;
  if (dn !== undefined) marker.dn = dn;
  if (from !== undefined) Object.assign(marker, { from, to });
  return marker;
}

/** @returns {Measure} */
export function createMeasure({ id, scaleId = null, a, b }) {
  return { id: id ?? createId('q'), scaleId, a, b };
}

/**
 * The first-scale rule: when a page gets its page scale, every route and measure on it that has no scale yet takes it.
 * Routes with a scale of their own keep it. Call it on a commit draft right after pushing the scale onto `page.scales`.
 * It does nothing when the page already had a page scale other than this one.
 * @param {PageData} page
 * @param {string} scaleId
 * @returns {number} how many routes and measures were changed
 */
export function applyFirstScale(page, scaleId) {
  if (page.activeScaleId !== null && page.activeScaleId !== scaleId) return 0;
  if (!page.scales.some((s) => s.id === scaleId)) return 0;
  let changed = 0;
  for (const item of [...page.routes, ...page.measures]) {
    if (item.scaleId === null) {
      item.scaleId = scaleId;
      changed += 1;
    }
  }
  page.activeScaleId = scaleId;
  return changed;
}

// ---------------------------------------------------------------- validation

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v) => typeof v === 'string';
const isPt = (v) => isObj(v) && isNum(v.x) && isNum(v.y);

/**
 * Checks one page of data, for example one read from a save file. Never throws.
 * A stored route must be finished, so it needs at least two points.
 * @param {any} page
 * @param {string} [where] prefix for the messages, for example "Plan.pdf page 2"
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validatePage(page, where = 'page') {
  const errors = [];
  const bad = (msg) => errors.push(`${where}: ${msg}`);
  if (!isObj(page)) {
    bad('is not an object');
    return { ok: false, errors };
  }
  if (!isNum(page.width) || page.width <= 0) bad('width must be a positive number');
  if (!isNum(page.height) || page.height <= 0) bad('height must be a positive number');

  const scaleIds = new Set();
  if (!Array.isArray(page.scales)) bad('scales must be a list');
  else {
    page.scales.forEach((s, i) => {
      const w = `scale ${i + 1}`;
      if (!isObj(s)) return bad(`${w} is not an object`);
      if (!isStr(s.id) || !s.id) bad(`${w} has no id`);
      else if (scaleIds.has(s.id)) bad(`${w} repeats id ${s.id}`);
      else scaleIds.add(s.id);
      if (!isStr(s.name)) bad(`${w} name must be text`);
      if (!isNum(s.n) || s.n <= 0) bad(`${w} n must be a positive number`);
      if (!SCALE_METHODS.includes(s.method)) bad(`${w} method must be one of ${SCALE_METHODS.join(', ')}`);
      if (s.ref !== null && s.ref !== undefined) {
        if (!isObj(s.ref) || !isPt(s.ref.a) || !isPt(s.ref.b) || !isNum(s.ref.lengthMm) || s.ref.lengthMm <= 0) {
          bad(`${w} reference is not valid`);
        }
      } else if (s.method === 'reference') bad(`${w} is a reference scale but has no reference`);
    });
  }
  if (page.activeScaleId !== null && !(isStr(page.activeScaleId) && scaleIds.has(page.activeScaleId))) {
    bad('activeScaleId does not match a scale');
  }
  const scaleOk = (id) => id === null || (isStr(id) && scaleIds.has(id));

  const routeIds = new Set();
  if (!Array.isArray(page.routes)) bad('routes must be a list');
  else {
    page.routes.forEach((r, i) => {
      const w = `route ${i + 1}`;
      if (!isObj(r)) return bad(`${w} is not an object`);
      if (!isStr(r.id) || !r.id) bad(`${w} has no id`);
      else if (routeIds.has(r.id)) bad(`${w} repeats id ${r.id}`);
      else routeIds.add(r.id);
      if (!isStr(r.name)) bad(`${w} name must be text`);
      if (!isStr(r.color)) bad(`${w} color must be text`);
      if (!scaleOk(r.scaleId)) bad(`${w} scaleId does not match a scale`);
      const pointIds = new Map();
      if (!Array.isArray(r.points) || r.points.length < 2) bad(`${w} needs at least two points`);
      else {
        r.points.forEach((p, j) => {
          if (!isObj(p) || !isStr(p.id) || !p.id || !isPt(p)) return bad(`${w} point ${j + 1} is not valid`);
          if (pointIds.has(p.id)) bad(`${w} repeats point id ${p.id}`);
          pointIds.set(p.id, j);
        });
      }
      if (!isObj(r.bends)) bad(`${w} bends must be an object`);
      else {
        for (const [pid, v] of Object.entries(r.bends)) {
          if (!pointIds.has(pid)) bad(`${w} has a bend for a point that does not exist`);
          if (!BEND_VALUES.includes(v)) bad(`${w} bend must be one of ${BEND_VALUES.join(', ')}`);
        }
      }
      if (!Array.isArray(r.markers)) bad(`${w} markers must be a list`);
      else {
        const markerIds = new Set();
        r.markers.forEach((m, j) => {
          const mw = `${w} marker ${j + 1}`;
          if (!isObj(m) || !isStr(m.id) || !m.id) return bad(`${mw} has no id`);
          if (markerIds.has(m.id)) bad(`${mw} repeats id ${m.id}`);
          markerIds.add(m.id);
          if (!MARKER_KINDS.includes(m.kind)) bad(`${mw} kind must be one of ${MARKER_KINDS.join(', ')}`);
          // A marker sits on the segment that starts at its point, so the last point cannot carry one.
          if (!pointIds.has(m.pointId) || pointIds.get(m.pointId) >= pointIds.size - 1) {
            bad(`${mw} does not sit on a segment of the route`);
          }
          if (!isNum(m.t) || m.t < 0 || m.t > 1) bad(`${mw} t must be between 0 and 1`);
          if (m.branch !== undefined && !BRANCH_VALUES.includes(m.branch)) bad(`${mw} branch must be one of ${BRANCH_VALUES.join(', ')}`);
          if (m.kind === 'size') {
            if (!isDn(m.dn)) bad(`${mw} dn must be a whole number from ${DN_MIN} to ${DN_MAX}`);
            if (!isNum(m.from) || !isNum(m.to) || !(m.from >= 0 && m.from <= m.t && m.t <= m.to && m.to <= 1)) bad(`${mw} from and to must be numbers between 0 and 1 around t`);
          }
        });
      }
    });
  }

  if (!Array.isArray(page.measures)) bad('measures must be a list');
  else {
    const ids = new Set();
    page.measures.forEach((m, i) => {
      const w = `measurement ${i + 1}`;
      if (!isObj(m)) return bad(`${w} is not an object`);
      if (!isStr(m.id) || !m.id) bad(`${w} has no id`);
      else if (ids.has(m.id)) bad(`${w} repeats id ${m.id}`);
      else ids.add(m.id);
      if (!scaleOk(m.scaleId)) bad(`${w} scaleId does not match a scale`);
      if (!isPt(m.a) || !isPt(m.b)) bad(`${w} needs two points`);
    });
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Checks a whole project, for example one rebuilt from a save file. Never throws.
 * @param {any} project
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateProject(project) {
  const errors = [];
  if (!isObj(project) || !Array.isArray(project.documents)) {
    return { ok: false, errors: ['project: documents must be a list'] };
  }
  const ids = new Set();
  project.documents.forEach((d, i) => {
    const w = isObj(d) && isStr(d.name) && d.name ? d.name : `document ${i + 1}`;
    if (!isObj(d)) return errors.push(`${w}: is not an object`);
    if (!isStr(d.id) || !d.id) errors.push(`${w}: has no id`);
    else if (ids.has(d.id)) errors.push(`${w}: repeats id ${d.id}`);
    else ids.add(d.id);
    if (!isStr(d.name)) errors.push(`${w}: name must be text`);
    if (!isNum(d.byteLength) || d.byteLength < 0) errors.push(`${w}: byteLength must be a number`);
    if (!isStr(d.fingerprint) || !/^[0-9a-f]{64}$/.test(d.fingerprint)) {
      errors.push(`${w}: fingerprint must be 64 hex digits`);
    }
    if (!Number.isInteger(d.pageCount) || d.pageCount < 0) errors.push(`${w}: pageCount must be a whole number`);
    if (!isObj(d.pages)) return errors.push(`${w}: pages must be an object`);
    for (const [key, page] of Object.entries(d.pages)) {
      const index = Number(key);
      if (!/^\d+$/.test(key) || index >= d.pageCount) {
        errors.push(`${w}: page ${key} is outside the document`);
        continue;
      }
      errors.push(...validatePage(page, `${w} page ${index + 1}`).errors);
    }
  });
  return { ok: errors.length === 0, errors };
}

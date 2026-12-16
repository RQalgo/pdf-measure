// Plain words for what splitting or joining routes does to the elbow count. Pure.

import { routeFittings } from './junctions.js';
import { teesWords } from './route-text.js';

/**
 * The elbows of some routes of a page, counted with the page's other routes taken into account (a route that starts on
 * one gives it a tee instead of an elbow).
 * @param {{ routes: import('./model.js').Route[] }} page @param {string[]} ids the routes to count
 * @returns {{ count90: number, count45: number }}
 */
export function elbowTotals(page, ids) {
  let count90 = 0;
  let count45 = 0;
  for (const r of page.routes) {
    if (!ids.includes(r.id)) continue;
    const e = routeFittings(page, r);
    count90 += e.count90;
    count45 += e.count45;
  }
  return { count90, count45 };
}

/**
 * The page as it would be with some routes taken out and others put in, for a preview of a split or a join.
 * @param {{ routes: import('./model.js').Route[] }} page @param {string[]} removeIds @param {import('./model.js').Route[]} add
 */
export function withRoutes(page, removeIds, add) {
  return { ...page, routes: [...page.routes.filter((r) => !removeIds.includes(r.id)), ...add] };
}

/** The tees of a whole page. @param {{ routes: import('./model.js').Route[] }} page @returns {{ teesStraight: number, teesBranch: number }} */
export function teeTotals(page) {
  let teesStraight = 0;
  let teesBranch = 0;
  for (const r of page.routes) {
    const e = routeFittings(page, r);
    teesStraight += e.teesStraight;
    teesBranch += e.teesBranch;
  }
  return { teesStraight, teesBranch };
}

/** "none", "1 tee (branch)", "2 tees (straight) and 1 tee (branch)". */
export function teeCountsWords({ teesStraight, teesBranch }) {
  const parts = [];
  if (teesStraight) parts.push(teesWords(teesStraight, 'straight'));
  if (teesBranch) parts.push(teesWords(teesBranch, 'branch'));
  return parts.length ? parts.join(' and ') : 'none';
}

/** What a split or join did to the tees of the page, or null when they are the same: "Tees: 1 tee (branch) before, none now." */
export function teeChange(before, after) {
  if (before.teesStraight === after.teesStraight && before.teesBranch === after.teesBranch) return null;
  return `Tees: ${teeCountsWords(before)} before, ${teeCountsWords(after)} now.`;
}

const same = (a, b) => a.count90 === b.count90 && a.count45 === b.count45;

/** "none", "1 × 90°", "1 × 90° and 2 × 45°". */
export function countsWords({ count90, count45 }) {
  const parts = [];
  if (count90) parts.push(`${count90} \u00d7 90\u00b0`);
  if (count45) parts.push(`${count45} \u00d7 45\u00b0`);
  return parts.length ? parts.join(' and ') : 'none';
}

/** "Elbows: 1 × 90° before, 2 × 45° now.", or null when the count is the same. */
export function elbowChange(before, after) {
  return same(before, after) ? null : `Elbows: ${countsWords(before)} before, ${countsWords(after)} now.`;
}

/** What a split did to the elbows: the old sentence when elbows were only lost, else the before and after. */
export function splitElbowNote(before, after) {
  if (same(before, after)) return null;
  const lost90 = before.count90 - after.count90;
  const lost45 = before.count45 - after.count45;
  if (lost90 < 0 || lost45 < 0) return elbowChange(before, after);
  const parts = [];
  if (lost90) parts.push(lost90 === 1 ? 'The 90\u00b0 elbow' : `${lost90} 90\u00b0 elbows`);
  if (lost45) parts.push(lost45 === 1 ? `${parts.length ? 'the' : 'The'} 45\u00b0 elbow` : `${lost45} 45\u00b0 elbows`);
  return `${parts.join(' and ')} at the cut ${lost90 + lost45 > 1 ? 'are' : 'is'} no longer counted.`;
}

/** What a join did to the elbows: "The join adds a 90° elbow." when only added, else the before and after. */
export function joinElbowNote(before, after) {
  if (same(before, after)) return null;
  const add90 = after.count90 - before.count90;
  const add45 = after.count45 - before.count45;
  if (add90 < 0 || add45 < 0) return elbowChange(before, after);
  const part = (n, kind) => (n === 1 ? `a ${kind}\u00b0 elbow` : `${n} \u00d7 ${kind}\u00b0 elbows`);
  const parts = [];
  if (add90) parts.push(part(add90, 90));
  if (add45) parts.push(part(add45, 45));
  return `The join adds ${parts.join(' and ')}.`;
}

const KIND_WORD = { 90: '90\u00b0 elbow', 45: '45\u00b0 elbow' };

/**
 * What placing a tee did to the elbow at its corner, or null when nothing changed. `kind` is what the corner counted before.
 * @param {'90'|'45'|'none'} kind
 */
export function teePlacedNote(kind) {
  return KIND_WORD[kind] ? `Tee (branch) placed. The ${KIND_WORD[kind]} at this corner is no longer counted.` : null;
}

/** The same for removing a tee: `kind` is what the corner counts now. */
export function teeRemovedNote(kind) {
  return KIND_WORD[kind] ? `Tee (branch) removed. The ${KIND_WORD[kind]} at this corner is counted again.` : null;
}

/**
 * What taking a route off a page did to the tees of the others: "1 tee on Route 1 is no longer counted.", or null when no
 * route lost one. Tees that appear (another route taking over a meeting of three) are not mentioned.
 * @param {{ routes: import('./model.js').Route[] }} before @param {{ routes: import('./model.js').Route[] }} after the page without the route
 */
export function deletionTeeNote(before, after) {
  const lost = [];
  for (const r of after.routes) {
    const was = routeFittings(before, r);
    const now = routeFittings(after, r);
    const n = was.teesStraight + was.teesBranch - now.teesStraight - now.teesBranch;
    if (n > 0) lost.push({ name: r.name, n });
  }
  if (!lost.length) return null;
  const total = lost.reduce((sum, l) => sum + l.n, 0);
  const tees = `${total} ${total === 1 ? 'tee' : 'tees'}`;
  return `${tees} on ${lost.length === 1 ? lost[0].name : 'other routes'} ${total === 1 ? 'is' : 'are'} no longer counted.`;
}

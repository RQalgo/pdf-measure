// Plain words for what splitting or joining routes does to the elbow count. Pure.

import { elbows } from './bends.js';

/** @param {import('./model.js').Route[]} routes @returns {{ count90: number, count45: number }} */
export function elbowTotals(routes) {
  let count90 = 0;
  let count45 = 0;
  for (const r of routes) {
    const e = elbows(r);
    count90 += e.count90;
    count45 += e.count45;
  }
  return { count90, count45 };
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
  return KIND_WORD[kind] ? `Tee placed. The ${KIND_WORD[kind]} at this corner is no longer counted.` : null;
}

/** The same for removing a tee: `kind` is what the corner counts now. */
export function teeRemovedNote(kind) {
  return KIND_WORD[kind] ? `Tee removed. The ${KIND_WORD[kind]} at this corner is counted again.` : null;
}

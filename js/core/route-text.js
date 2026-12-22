// How a route length reads on screen: metres when the route has a scale, paper millimetres otherwise.

import { formatMetres, formatPaperMm } from './format.js';

/**
 * @param {{ metres: number|null, paperMm: number }} summary from `routeSummary` or `measureSummary`
 * @param {{ compact?: boolean }} [options] compact leaves out the "no scale" note
 */
export function lengthText(summary, { compact = false } = {}) {
  if (summary.metres != null) return formatMetres(summary.metres);
  return compact ? formatPaperMm(summary.paperMm) : `${formatPaperMm(summary.paperMm)}, no scale`;
}

/** "1 tee (straight)", "3 tees (straight)", "2 tees (branch)". @param {number} n @param {'straight'|'branch'} kind */
export const teesWords = (n, kind) => `${n} ${n === 1 ? 'tee' : 'tees'} (${kind})`;

/**
 * The fitting counts of a route as short pieces, zeros left out: ["3 × 90°", "1 × 45°", "2 tees (straight)", "1 tee (branch)"].
 * @param {{ count90: number, count45: number, teesStraight: number, teesBranch: number }} summary from `routeSummary`
 */
export function fittingParts({ count90, count45, teesStraight, teesBranch }) {
  const parts = [];
  if (count90) parts.push(`${count90} × 90°`);
  if (count45) parts.push(`${count45} × 45°`);
  if (teesStraight) parts.push(teesWords(teesStraight, 'straight'));
  if (teesBranch) parts.push(teesWords(teesBranch, 'branch'));
  return parts;
}

/** The same counts in the short words of the breakdown dialog: ["7 × 90°", "1 × 45°", "12 tees (str)", "1 tee (br)"]. @param {Parameters<typeof fittingParts>[0]} summary */
export function shortFittingParts(summary) {
  return fittingParts(summary).map((part) => part.replace('(straight)', '(str)').replace('(branch)', '(br)'));
}

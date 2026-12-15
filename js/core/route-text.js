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

/**
 * The fitting counts of a route as short pieces, zeros left out: ["3 × 90°", "1 × 45°", "2 tees", "1 valve"].
 * @param {{ count90: number, count45: number, tees: number, valves: number }} summary from `routeSummary`
 */
export function fittingParts({ count90, count45, tees, valves }) {
  const parts = [];
  if (count90) parts.push(`${count90} × 90°`);
  if (count45) parts.push(`${count45} × 45°`);
  if (tees) parts.push(`${tees} ${tees === 1 ? 'tee' : 'tees'}`);
  if (valves) parts.push(`${valves} ${valves === 1 ? 'valve' : 'valves'}`);
  return parts;
}

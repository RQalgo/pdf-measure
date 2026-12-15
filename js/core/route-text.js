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

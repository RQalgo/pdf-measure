// How totals read on screen, in the copied table and in the save file's summary: one place for the wording.

import { formatMetres, formatPaperMm } from './format.js';
import { teesWords } from './route-text.js';

/** "3 routes", "1 route". */
export const routesText = (n) => `${n} ${n === 1 ? 'route' : 'routes'}`;

/** The length part of a total line: metres, or paper millimetres when nothing in it has a scale. @param {{ metres: number|null, paperMm: number }} t */
export function totalLengthText(t) {
  return t.metres != null ? formatMetres(t.metres) : `${formatPaperMm(t.paperMm)} on paper, no scale`;
}

/** The note about routes that are left out of the length, or null. @param {{ unscaledRoutes: number }} t */
export function unscaledNote(t) {
  if (!t.unscaledRoutes) return null;
  const n = t.unscaledRoutes;
  return `${n === 1 ? '1 route has' : `${n} routes have`} no scale and ${n === 1 ? 'is' : 'are'} not in the length (${n === 1 ? 'its' : 'their'} fittings are counted)`;
}

/** "Total, this page: 3 routes, 128.45 m". @param {string} label @param {Parameters<typeof totalLengthText>[0] & { routes: number }} t */
export function totalLine(label, t) {
  return `${label}: ${routesText(t.routes)}, ${totalLengthText(t)}`;
}

/** "12 × 90° elbows, 3 × 45° elbows, 4 tees (straight), 2 tees (branch)" with zeros kept (a total of zero is information). */
export function totalCountsText(t) {
  const s = (n) => (n === 1 ? '' : 's');
  return `${t.count90} × 90° elbow${s(t.count90)}, ${t.count45} × 45° elbow${s(t.count45)}, ${teesWords(t.teesStraight, 'straight')}, ${teesWords(t.teesBranch, 'branch')}`;
}

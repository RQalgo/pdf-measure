// What a route's results say, and how its figures go into the pipe list. Pure: no DOM, no store.

import { roundHalf } from './format.js';
import { routeSummary } from './totals.js';

/** Metres with two decimals as a plain number, rounded the way the screen rounds. */
export const plainMetres = (m) => (roundHalf(m, 2) + 0).toFixed(2);

/** The name of the downloaded pipe list: the PDF's name without ".pdf", with what a file name cannot hold replaced. */
export function listFileName(pdfName) {
  return `${String(pdfName).replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')} - pipe lengths.xlsx`;
}

/**
 * Everything the results block shows for one route.
 * @param {import('./model.js').PageData} page
 * @param {import('./model.js').Route} route
 */
export function routeResult(page, route) {
  const summary = routeSummary(page, route);
  const scale = route.scaleId == null ? null : page.scales.find((s) => s.id === route.scaleId) ?? null;
  return { name: route.name, summary, scale, scaled: summary.metres != null };
}

// How quick measurements are named and worded. Pure.

import { lengthText } from './route-text.js';
import { scaleText } from './scale-ops.js';
import { measureSummary } from './totals.js';

/** "M1", "M2" ...: the position in the page's list, counting from 1. Deleting one renumbers the ones after it. */
export const measureName = (page, measureId) => `M${page.measures.findIndex((m) => m.id === measureId) + 1}`;

/**
 * The length of a measurement, and the scale it was read at when that is not the page scale (a measurement from an older file can have another one).
 * @param {import('./model.js').PageData} page
 * @param {{ scaleId: string|null, a: { x: number, y: number }, b: { x: number, y: number } }} measure
 * @param {{ compact?: boolean }} [options] compact leaves out "no scale"
 * @returns {{ length: string, scale: string|null }}
 */
export function measureWords(page, measure, { compact = false } = {}) {
  const scale = measure.scaleId !== page.activeScaleId ? page.scales.find((s) => s.id === measure.scaleId) : null;
  return { length: lengthText(measureSummary(page, measure), { compact }), scale: scale ? scaleText(scale.n) : null };
}

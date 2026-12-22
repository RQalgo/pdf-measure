// The small picture at the top of a route's breakdown: the route pulled straight and drawn to scale, with its elbows and
// tees where they are, a few round distances and a legend of what is on it.

import { itemSpans } from '../core/breakdown.js';
import { formatMetres, formatPaperMm } from '../core/format.js';
import { fittingParts } from '../core/route-text.js';
import { svg } from '../view/overlay.js';

const LINE_Y = 22;
const TICK = 14;
const LABEL_Y = 52;
const HEIGHT = 56;
const CHAR_PX = 6.2; // about the width of a digit of the labels
const LABEL_GAP_PX = 8;
const MAX_LABELS = 6;
const LEGEND = [['elbow', 'elbow', ['90', '45']], ['tee-straight', 'tee (str)', ['tee-straight']], ['tee-branch', 'tee (br)', ['tee-branch']]];

/**
 * Round distances from 0, then the total: the smallest step of 1, 2, 2.5 or 5 (times a power of ten) that gives at most
 * MAX_LABELS labels which do not touch. @returns {{ at: number, text: string, anchor: string }[]} `at` is 0 to 1
 */
function labelsFor(total, unit, width) {
  const totalText = unit === 'm' ? formatMetres(total) : formatPaperMm(total);
  const totalStart = width - totalText.length * CHAR_PX;
  const ends = [{ at: 0, text: '0', anchor: 'start' }, { at: 1, text: totalText, anchor: 'end' }];
  if (!(total > 0)) return ends;
  for (let power = 10 ** Math.floor(Math.log10(total) - 2); power <= total; power *= 10) {
    for (const step of [1, 2, 2.5, 5].map((f) => f * power)) {
      if (total / step > 20) continue;
      const inner = [];
      let free = CHAR_PX + LABEL_GAP_PX; // where the next label may start
      let fits = true;
      for (let k = 1; k * step < total; k++) {
        const text = String(Number((k * step).toPrecision(6)));
        const half = (text.length * CHAR_PX) / 2;
        const x = ((k * step) / total) * width;
        if (x + half + LABEL_GAP_PX > totalStart) continue; // too close to the total
        if (x - half < free) fits = false;
        free = x + half + LABEL_GAP_PX;
        inner.push({ at: (k * step) / total, text, anchor: 'middle' });
      }
      if (fits && inner.length <= MAX_LABELS - 2) return [ends[0], ...inner, ends[1]];
    }
  }
  return ends;
}

const percent = (at) => `${(at * 100).toFixed(2)}%`;

/** @param {import('../core/breakdown.js').RouteBreakdown} b @param {number} width px the strip will be drawn at */
export function routeStrip(b, width) {
  const scaled = b.scaleN != null;
  const total = scaled ? b.total : b.paperMm;
  const spans = itemSpans(b);
  const wrap = document.createElement('div');
  wrap.className = 'bd-strip';
  const root = svg('svg', { height: HEIGHT, role: 'img' }, wrap);
  const counted = fittingParts(b.counts).join(', ');
  root.setAttribute('aria-label', `${b.name} to scale, ${scaled ? formatMetres(total) : `${formatPaperMm(total)} on paper`}: ${counted || 'no fittings'}`);
  svg('line', { class: 'bd-strip-line', x1: 0, x2: '100%', y1: LINE_Y, y2: LINE_Y }, root);
  const present = new Set();
  b.items.forEach((item, i) => {
    if (item.type !== 'fitting') return;
    present.add(item.kind);
    const x = percent(b.lengthPt > 0 ? spans[i].from / b.lengthPt : 0);
    if (item.kind === 'tee-straight') svg('line', { class: 'bd-strip-tee-straight', x1: x, x2: x, y1: LINE_Y, y2: LINE_Y + TICK }, root);
    else if (item.kind === 'tee-branch') svg('line', { class: 'bd-strip-tee-branch', x1: x, x2: x, y1: LINE_Y - TICK, y2: LINE_Y }, root);
    else svg('circle', { class: 'bd-strip-elbow', cx: x, cy: LINE_Y, r: 3.5 }, root);
  });
  for (const label of labelsFor(total, scaled ? 'm' : 'mm', width)) {
    const text = svg('text', { x: percent(label.at), y: LABEL_Y, 'text-anchor': label.anchor }, root);
    text.textContent = label.text;
  }
  const legend = document.createElement('p');
  legend.className = 'bd-legend';
  for (const [className, words, kinds] of LEGEND) {
    if (!kinds.some((k) => present.has(k))) continue;
    const item = document.createElement('span');
    item.className = className;
    item.textContent = words;
    legend.appendChild(item);
  }
  if (legend.childElementCount) wrap.appendChild(legend);
  return wrap;
}

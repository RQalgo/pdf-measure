// The page with every difference between auto-trace and the person's routes, drawn over the lines of the drawing. Pure.

import { isRight } from './score.mjs';

const MARGIN_PT = 30;
const escape = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const path = (routes) => routes.map((r) => `M${r.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}`).join('');

/** @param {{ name: string, tries: object[], drawing: import('../../js/pdf/lines.js').StyledLines }[]} pages */
export function reportPage(pages) {
  const parts = [];
  pages.forEach(({ name, tries, drawing }, n) => {
    parts.push(`<h2>${escape(name)}</h2>`);
    const wrong = tries.filter((c) => !isRight(c));
    // The drawing itself once, however many figures show a part of it.
    if (wrong.length) parts.push(`<svg width="0" height="0" class="store"><defs><g id="page${n}">${linesOf(drawing)}</g></defs></svg>`);
    if (!wrong.length) parts.push('<p>Every click gives the same pipes.</p>');
    const shown = new Set();
    for (const c of wrong) {
      const what = `${c.system}: ${path(c.traced)}`;
      if (shown.has(what)) continue; // another click with the same result
      shown.add(what);
      parts.push(figure(c, n));
    }
  });
  return `<!DOCTYPE html><meta charset="utf-8"><title>Auto-trace compared</title><style>body{font:14px system-ui;margin:20px}figure{margin:0 0 28px}svg{width:100%;max-height:90vh;border:1px solid #ccc}.store{display:block;height:0;border:0}
.theirs{stroke:#12a150;stroke-width:3}.missed{stroke:#d61f1f;stroke-width:6}.added{stroke:#f08c00;stroke-width:6}.traced{stroke:#1d4ed8;stroke-width:1.2}path{fill:none;vector-effect:non-scaling-stroke}</style>
<p>Green: traced by the person. Blue: auto-trace. Red: missed. Orange: added. The ring is the click.</p>${parts.join('\n')}`;
}

function linesOf({ seg, style, styles }) {
  const byColor = new Map();
  for (let i = 0; i < style.length; i++) {
    const color = styles[style[i]].color || '#999999';
    if (!byColor.has(color)) byColor.set(color, []);
    const [ax, ay, bx, by] = Array.from(seg.subarray(4 * i, 4 * i + 4), (v) => v.toFixed(1));
    byColor.get(color).push(`M${ax} ${ay}L${bx} ${by}`);
  }
  return [...byColor].map(([color, d]) => `<path stroke="${color}" stroke-width="0.7" opacity="0.45" d="${d.join('')}"/>`).join('');
}

function figure(c, page) {
  const points = [...c.theirs.flat(), ...c.traced.flat()];
  const x0 = Math.min(...points.map((p) => p.x)) - MARGIN_PT, x1 = Math.max(...points.map((p) => p.x)) + MARGIN_PT;
  const y0 = Math.min(...points.map((p) => p.y)) - MARGIN_PT, y1 = Math.max(...points.map((p) => p.y)) + MARGIN_PT;
  const runs = (list) => path(list.map((r) => [r.from, r.to]));
  const share = (v) => `${Math.round(100 * v)} %`;
  return `<figure><figcaption>System ${c.system + 1}, click at ${c.at.x.toFixed(1)}, ${c.at.y.toFixed(1)}: found ${share(c.found)}, added ${share(c.extra)}, another system ${share(c.other)}, twice ${share(c.twice)}</figcaption>
<svg viewBox="${x0.toFixed(1)} ${y0.toFixed(1)} ${(x1 - x0).toFixed(1)} ${(y1 - y0).toFixed(1)}"><use href="#page${page}"/>
<path class="missed" opacity="0.5" d="${runs(c.missed)}"/><path class="added" opacity="0.5" d="${runs(c.added)}"/><path class="theirs" opacity="0.6" d="${path(c.theirs)}"/><path class="traced" d="${path(c.traced)}"/>
<circle cx="${c.at.x}" cy="${c.at.y}" r="${Math.max(3, (x1 - x0) / 150)}" fill="none" stroke="#c026d3" stroke-width="2" vector-effect="non-scaling-stroke"/></svg></figure>`;
}

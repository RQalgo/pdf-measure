// Draws the reference line the page scale was measured from, faintly, so it is clear what the number came from. It is
// shown only while the Scale section of the panel is open, so it never clutters the drawing otherwise.

import { formatMm } from '../core/format.js';
import { svg } from './overlay.js';
import { drawLabel } from './routes-layer.js';

const COLOR = '#0b62b5';
const TICK_PX = 7;
const MIN_LABEL_PX = 120; // a reference shorter than this on screen gets no label

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('./viewport.js').createViewport>,
 *           overlay: ReturnType<typeof import('./overlay.js').createOverlay> }} deps
 */
export function createScaleRefLayer({ store, viewport, overlay }) {
  let shown = false;

  function draw(g) {
    const page = store.activePage();
    if (!page || !shown) return;
    for (const scale of page.scales) {
      if (!scale.ref || scale.id !== page.activeScaleId) continue;
      const a = viewport.toScreen(scale.ref.a);
      const b = viewport.toScreen(scale.ref.b);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1) continue;
      const group = svg('g', { 'data-scale-id': scale.id, opacity: 0.55 }, g);
      const line = { x1: a.x, y1: a.y, x2: b.x, y2: b.y, fill: 'none', 'stroke-linecap': 'round' };
      svg('line', { ...line, stroke: '#ffffff', 'stroke-width': 4 }, group);
      svg('line', { ...line, stroke: COLOR, 'stroke-width': 1.6, 'stroke-dasharray': '6 4' }, group);
      const nx = (-(b.y - a.y) / len) * TICK_PX;
      const ny = ((b.x - a.x) / len) * TICK_PX;
      for (const p of [a, b]) {
        svg('line', { x1: p.x - nx, y1: p.y - ny, x2: p.x + nx, y2: p.y + ny, stroke: COLOR, 'stroke-width': 1.6 }, group);
      }
      if (len >= MIN_LABEL_PX) {
        const label = drawLabel(group, [`Reference ${formatMm(scale.ref.lengthMm)}`], { color: COLOR });
        label.moveTo((a.x + b.x) / 2 + ny * 2.2, (a.y + b.y) / 2 - nx * 2.2);
      }
    }
  }

  overlay.addLayer('scale-ref', draw, { z: 5 });

  return {
    /** Shows or hides the line: the panel calls it as its Scale section opens and closes. */
    setShown(on) {
      if (on === shown) return;
      shown = on;
      overlay.invalidate('scale-ref');
    },
  };
}

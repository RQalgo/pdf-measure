// Draws the reference line a scale was measured from, faintly, while that scale is the active one on the page, so it is
// always clear what the number came from. A scale hovered in the panel is shown too, even when it is not active.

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
  let hoverId = null;

  function draw(g) {
    const page = store.activePage();
    if (!page) return;
    const shown = new Set([page.activeScaleId, hoverId]);
    for (const scale of page.scales) {
      if (!scale.ref || !shown.has(scale.id)) continue;
      const hovered = scale.id === hoverId;
      const a = viewport.toScreen(scale.ref.a);
      const b = viewport.toScreen(scale.ref.b);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1) continue;
      const group = svg('g', { 'data-scale-id': scale.id, opacity: hovered ? 0.95 : 0.55 }, g);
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
    /** Shows the reference of a scale that is not active, for as long as the pointer is on it in the panel. Null ends it. */
    setHover(scaleId) {
      if (scaleId === hoverId) return;
      hoverId = scaleId;
      overlay.invalidate('scale-ref');
    },
  };
}

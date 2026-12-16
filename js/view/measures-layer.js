// Draws the quick measurements of the active page: a thin dimension line with a small tick across each end and a
// compact label ("M1 · 12.34 m"). Dark slate with a white edge, so it differs from the coloured routes and from the
// dashed blue scale reference. The selected one is heavier; a hovered one is slightly heavier. Labels keep clear of each
// other and of route labels, are hidden on a measurement too short on screen unless it is selected or hovered, and fade
// while a route or measurement is being drawn. Sizes are in screen pixels.

import { measureName, measureWords } from '../core/measure-text.js';
import { drawLabel, placeLabelAlong } from './routes-layer.js';
import { labelBoxes } from './fittings-layer.js';
import { svg } from './overlay.js';

export const MEASURE_COLOR = '#1f2d3d';
const TICK_PX = 6;
const MIN_LABEL_SCREEN_LENGTH = 40;
const DIMMED_LABEL_OPACITY = 0.12;

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('./viewport.js').createViewport>,
 *           overlay: ReturnType<typeof import('./overlay.js').createOverlay>,
 *           routesLayer: { dimmed: boolean } }} deps
 */
export function createMeasuresLayer({ store, viewport, overlay, routesLayer }) {
  let hoverId = null;
  let preview = null;
  let dimmed = false;

  /** The line, its end ticks and its edge, drawn into `parent` between two screen points. */
  function strokeMeasure(parent, a, b, { state }) {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const weight = state === 'selected' ? 2.4 : state === 'hover' ? 2 : 1.6;
    const line = { x1: a.x, y1: a.y, x2: b.x, y2: b.y, 'stroke-linecap': 'round' };
    if (state === 'selected') svg('line', { ...line, stroke: MEASURE_COLOR, 'stroke-width': 11, 'stroke-opacity': 0.16 }, parent);
    svg('line', { ...line, stroke: '#ffffff', 'stroke-width': weight + 3, 'stroke-opacity': 0.9 }, parent);
    svg('line', { ...line, stroke: MEASURE_COLOR, 'stroke-width': weight }, parent);
    if (len < 1) return;
    const nx = (-(b.y - a.y) / len) * TICK_PX;
    const ny = ((b.x - a.x) / len) * TICK_PX;
    for (const p of [a, b]) {
      const tick = { x1: p.x - nx, y1: p.y - ny, x2: p.x + nx, y2: p.y + ny, 'stroke-linecap': 'round' };
      svg('line', { ...tick, stroke: '#ffffff', 'stroke-width': weight + 3, 'stroke-opacity': 0.9 }, parent);
      svg('line', { ...tick, stroke: MEASURE_COLOR, 'stroke-width': weight }, parent);
    }
  }

  function draw(g) {
    const page = store.activePage();
    if (!page || !page.measures.length) return;
    const sel = store.selection;
    const selectedId = sel?.type === 'measure' ? sel.id : null;
    const rank = (m) => (m.id === selectedId ? 2 : m.id === hoverId ? 1 : 0);
    const shown = page.measures.map((m) => (preview && preview.id === m.id ? preview : m));
    const drawn = shown.map((m) => {
      const a = viewport.toScreen(m.a);
      const b = viewport.toScreen(m.b);
      const state = preview && preview.id === m.id ? 'draft' : m.id === selectedId ? 'selected' : m.id === hoverId ? 'hover' : 'normal';
      return { m, a, b, state, rank: rank(m), length: Math.hypot(b.x - a.x, b.y - a.y) };
    });
    for (const d of [...drawn].sort((x, y) => x.rank - y.rank)) {
      const group = svg('g', { 'data-measure-id': d.m.id, 'data-state': d.state }, g);
      strokeMeasure(group, d.a, d.b, d);
    }

    // Labels on top: selected first, then hovered, then the longest. Route labels are already on screen and keep their place.
    const labels = svg('g', { class: 'labels' }, g);
    const placed = labelBoxes(overlay.root);
    const stage = { width: viewport.stageWidth, height: viewport.stageHeight };
    const fade = dimmed || routesLayer.dimmed;
    for (const d of [...drawn].sort((x, y) => y.rank - x.rank || y.length - x.length)) {
      if (d.length < MIN_LABEL_SCREEN_LENGTH && !d.rank) continue;
      const words = measureWords(page, d.m, { compact: false });
      const text = `${measureName(page, d.m.id)} · ${words.length}${words.scale ? ` at ${words.scale}` : ''}`;
      const label = drawLabel(labels, [text], { color: MEASURE_COLOR, bold: d.state === 'selected' });
      label.g.dataset.measureId = d.m.id;
      if (!placeLabelAlong(label, [d.a, d.b], placed, stage, { force: d.rank > 0 })) label.g.remove();
      else if (fade && d.state !== 'draft') label.g.setAttribute('opacity', String(DIMMED_LABEL_OPACITY));
    }
  }

  overlay.addLayer('measures', draw, { z: 11 });

  return {
    get hoverId() { return hoverId; },
    /** Highlights a measurement as the pointer moves over it. */
    setHover(id) {
      if (id === hoverId) return;
      hoverId = id;
      overlay.invalidate('measures');
    },
    /** Draws `measure` in place of the stored one with the same id, for a drag that is not committed yet. Null ends it. */
    setPreview(measure) {
      preview = measure;
      overlay.invalidate('measures');
    },
    /** Fades the labels while a measurement is being drawn or dragged. */
    setDimmed(on) {
      if (on === dimmed) return;
      dimmed = on;
      overlay.invalidate('measures');
    },
  };
}

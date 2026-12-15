// SVG overlay with named layers, drawn in screen space so line widths and handles keep their size at any zoom.
// Each layer is a <g>. `draw(g, viewport)` is called when the viewport changes or the layer is invalidated;
// the layer's content is cleared first, so draw functions only add elements.

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Creates an SVG element with attributes. Text goes in through `textContent`, never as markup.
 * @param {string} tag
 * @param {Record<string, string|number>} [attrs]
 * @param {Element} [parent]
 * @returns {SVGElement}
 */
export function svg(tag, attrs = {}, parent) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (parent) parent.appendChild(el);
  return el;
}

/**
 * @param {{ container: HTMLElement, viewport: ReturnType<typeof import('./viewport.js').createViewport> }} deps
 */
export function createOverlay({ container, viewport }) {
  const root = svg('svg', { class: 'overlay', 'aria-hidden': 'true' });
  container.appendChild(root);
  /** @type {Map<string, { id: string, z: number, g: SVGGElement, draw: Function }>} */
  const layers = new Map();
  const stale = new Set();
  let frame = 0;

  function drawLayer(layer) {
    layer.g.replaceChildren();
    try {
      layer.draw(layer.g, viewport);
    } catch (err) {
      // One broken layer must not stop the others from drawing.
      console.error(`Overlay layer "${layer.id}" failed:`, err);
    }
  }

  function flush() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    for (const id of stale) {
      const layer = layers.get(id);
      if (layer) drawLayer(layer);
    }
    stale.clear();
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(flush);
  }

  const overlay = {
    root,
    /** Adds a layer. Higher `z` draws on top. Adding an existing id replaces that layer. */
    addLayer(id, draw, { z = 0 } = {}) {
      overlay.removeLayer(id);
      const g = svg('g', { 'data-layer': id });
      const layer = { id, z, g, draw };
      layers.set(id, layer);
      const above = [...layers.values()].filter((l) => l.z > z).sort((a, b) => a.z - b.z)[0];
      root.insertBefore(g, above ? above.g : null);
      stale.add(id);
      schedule();
      return g;
    },
    removeLayer(id) {
      const layer = layers.get(id);
      if (!layer) return;
      layer.g.remove();
      layers.delete(id);
      stale.delete(id);
    },
    /** Redraws one layer, or all of them, on the next frame. */
    invalidate(id) {
      if (id === undefined) for (const key of layers.keys()) stale.add(key);
      else if (layers.has(id)) stale.add(id);
      schedule();
    },
    /** Draws everything that is waiting, now. Used by tests and by code that needs the result at once. */
    flush,
    /** Matches the SVG to the stage size in CSS pixels. */
    resize(width, height) {
      root.setAttribute('width', String(width));
      root.setAttribute('height', String(height));
      root.setAttribute('viewBox', `0 0 ${width} ${height}`);
    },
    layerIds() {
      return [...layers.keys()];
    },
  };

  viewport.on('change', () => overlay.invalidate());
  return overlay;
}

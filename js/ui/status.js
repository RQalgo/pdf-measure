// Status bar: page, zoom, scale and a hint line. A page with no scale says so, in a warning colour.
// Zoom is shown relative to the printed size on a 96 dpi screen, like most PDF viewers.

import { scaleText } from '../core/scale-ops.js';

const CSS_PX_PER_POINT = 96 / 72;

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('../view/viewport.js').createViewport> }} deps
 */
export function createStatus({ store, viewport }) {
  const $ = (id) => document.getElementById(id);
  const pageEl = $('status-page');
  const zoomEl = $('status-zoom');
  const scaleEl = $('status-scale');
  const hintEl = $('status-hint');

  function refresh() {
    const doc = store.activeDoc();
    pageEl.textContent = doc ? `Page ${store.activePageIndex + 1} of ${doc.pageCount}` : 'No file open';
    zoomEl.textContent = doc ? `${Math.round((viewport.scale / CSS_PX_PER_POINT) * 100)}%` : '–';
    const page = store.activePage();
    const active = page && page.scales.find((s) => s.id === page.activeScaleId);
    const unscaled = !!page && !active;
    scaleEl.textContent = !page ? '–' : unscaled ? 'not set, lengths are paper mm' : `${scaleText(active.n)}${page.scales.length > 1 ? ` · ${active.name}` : ''}`;
    scaleEl.parentElement.classList.toggle('status-unscaled', unscaled);
  }

  for (const event of ['active', 'page', 'documents']) store.on(event, refresh);
  viewport.on('change', refresh);
  refresh();

  return {
    refresh,
    /** Shows a one-line hint at the right of the bar. Pass '' to clear it. */
    hint(text) {
      hintEl.textContent = text;
    },
  };
}

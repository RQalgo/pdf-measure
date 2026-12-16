// Status bar: the sheet size, zoom, scale and a hint line (the page control is in the top bar, pages.js). A page with no scale says so, in a warning colour.
// Zoom is shown relative to the printed size on a 96 dpi screen, like most PDF viewers.

import { scaleText } from '../core/scale-ops.js';
import { pageSizeLabel } from './names.js';

const CSS_PX_PER_POINT = 96 / 72;

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('../view/viewport.js').createViewport> }} deps
 */
export function createStatus({ store, viewport }) {
  const $ = (id) => document.getElementById(id);
  const sheetEl = $('status-page');
  const zoomEl = $('status-zoom');
  const scaleEl = $('status-scale');
  const hintEl = $('status-hint');

  function refresh() {
    const doc = store.activeDoc();
    zoomEl.textContent = doc ? `${Math.round((viewport.scale / CSS_PX_PER_POINT) * 100)}%` : '–';
    const page = store.activePage();
    sheetEl.textContent = !doc ? 'No file open' : page ? pageSizeLabel(page.width, page.height) : '';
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
      hintEl.title = text; // the whole hint, for when the bar is too narrow to show it
    },
  };
}

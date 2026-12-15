// Status bar: page, zoom, scale and a hint line.
// Zoom is shown relative to the printed size on a 96 dpi screen, like most PDF viewers.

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
    scaleEl.textContent = !page ? '–' : active ? `1:${Number(active.n.toFixed(2))}` : 'not set';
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

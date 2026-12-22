// The totals pinned at the very bottom of the side panel, laid out like the selected route above them: a small label with the
// breakdown button, the length in big type, then a quiet line with the route count and the fittings. One block for the whole file,
// and, only when routes are on more than one page, a block for the page in front above it. Lengths and fittings only; quick measurements are not in them. A route without a
// scale cannot be added in metres, so a quiet line says how many are left out. Export downloads the file's table (core/results.js
// `exportRows`) as a CSV file, after reading the pages whose pipe sizes are not known yet. The sums are in core/totals.js and the wording in core/totals-text.js.

import { csvFileName, exportRows, rowsToCsv } from '../core/results.js';
import { pageTotals, projectTotals } from '../core/totals.js';
import { quietNote, routesText } from '../core/totals-text.js';
import { formatMetres, formatPaperMm } from '../core/format.js';
import { fittingParts } from '../core/route-text.js';
import { icon } from './icons.js';
import { downloadText } from './save-io.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** The fitting counts as quiet chips, a kind with none left out: "2 × 90°  1 tee (straight)". */
function counts(t) {
  const row = el('span', 'tt-counts');
  const parts = fittingParts(t);
  if (!parts.length) row.appendChild(el('span', 'tt-count', 'no fittings'));
  parts.forEach((text, i) => {
    if (i) row.append(' ');
    row.appendChild(el('span', 'tt-count', text));
  });
  return row;
}

/**
 * @param {{ container: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           breakdown: ReturnType<typeof import('./breakdown-dialog.js').createBreakdownDialog>,
 *           sizes: ReturnType<typeof import('../sizes/index.js').createSizes> }} deps
 */
export function createTotalsPanel({ container, store, toast, breakdown, sizes }) {
  container.title = 'Totals of routes only. Quick measurements are not included. Added up from exact lengths, so it can differ by 0.01 m from adding the rounded figures.';
  const body = el('div', 'tt-body');
  container.append(body);

  // Made once and moved into the file block on each redraw, so a click that lands while the totals are being redrawn is not lost.
  const exportButton = el('button', 'btn btn-small tt-export', 'Export');
  exportButton.type = 'button';
  exportButton.title = 'Downloads the table of the whole file as a CSV file, ready for Excel';
  exportButton.addEventListener('click', async () => {
    const doc = store.activeDoc();
    if (!doc) return;
    const { id, pages } = doc; // the table is of the drawing as it is now, whatever is edited while pages are read
    const name = csvFileName(doc.name);
    exportButton.disabled = true; // a second click does nothing
    exportButton.textContent = 'Exporting\u2026';
    try {
      const withRoutes = Object.keys(pages).map(Number).filter((i) => pages[i].routes.length);
      const found = await sizes.ensure(id, withRoutes, pages);
      if (!store.getDoc(id)) return; // closed meanwhile
      downloadText(rowsToCsv(exportRows({ pages }, { sizesOf: (i) => found.get(i) })), name, 'text/csv');
      toast.success(`Table downloaded as \u201c${name}\u201d.`, { keep: true });
    } catch (err) {
      console.warn('Export failed:', err);
      toast.error('The table could not be exported. Try again.');
    } finally {
      exportButton.disabled = false;
      exportButton.textContent = 'Export';
    }
  });

  /**
   * One block: label line (with the breakdown button, and Export on the file block), the length, then the route count and fittings.
   * `open` is null for a page with no routes, which has nothing to break down.
   */
  function section(scope, label, t, { breakdownLabel, open, withExport }) {
    const block = el('div', `tt-section tt-${scope}`);
    block.dataset.scope = scope;
    const head = el('div', 'tt-head');
    head.appendChild(el('span', 'tt-label', label));
    const tail = el('span', 'tt-tail');
    if (open) {
      const button = el('button', 'tt-steps');
      button.type = 'button';
      button.title = breakdownLabel;
      button.setAttribute('aria-label', breakdownLabel);
      button.appendChild(icon('steps'));
      button.addEventListener('click', () => open(button));
      tail.appendChild(button);
    }
    if (withExport) tail.appendChild(exportButton);
    head.appendChild(tail);
    block.appendChild(head);
    if (!t.routes) {
      block.appendChild(el('div', 'tt-empty', 'No routes on this page'));
      return block;
    }
    const total = el('div', 'tt-total');
    total.append(el('span', 'tt-big', t.metres != null ? formatMetres(t.metres) : formatPaperMm(t.paperMm)));
    if (t.metres == null) total.append(el('span', 'tt-sub', 'on paper, no scale'));
    const meta = el('div', 'tt-meta');
    meta.append(el('span', 'tt-routes', routesText(t.routes)), ' ', counts(t));
    block.append(total, meta);
    const note = quietNote(t);
    if (note && scope === 'file') block.appendChild(el('div', 'tt-note', note));
    return block;
  }

  /** What was drawn last. Nothing is redrawn when it is the same, so a press on Export is never lost to a redraw in the middle of the click. */
  let drawn = null;

  function render() {
    const doc = store.activeDoc();
    const file = doc ? projectTotals({ documents: [doc] }) : { routes: 0 };
    container.hidden = !file.routes;
    if (container.hidden) {
      drawn = null;
      return;
    }
    const page = file.pages > 1 ? pageTotals(store.activePage()) : null;
    const key = JSON.stringify([store.activeDocId, store.activePageIndex, file, page]);
    if (key === drawn) return;
    drawn = key;
    const sections = [];
    if (page) {
      sections.push(section('page', 'This page', page, {
        breakdownLabel: 'Breakdown of every route on this page', withExport: false,
        open: page.routes ? (opener) => breakdown.openPage(store.activeDocId, store.activePageIndex, opener) : null,
      }));
    }
    sections.push(section('file', 'This file', file, {
      breakdownLabel: 'Breakdown of every route in this file', withExport: true, open: (opener) => breakdown.openFile(store.activeDocId, opener),
    }));
    body.replaceChildren(...sections);
  }

  for (const event of ['page', 'active', 'documents']) store.on(event, render);
  render();
  return { render };
}

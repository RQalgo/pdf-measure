// The totals pinned at the very bottom of the side panel: one line for the whole file, and, only when routes are on more than
// one page, a smaller one for the page in front. Lengths and fittings only; quick measurements are not in them. A route without a
// scale cannot be added in metres, so a quiet line says how many are left out. Export copies the file's table (core/results.js
// `exportRows`) to the clipboard. The sums are in core/totals.js and the wording in core/totals-text.js.

import { exportRows } from '../core/results.js';
import { pageTotals, projectTotals } from '../core/totals.js';
import { panelLine, quietNote, routesText } from '../core/totals-text.js';
import { fittingParts } from '../core/route-text.js';
import { copyRows } from './copy.js';
import { icon } from './icons.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** The fitting counts as one quiet row, a kind with none left out: "2 × 90°  1 tee (straight)". */
function counts(t) {
  const row = el('div', 'tt-counts');
  const parts = fittingParts(t);
  if (!parts.length) row.textContent = 'no fittings';
  for (const text of parts) row.appendChild(el('span', 'tt-count', text));
  return row;
}

/**
 * @param {{ container: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           breakdown: ReturnType<typeof import('./breakdown-dialog.js').createBreakdownDialog> }} deps
 */
export function createTotalsPanel({ container, store, toast, breakdown }) {
  container.title = 'Totals of routes only. Quick measurements are not included. Added up from exact lengths, so it can differ by 0.01 m from adding the rounded figures.';
  const body = el('div', 'tt-body');
  const exportButton = el('button', 'btn btn-small tt-export', 'Export');
  exportButton.type = 'button';
  exportButton.title = 'Copies the table to the clipboard, ready to paste into Excel';
  container.append(body, exportButton);

  exportButton.addEventListener('click', () => {
    const doc = store.activeDoc();
    if (doc) copyRows(exportRows(doc), { toast, done: 'Table copied. Paste it into Excel.', title: 'Export' });
  });

  /** The fitting counts of a total, with the button that opens its breakdown at the start of the row (the end is under Export). */
  function countsRow(t, label, open) {
    const row = el('div', 'tt-row');
    const button = el('button', 'tt-steps');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.appendChild(icon('steps'));
    button.addEventListener('click', () => open(button));
    row.append(button, counts(t));
    return row;
  }

  function render() {
    const doc = store.activeDoc();
    const file = doc ? projectTotals({ documents: [doc] }) : { routes: 0 };
    container.hidden = !file.routes;
    if (container.hidden) return;
    const lines = el('div', 'tt-section');
    lines.dataset.scope = 'file';
    lines.append(el('div', 'tt-line', panelLine('This file', file)), countsRow(file, 'Breakdown of every route in this file', (opener) => breakdown.openFile(store.activeDocId, opener)));
    const note = quietNote(file);
    if (note) lines.appendChild(el('div', 'tt-note', note));
    const sections = [lines];
    if (file.pages > 1) {
      const page = pageTotals(store.activePage());
      const second = el('div', 'tt-section tt-page');
      second.dataset.scope = 'page';
      second.append(el('div', 'tt-line tt-line-small', page.routes ? panelLine('This page', page) : `This page: ${routesText(0)}`));
      if (page.routes) second.appendChild(countsRow(page, 'Breakdown of every route on this page', (opener) => breakdown.openPage(store.activeDocId, store.activePageIndex, opener)));
      sections.push(second);
    }
    body.replaceChildren(...sections);
  }

  for (const event of ['page', 'active', 'documents']) store.on(event, render);
  render();
  return { render };
}

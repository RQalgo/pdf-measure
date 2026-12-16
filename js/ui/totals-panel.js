// The totals pinned at the very bottom of the side panel: every route on this page, and, when other pages or files also
// have routes, every route of every open file. Lengths and fittings only; quick measurements are not in them. A route without
// a scale cannot be added in metres, so it is named in a warning line and left out of the length, while its fittings are counted.
// "Copy all routes on this page" copies the page's table, with a total row at the end. The sums are in core/totals.js and the
// wording in core/totals-text.js.

import { routesTableRows } from '../core/results.js';
import { pageTotals, projectTotals } from '../core/totals.js';
import { totalLine, unscaledNote } from '../core/totals-text.js';
import { copyRows } from './copy.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** A dense row of the four fitting counts: 90° elbows, 45° elbows, tees (straight), tees (branch). */
function counts(t) {
  const row = el('dl', 'tt-counts');
  for (const [label, value, title] of [['90°', t.count90, '90° elbows'], ['45°', t.count45, '45° elbows'], ['Tees (straight)', t.teesStraight, 'Tees (straight)'], ['Tees (branch)', t.teesBranch, 'Tees (branch)']]) {
    const cell = el('div', 'tt-count');
    cell.title = `${title}: ${value}`;
    cell.append(el('dt', 'tt-count-label', label), el('dd', 'tt-count-value', String(value)));
    row.appendChild(cell);
  }
  return row;
}

/**
 * @param {{ container: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           toast: ReturnType<typeof import('./toast.js').createToast> }} deps
 */
export function createTotalsPanel({ container, store, toast }) {
  const TIP = 'Totals of routes only. Quick measurements are not included. Added up from exact lengths, so it can differ by 0.01 m from adding the rounded figures.';
  container.title = TIP;
  const body = el('div', 'tt-body');
  const copy = el('button', 'btn btn-small rd-copy-all', 'Copy table');
  copy.type = 'button';
  copy.setAttribute('aria-label', 'Copy all routes on this page');
  copy.title = 'Copy all routes on this page as a table, with a total row';
  const foot = el('div', 'tt-foot');
  foot.append(el('span', 'tt-note', 'Routes only, not quick measures'), copy);
  container.append(body, foot);

  copy.addEventListener('click', () => {
    const page = store.activePage();
    if (!page?.routes.length) return;
    const count = page.routes.length;
    copyRows(routesTableRows(page), { toast, done: `Copied ${count === 1 ? '1 route' : `${count} routes`}.`, title: 'Copy all routes' });
  });

  function section(label, t, showNote) {
    const wrap = el('div', 'tt-section');
    const head = el('div', 'tt-head');
    const line = el('span', 'tt-line', totalLine(label, t));
    line.title = TIP;
    head.append(line);
    wrap.append(head, counts(t));
    const note = showNote && unscaledNote(t);
    if (note) wrap.appendChild(el('p', 'tt-warn', note));
    return wrap;
  }

  function render() {
    const page = store.activePage();
    const pageSum = page ? pageTotals(page) : { routes: 0, unscaledRoutes: 0 };
    const all = projectTotals(store.project);
    container.hidden = !all.routes;
    if (container.hidden) return;
    const sections = [];
    if (pageSum.routes) {
      const own = section('Total, this page', pageSum, true);
      own.dataset.scope = 'page';
      sections.push(own);
    }
    // The second line when it says something more: other pages or files have routes too (also on a page with none).
    if (all.routes > pageSum.routes) {
      // Its warning only when it is about routes the line above does not already name.
      const other = section('All open files', all, all.unscaledRoutes > pageSum.unscaledRoutes);
      other.dataset.scope = 'all';
      sections.push(other);
    }
    body.replaceChildren(...sections);
    copy.disabled = !pageSum.routes;
  }

  for (const event of ['page', 'active', 'documents']) store.on(event, render);
  render();
  return { render };
}

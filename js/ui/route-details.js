// The results block pinned under the side panel: the selected route's length in big type and its fittings (only the kinds
// it has), with Split and Merge, which start the tools of the same names on that route. The totals and Export are in the
// totals block under this one (ui/totals-panel.js).

import { routeResult } from '../core/results.js';
import { fittingParts } from '../core/route-text.js';
import { formatMetres, formatPaperMm } from '../core/format.js';
import { icon } from './icons.js';
import { ownScaleChip } from './route-scale.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * @param {{ container: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           ops: ReturnType<typeof import('./route-ops.js').createRouteOps>,
 *           breakdown: ReturnType<typeof import('./breakdown-dialog.js').createBreakdownDialog> }} deps
 */
export function createRouteDetails({ container, store, ops, breakdown }) {
  /** The route last selected on each page ("docId:pageIndex"), so its numbers stay on screen after a measurement. */
  const lastRoute = new Map();
  const pageKey = () => `${store.activeDocId}:${store.activePageIndex}`;
  const selectedRouteId = () => {
    const sel = store.selection;
    if (!sel || sel.type === 'measure') return null;
    return sel.type === 'route' ? sel.id : sel.routeId;
  };
  /** The route the block is about: the selected one, else the last one selected on this page if it still exists. */
  function shown(page) {
    const id = selectedRouteId();
    if (id) lastRoute.set(pageKey(), id);
    const route = page.routes.find((r) => r.id === (id ?? lastRoute.get(pageKey()))) ?? null;
    return { route, selected: !!id && !!route };
  }

  // The buttons are made once and stay in place, so a click that lands while the block is being redrawn (for example
  // right after a name field loses focus) is not lost. They read the current route when clicked.
  const content = el('div', 'rd-content');
  const split = el('button', 'btn btn-small rd-split', 'Split');
  split.type = 'button';
  split.title = 'Cut this route in two (X)';
  const merge = el('button', 'btn btn-small rd-merge', 'Merge\u2026');
  merge.type = 'button';
  merge.title = 'Join another route onto this one (J)';
  const actions = el('div', 'rd-actions');
  actions.append(split, merge);
  container.append(content, actions);

  split.addEventListener('click', () => ops.startSplit());
  merge.addEventListener('click', () => ops.startMerge());

  function render() {
    const page = store.activePage();
    container.hidden = !page || !page.routes.length;
    if (container.hidden) return;
    const { route, selected } = shown(page);
    content.replaceChildren(route ? block(page, route, selected) : el('p', 'rd-hint', 'Select a route to see its details.'));
    split.disabled = !selected;
    merge.disabled = !selected || page.routes.length < 2;
    merge.title = selected && page.routes.length < 2 ? 'There is no other route on this page to join it to.' : 'Join another route onto this one (J)';
  }

  function block(page, route, selected) {
    const r = routeResult(page, route);
    const s = r.summary;
    const wrap = el('div', 'rd');
    const head = el('div', 'rd-head');
    const swatch = el('span', 'rd-swatch');
    swatch.style.background = route.color;
    const name = el('span', 'rd-name', route.name);
    name.title = route.name;
    const chip = ownScaleChip(page, route);
    head.append(swatch, name, ...(chip ? [chip] : []));
    if (!selected) head.append(el('span', 'rd-meta', 'last selected'));
    const steps = el('button', 'rd-steps');
    steps.type = 'button';
    steps.title = `Breakdown of ${route.name}`;
    steps.setAttribute('aria-label', steps.title);
    steps.appendChild(icon('steps'));
    steps.addEventListener('click', () => breakdown.openRoute(store.activeDocId, store.activePageIndex, route.id, steps));
    head.appendChild(steps);
    wrap.appendChild(head);

    const total = el('div', 'rd-total');
    total.append(el('span', 'rd-big', r.scaled ? formatMetres(s.metres) : formatPaperMm(s.paperMm)));
    if (!r.scaled) total.append(el('span', 'rd-sub', 'on paper, no scale'));
    const parts = fittingParts(s);
    const fit = el('span', 'rd-fit');
    if (parts.length) {
      fit.title = '90° and 45° elbows, tees (straight) and tees (branch)';
      parts.forEach((text) => fit.appendChild(el('span', 'fit-chip', text)));
    } else fit.textContent = 'no fittings';
    total.append(fit);
    wrap.appendChild(total);
    return wrap;
  }

  for (const event of ['page', 'active', 'documents', 'selection']) store.on(event, render);
  render();
  return { render };
}

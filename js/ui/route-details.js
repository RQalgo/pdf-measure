// The results block pinned under the side panel: the selected route's length in big type, its fittings, the scale it
// uses and its number of straight runs, with a Copy button that puts the same numbers on the clipboard as tab-separated
// text for a spreadsheet. Split and Merge start the tools of the same names on the selected route. The page totals and "Copy all
// routes on this page" are in the totals block under this one (ui/totals-panel.js).

import { routeCopyRows, routeResult } from '../core/results.js';
import { formatMetres, formatPaperMm } from '../core/format.js';
import { scaleText } from '../core/scale-ops.js';
import { copyRows } from './copy.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * @param {{ container: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           ops: ReturnType<typeof import('./route-ops.js').createRouteOps> }} deps
 */
export function createRouteDetails({ container, store, toast, ops }) {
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
  const context = () => ({ fileName: store.activeDoc()?.name, pageNumber: store.activePageIndex + 1 });

  // The buttons are made once and stay in place, so a click that lands while the block is being redrawn (for example
  // right after a name field loses focus) is not lost. They read the current route when clicked.
  const content = el('div', 'rd-content');
  const copy = el('button', 'btn btn-primary rd-copy', 'Copy');
  copy.type = 'button';
  copy.title = 'Copy these numbers as text that pastes into Excel';
  const split = el('button', 'btn rd-split', 'Split');
  split.type = 'button';
  split.title = 'Cut this route in two (X)';
  const merge = el('button', 'btn rd-merge', 'Merge\u2026');
  merge.type = 'button';
  merge.title = 'Join another route onto this one (J)';
  const actions = el('div', 'rd-actions');
  actions.append(split, merge, copy);
  container.append(content, actions);

  copy.addEventListener('click', () => {
    const page = store.activePage();
    const route = page && shown(page).route;
    if (route) copyRows(routeCopyRows(page, route, context()), { toast, done: `Copied ${route.name}.`, title: `Copy ${route.name}` });
  });
  split.addEventListener('click', () => ops.startSplit());
  merge.addEventListener('click', () => ops.startMerge());

  function render() {
    const page = store.activePage();
    container.hidden = !page || !page.routes.length;
    if (container.hidden) return;
    const { route, selected } = shown(page);
    content.replaceChildren(route ? block(page, route, selected) : el('p', 'rd-hint', 'Select a route to see its length and fittings.'));
    copy.hidden = !route;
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
    head.append(swatch, el('span', 'rd-name', route.name));
    head.lastChild.title = route.name;
    if (!selected) head.append(el('span', 'rd-last', 'last selected'));
    const scaleWords = r.scale ? (r.scale.name === scaleText(r.scale.n) ? scaleText(r.scale.n) : `${scaleText(r.scale.n)} (${r.scale.name})`) : 'no scale set';
    const meta = el('span', 'rd-meta', `${r.runs} straight ${r.runs === 1 ? 'run' : 'runs'} \u00b7 ${scaleWords}`);
    meta.title = meta.textContent;
    head.appendChild(meta);
    wrap.appendChild(head);

    const total = el('div', 'rd-total');
    total.append(el('span', 'rd-big', r.scaled ? formatMetres(s.metres) : formatPaperMm(s.paperMm)));
    total.append(el('span', r.scaled ? 'rd-sub' : 'rd-sub rd-warn', r.scaled ? 'length' : 'on paper, no scale'));
    wrap.appendChild(total);

    const counts = el('dl', 'rd-counts');
    for (const [label, value] of [['90° elbows', s.count90], ['45° elbows', s.count45], ['Tees', s.tees], ['Valves', s.valves]]) {
      const cell = el('div', 'rd-count');
      cell.append(el('dd', 'rd-count-value', String(value)), el('dt', 'rd-count-label', label));
      counts.appendChild(cell);
    }
    wrap.appendChild(counts);

    return wrap;
  }

  for (const event of ['page', 'active', 'documents', 'selection']) store.on(event, render);
  render();
  return { render };
}

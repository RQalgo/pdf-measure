// The results block pinned under the side panel: the selected route's length in big type, its fittings, the scale it
// uses and its number of straight runs, with a Copy button that puts the same numbers on the clipboard as tab-separated
// text for a spreadsheet. "Copy all routes on this page" copies a table with one row per route.

import { routeCopyText, routeResult, routesTableText } from '../core/results.js';
import { formatMetres, formatPaperMm } from '../core/format.js';
import { scaleText } from '../core/scale-ops.js';
import { copyText } from './copy.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * @param {{ container: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           toast: ReturnType<typeof import('./toast.js').createToast> }} deps
 */
export function createRouteDetails({ container, store, toast }) {
  const selectedRoute = (page) => {
    const sel = store.selection;
    if (!sel || sel.type === 'measure') return null;
    return page.routes.find((r) => r.id === (sel.type === 'route' ? sel.id : sel.routeId)) ?? null;
  };

  const context = () => ({ fileName: store.activeDoc()?.name, pageNumber: store.activePageIndex + 1 });

  function render() {
    container.replaceChildren();
    const page = store.activePage();
    container.hidden = !page || !page.routes.length;
    if (container.hidden) return;
    const route = selectedRoute(page);
    if (route) container.appendChild(block(page, route));
    else container.appendChild(el('p', 'rd-hint', 'Select a route to see its length and fittings.'));
    const actions = el('div', 'rd-actions');
    if (route) {
      const copy = el('button', 'btn btn-primary rd-copy', 'Copy');
      copy.type = 'button';
      copy.title = 'Copy these numbers as text that pastes into Excel';
      copy.addEventListener('click', () => copyText(routeCopyText(page, route, context()), { toast, done: `Copied ${route.name}.`, title: `Copy ${route.name}` }));
      actions.appendChild(copy);
    }
    const all = el('button', 'btn rd-copy-all', 'Copy all routes on this page');
    all.type = 'button';
    all.title = 'Copy a table with one row per route';
    all.addEventListener('click', () => copyText(routesTableText(page), { toast, done: `Copied ${page.routes.length === 1 ? '1 route' : `${page.routes.length} routes`}.`, title: 'Copy all routes' }));
    actions.appendChild(all);
    container.appendChild(actions);
  }

  function block(page, route) {
    const r = routeResult(page, route);
    const s = r.summary;
    const wrap = el('div', 'rd');
    const head = el('div', 'rd-head');
    const swatch = el('span', 'rd-swatch');
    swatch.style.background = route.color;
    head.append(swatch, el('span', 'rd-name', route.name));
    head.lastChild.title = route.name;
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

    const meta = el('p', 'rd-meta');
    meta.append(
      `${r.runs} straight ${r.runs === 1 ? 'run' : 'runs'} · `,
      r.scale ? (r.scale.name === scaleText(r.scale.n) ? scaleText(r.scale.n) : `${scaleText(r.scale.n)} (${r.scale.name})`) : 'no scale set',
    );
    wrap.appendChild(meta);
    return wrap;
  }

  for (const event of ['page', 'active', 'documents', 'selection']) store.on(event, render);
  render();
  return { render };
}

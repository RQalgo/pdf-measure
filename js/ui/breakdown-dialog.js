// A read-only panel that writes a route out as its runs and fittings, in order ("6.00 m total = 3.00 m > 90° elbow right >
// ..."), and the same for every route of a page or of a file. It never changes the drawing, the selection or the history.
// It is a dialog that does not block the page: it is docked at the bottom left of the drawing, so the drawing stays in
// view and can be clicked, undone and edited. The numbers are recomputed from the store every time the data changes, so they
// are never stale. It closes when what it is about is gone (route deleted), when any file is opened or closed or another file
// is shown, and, for a page, when another page is shown. In a single-route view a step that is hovered or focused is marked
// on the drawing with an overlay layer of its own, and a click on it centres the view there (zoom is not changed).

import { breakdownLines, breakdownText, fileBreakdown, itemSpans, pageBreakdown, routeBreakdown, routeSlice, totalText } from '../core/breakdown.js';
import { fittingParts } from '../core/route-text.js';
import { scaleText } from '../core/scale-ops.js';
import { createRouteScale, routeScaleState } from './route-scale.js';
import { panelLine, quietNote } from '../core/totals-text.js';
import { svg } from '../view/overlay.js';

const LAYER = 'breakdown';
const MARK = '#0b62b5';
const RUN_WIDTH = 11;
const FITTING_RADIUS = 13;
const POINT_STEP = 0.01; // page points, to find the point at a distance along a route
const DOCK_GAP = 12; // px from the left and bottom edge of the drawing area
const DOCK_WIDTH = 420; // px at most, and at most DOCK_SHARE of the drawing area
const DOCK_SHARE = 0.45;
const DOCK_HEIGHT_SHARE = 0.55; // of the drawing area, at most
const TOAST_MIN_PX = 200; // narrowest the toasts may get beside the dialog before they go above it

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** The counts of a total as one quiet line, for example "2 × 90°  1 tee (straight)". */
function countsLine(t) {
  const parts = fittingParts(t);
  return el('p', 'bd-counts', parts.length ? parts.join('   ') : 'no fittings');
}

/** The point of the route `d` page points along it, and the length of the route. */
function pointAlong(pts, d) {
  const total = pts.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0);
  const from = Math.max(0, Math.min(d, total - POINT_STEP));
  return routeSlice(pts, from, from + POINT_STEP)[0] ?? null;
}

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           overlay: ReturnType<typeof import('../view/overlay.js').createOverlay>,
 *           viewport: ReturnType<typeof import('../view/viewport.js').createViewport>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           actions: ReturnType<typeof import('./scale-actions.js').createScaleActions> }} deps
 */
export function createBreakdownDialog({ store, overlay, viewport, toast, actions }) {
  const routeScale = createRouteScale();
  /**
   * The open dialog: what it is about, its nodes, the marked step, and the button that opened it (by its label too, because
   * the list can be redrawn while the dialog is open).
   * @type {{ target: object, dialog: HTMLDialogElement, body: HTMLElement, title: HTMLElement, opener: HTMLElement|null,
   *   openerLabel: string|null, mark: { route: object, span: object }|null, stopResize: () => void } | null}
   */
  let current = null;

  const pageOf = (target) => store.getDoc(target.docId)?.pages[target.pageIndex] ?? null;
  const onShow = () => !!current && store.activeDocId === current.target.docId && store.activePageIndex === current.target.pageIndex;

  // ---------------------------------------------------------------- the mark on the drawing

  function drawMark(g) {
    const m = current?.mark;
    if (!m || !onShow()) return;
    const pts = m.route.points;
    if (m.span.to > m.span.from) {
      const line = routeSlice(pts, m.span.from, m.span.to).map((p) => viewport.toScreen(p));
      if (line.length < 2) return;
      svg('polyline', {
        class: 'bd-mark', points: line.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '), fill: 'none', stroke: MARK,
        'stroke-opacity': 0.55, 'stroke-width': RUN_WIDTH, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      }, g);
      return;
    }
    const at = pointAlong(pts, m.span.from);
    if (!at) return;
    const s = viewport.toScreen(at);
    svg('circle', { class: 'bd-mark', cx: s.x.toFixed(1), cy: s.y.toFixed(1), r: FITTING_RADIUS, fill: MARK, 'fill-opacity': 0.2, stroke: MARK, 'stroke-width': 2.5 }, g);
  }

  function setMark(route, span) {
    if (!current) return;
    current.mark = span ? { route, span } : null;
    overlay.invalidate(LAYER);
  }

  /** Centres the view on a step without changing the zoom. A view change only: no selection, no undo step. */
  function centreOn(route, span) {
    if (!onShow()) return;
    const mid = span.to > span.from ? routeSlice(route.points, span.from, span.to) : [pointAlong(route.points, span.from)];
    const pts = mid.filter(Boolean);
    if (!pts.length) return;
    const at = viewport.toScreen({ x: (Math.min(...pts.map((p) => p.x)) + Math.max(...pts.map((p) => p.x))) / 2, y: (Math.min(...pts.map((p) => p.y)) + Math.max(...pts.map((p) => p.y))) / 2 });
    // The middle of the part of the drawing area that the dialog leaves free, to its right.
    const stage = document.getElementById('stage').getBoundingClientRect();
    const freeLeft = Math.max(0, current.dialog.getBoundingClientRect().right - stage.left);
    viewport.panBy((freeLeft + viewport.stageWidth) / 2 - at.x, viewport.stageHeight / 2 - at.y);
  }

  // ---------------------------------------------------------------- content

  /** The scale actions for the page of the route in the open dialog: it may not be the page on show, and measuring goes there first. */
  function scaleActionsFor({ docId, pageIndex }) {
    return {
      setRouteRatio: (id, n) => actions.setRouteRatio(id, n, pageIndex, docId),
      useRoutePageScale: (id) => actions.useRoutePageScale(id, pageIndex, docId),
      startPick: (purpose, id) => {
        if (!store.getDoc(docId)) {
          toast.error('That file was closed, so nothing was changed.');
          return;
        }
        closeNow();
        if (docId !== store.activeDocId || pageIndex !== store.activePageIndex) store.setActive(docId, pageIndex);
        actions.startPick(purpose, id);
      },
    };
  }

  /** What scale the route uses, and the button that opens the popover to change it. */
  function scaleRow(page, route) {
    const row = el('div', 'bd-scale');
    const button = el('button', 'btn btn-small', 'Scale for this route');
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', () => routeScale.open(button, page, route, scaleActionsFor(current.target)));
    row.append(el('span', 'bd-scale-state', routeScaleState(page, route)), button);
    return row;
  }

  function routeContent(page, route) {
    const b = routeBreakdown(page, route);
    const heading = `${b.name} \u2014 ${totalText(b)}${b.ownScaleN != null ? `, own scale ${scaleText(b.ownScaleN)}` : ''}`;
    const body = el('div', 'bd-body');
    body.append(scaleRow(page, route), el('p', 'bd-line', breakdownText(b)), countsLine(b.counts));
    const list = el('ol', 'bd-list');
    list.setAttribute('aria-label', `Steps of ${b.name}`);
    const spans = itemSpans(b);
    breakdownLines(b).split('\n').slice(1).forEach((text, i) => {
      const li = el('li', 'bd-item', text);
      li.dataset.kind = b.items[i].type;
      if (spans[i]) {
        li.tabIndex = 0;
        li.title = 'Click to centre the drawing here';
        li.addEventListener('mouseenter', () => setMark(route, spans[i]));
        li.addEventListener('focus', () => setMark(route, spans[i]));
        li.addEventListener('mouseleave', () => setMark(route, null));
        li.addEventListener('blur', () => setMark(route, null));
        li.addEventListener('click', () => centreOn(route, spans[i]));
        li.addEventListener('keydown', (ev) => {
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          ev.preventDefault();
          centreOn(route, spans[i]);
        });
      }
      list.appendChild(li);
    });
    body.appendChild(list);
    if (b.scaleN == null) body.appendChild(el('p', 'bd-note', 'This route has no scale yet, so its lengths are millimetres on paper.'));
    return { heading, body };
  }

  function summary(label, totals) {
    const wrap = el('div', 'bd-summary');
    wrap.append(el('p', 'bd-total', panelLine(label, totals)), countsLine(totals));
    const note = quietNote(totals);
    if (note) wrap.appendChild(el('p', 'bd-note', note));
    return wrap;
  }

  function routeLines(routes) {
    const list = el('ul', 'bd-routes');
    for (const b of routes) list.appendChild(el('li', 'bd-route', breakdownText(b, { withName: true })));
    return list;
  }

  function pageContent(page, target) {
    const pb = pageBreakdown(page);
    const body = el('div', 'bd-body');
    body.append(routeLines(pb.routes), summary('This page', pb.totals));
    return { heading: `Page ${target.pageIndex + 1} \u2014 all routes`, body, empty: !pb.routes.length };
  }

  function fileContent(doc) {
    const fb = fileBreakdown(doc);
    const body = el('div', 'bd-body');
    for (const p of fb.pages) {
      const section = el('section', 'bd-page');
      section.append(el('h3', '', `Page ${p.number}`), routeLines(p.routes));
      body.appendChild(section);
    }
    body.appendChild(summary('This file', fb.totals));
    return { heading: 'This file \u2014 all routes', body, empty: !fb.pages.length };
  }

  /** What the dialog shows now, or null when what it is about no longer exists. */
  function build() {
    const { target } = current;
    const doc = store.getDoc(target.docId);
    if (!doc) return null;
    if (target.kind === 'file') {
      const content = fileContent(doc);
      return content.empty ? null : content;
    }
    const page = pageOf(target);
    if (!page) return null;
    if (target.kind === 'page') {
      const content = pageContent(page, target);
      return content.empty ? null : content;
    }
    const route = page.routes.find((r) => r.id === target.routeId);
    return route ? routeContent(page, route) : null;
  }

  function refresh() {
    if (!current) return;
    const content = build();
    if (!content) {
      closeNow();
      return;
    }
    routeScale.close();
    const was = document.activeElement;
    const index = was?.classList?.contains('bd-item') ? [...current.body.querySelectorAll('.bd-item')].indexOf(was) : -1;
    const scroll = current.body.scrollTop;
    current.title.textContent = content.heading;
    current.body.replaceWith(content.body);
    current.body = content.body;
    current.body.scrollTop = scroll;
    if (index >= 0) current.body.querySelectorAll('.bd-item')[index]?.focus();
    else if (current.mark) setMark(null, null);
  }

  /** Closes the dialog when the file or page it is about is no longer the one on show, and redraws it otherwise. */
  function followStore(event) {
    if (!current) return;
    const { target } = current;
    const away = event.type === 'documents' ? event.payload?.type !== 'data' && event.payload?.type !== 'move'
      : event.type === 'active' && (event.payload.docId !== target.docId || (target.kind === 'page' && event.payload.pageIndex !== target.pageIndex));
    if (away) closeNow();
    else refresh();
  }

  // ---------------------------------------------------------------- opening

  /**
   * Docks the dialog at the bottom left of the drawing area. Its size is fixed when it is placed (at most 45% of the width and
   * 55% of the height of the drawing area) and the body scrolls, so it never grows or shrinks under the pointer.
   */
  function dock(dialog) {
    const stage = document.getElementById('stage')?.getBoundingClientRect();
    if (!stage) return;
    const width = Math.min(DOCK_WIDTH, stage.width * DOCK_SHARE);
    Object.assign(dialog.style, {
      left: `${stage.left + DOCK_GAP}px`, bottom: `${window.innerHeight - stage.bottom + DOCK_GAP}px`, width: `${width}px`,
      height: '', maxHeight: `${stage.height * DOCK_HEIGHT_SHARE}px`,
    });
    dialog.style.height = `${dialog.offsetHeight}px`;
    keepToastsClear(dialog.getBoundingClientRect());
  }

  /** The toasts go to the right of the dialog (narrower if need be), or above it when there is no room there. */
  function keepToastsClear(box) {
    const toasts = document.getElementById('toasts');
    if (!toasts) return;
    toasts.style.removeProperty('width');
    toasts.style.removeProperty('bottom');
    const right = toasts.getBoundingClientRect().right;
    const room = right - (box.right + DOCK_GAP);
    if (room >= TOAST_MIN_PX) {
      if (room < toasts.getBoundingClientRect().width) toasts.style.width = `${room}px`;
    } else {
      toasts.style.bottom = `${window.innerHeight - box.top + 8}px`;
    }
  }

  const freeToasts = () => {
    const toasts = document.getElementById('toasts');
    toasts?.style.removeProperty('width');
    toasts?.style.removeProperty('bottom');
  };

  /** Puts the focus back on the button that opened the dialog, or on its twin if the list was redrawn meanwhile. */
  function restoreFocus({ opener, openerLabel }) {
    const target = opener?.isConnected ? opener
      : [...document.querySelectorAll('button[aria-label]')].find((b) => b.getAttribute('aria-label') === openerLabel);
    target?.focus();
  }

  /** Closes at once and cleans up (and, when the person closed it, gives the focus back), so nothing that happens next finds a dialog that is closing. */
  function closeNow(giveFocusBack = false) {
    const mine = current;
    if (!mine) return;
    current = null;
    routeScale.close();
    mine.stopResize();
    overlay.removeLayer(LAYER);
    freeToasts();
    mine.dialog.close();
    mine.dialog.remove();
    if (giveFocusBack) restoreFocus(mine);
  }

  function open(target, opener) {
    closeNow();
    const dialog = el('dialog', 'dialog breakdown-dialog');
    const title = el('h2');
    title.id = 'breakdown-title';
    dialog.setAttribute('aria-labelledby', title.id);
    current = { target, dialog, body: null, title, opener: opener ?? null, openerLabel: opener?.getAttribute('aria-label') ?? null, mark: null, stopResize: () => {} };
    const content = build();
    if (!content) {
      current = null;
      return;
    }
    title.textContent = content.heading;
    current.body = content.body;
    const close = el('button', 'btn btn-primary', 'Close');
    close.type = 'button';
    const actions = el('div', 'dialog-actions');
    actions.appendChild(close);
    dialog.append(title, content.body, actions);
    close.addEventListener('click', () => closeNow(true));
    // A dialog that does not block the page gets no Esc of its own from the browser.
    dialog.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      closeNow(true);
    });
    const redock = () => dock(dialog);
    window.addEventListener('resize', redock);
    current.stopResize = () => window.removeEventListener('resize', redock);
    overlay.addLayer(LAYER, drawMark, { z: 24 });
    document.body.appendChild(dialog);
    dialog.show();
    dock(dialog);
    close.focus();
  }

  for (const event of ['page', 'active', 'documents']) store.on(event, (payload) => followStore({ type: event, payload }));

  return {
    /** The breakdown of one route of a file and page. `opener` is the button that was pressed, to give the focus back to. */
    openRoute: (docId, pageIndex, routeId, opener) => open({ kind: 'route', docId, pageIndex, routeId }, opener),
    /** Every route of a page. */
    openPage: (docId, pageIndex, opener) => open({ kind: 'page', docId, pageIndex }, opener),
    /** Every route of a file, by page. */
    openFile: (docId, opener) => open({ kind: 'file', docId }, opener),
    close: () => closeNow(true),
    get isOpen() { return !!current; },
  };
}

// A read-only panel that shows a route as its total, a to-scale strip and a table of its runs and the fitting at the end of
// each, and, for a page or a file, one line per route that opens its table. It never changes the drawing, the selection or the history.
// It is a dialog that does not block the page: it is docked at the bottom left of the drawing, so the drawing stays in
// view and can be clicked, undone and edited. The numbers are recomputed from the store every time the data changes, so they
// are never stale. It closes when what it is about is gone (route deleted), when any file is opened or closed or another file
// is shown, and, for a page, when another page is shown. In a single-route view a row that is hovered or focused is marked
// on the drawing with an overlay layer of its own, and a click on it centres the view there (zoom is not changed).
// The DN column holds the pipe size of each run (core/size-rows.js); a click on a cell sets it. It shows "…" until the page
// has been read (sizes/index.js).

import { fileBreakdown, itemSpans, itemText, pageBreakdown, routeBreakdown, routeSlice, runRows } from '../core/breakdown.js';
import { formatMetres, formatPaperMm } from '../core/format.js';
import { metres, ptToMm } from '../core/scale.js';
import { fittingParts, shortFittingParts } from '../core/route-text.js';
import { fittingIcon, icon } from './icons.js';
import { routeStrip } from './route-strip.js';
import { ownScaleOf, scaleText } from '../core/scale-ops.js';
import { setSize, sizedBreakdown } from '../core/size-rows.js';
import { createSizePopover } from './size-pop.js';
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
const DOCK_PADDING = 30; // px of the dialog's width that is border and padding
const LIST_HEIGHT = 500; // px of the page and file views, so that opening a route does not resize them
const TOAST_MIN_PX = 200; // narrowest the toasts may get beside the dialog before they go above it

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** "19.64 m total", or "120.0 mm on paper" for a route without a scale. */
const lengthWords = (b) => (b.scaleN == null ? `${formatPaperMm(b.paperMm)} on paper` : `${formatMetres(b.total)} total`);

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
 *           actions: ReturnType<typeof import('./scale-actions.js').createScaleActions>,
 *           sizes: ReturnType<typeof import('../sizes/index.js').createSizes> }} deps
 */
export function createBreakdownDialog({ store, overlay, viewport, toast, actions, sizes }) {
  // Sizes that arrive while a popover is open are drawn when it closes: a redraw would take it away.
  const onClose = () => {
    if (!current?.stale) return;
    current.stale = false;
    setTimeout(refresh);
  };
  const routeScale = createRouteScale({ onClose });
  const sizePopover = createSizePopover({
    onClose: () => {
      setMark(null, null); // the part that was marked
      onClose();
    },
  });
  /**
   * The open dialog: what it is about, its nodes, the routes opened in a list, the marked row, and the button that opened it (by its label too, because
   * the list can be redrawn while the dialog is open), and the pages whose sizes it still waits for.
   * @type {{ target: object, dialog: HTMLDialogElement, content: HTMLElement, openRoutes: Set<string>, opener: HTMLElement|null,
   *   openerLabel: string|null, mark: { route: object, spans: object[] }|null, waiting: Set<number>, stale: boolean, stopResize: () => void } | null}
   */
  let current = null;

  const pageOf = (target) => store.getDoc(target.docId)?.pages[target.pageIndex] ?? null;
  const onShow = () => !!current && store.activeDocId === current.target.docId && store.activePageIndex === current.target.pageIndex;

  // ---------------------------------------------------------------- the mark on the drawing

  function drawMark(g) {
    const m = current?.mark;
    if (!m || !onShow()) return;
    for (const span of m.spans) drawSpan(g, m.route.points, span);
  }

  function drawSpan(g, pts, span) {
    if (span.to > span.from) {
      const line = routeSlice(pts, span.from, span.to).map((p) => viewport.toScreen(p));
      if (line.length < 2) return;
      svg('polyline', {
        class: 'bd-mark', points: line.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '), fill: 'none', stroke: MARK,
        'stroke-opacity': 0.55, 'stroke-width': RUN_WIDTH, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      }, g);
      return;
    }
    const at = pointAlong(pts, span.from);
    if (!at) return;
    const s = viewport.toScreen(at);
    svg('circle', { class: 'bd-mark', cx: s.x.toFixed(1), cy: s.y.toFixed(1), r: FITTING_RADIUS, fill: MARK, 'fill-opacity': 0.2, stroke: MARK, 'stroke-width': 2.5 }, g);
  }

  function setMark(route, spans) {
    if (!current) return;
    current.mark = spans ? { route, spans } : null;
    overlay.invalidate(LAYER);
  }

  /** Centres the view on a row without changing the zoom. A view change only: no selection, no undo step. */
  function centreOn(route, spans) {
    if (!onShow()) return;
    const pts = spans.flatMap((span) => (span.to > span.from ? routeSlice(route.points, span.from, span.to) : [pointAlong(route.points, span.from)])).filter(Boolean);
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

  /** The ruler button that opens the scale popover. It is in the accent colour when the route does not use the page scale. */
  function scaleButton(page, route) {
    const button = el('button', 'bd-scale-btn');
    button.type = 'button';
    button.classList.toggle('is-own', !!ownScaleOf(page, route) || route.scaleId == null);
    button.setAttribute('aria-label', 'Scale for this route');
    button.setAttribute('aria-haspopup', 'dialog');
    button.title = `Scale for this route. ${routeScaleState(page, route)}`;
    button.appendChild(icon('scale'));
    button.addEventListener('click', () => routeScale.open(button, page, route, scaleActionsFor(current.target)));
    return button;
  }

  /** Marks, and centres on a click, the run and fitting of a row. */
  function follow(tr, route, spans) {
    tr.tabIndex = 0;
    tr.title = 'Click to centre the drawing here';
    tr.addEventListener('mouseenter', () => setMark(route, spans));
    tr.addEventListener('focus', () => setMark(route, spans));
    tr.addEventListener('mouseleave', () => setMark(route, null));
    tr.addEventListener('blur', () => setMark(route, null));
    tr.addEventListener('click', () => centreOn(route, spans));
    tr.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      centreOn(route, spans);
    });
  }

  /** The sizes of the routes of a page, or null while it is being read: the dialog is redrawn when it has been. */
  function pageSizesOf(pageIndex, page) {
    const { docId } = current.target;
    const found = sizes.sizesFor(docId, pageIndex, page);
    if (!found && !current.waiting.has(pageIndex)) {
      current.waiting.add(pageIndex);
      sizes.ensure(docId, [pageIndex], store.getDoc(docId).pages);
    }
    return found;
  }

  function setRowSize(pageIndex, routeId, parts, dn) {
    const { docId } = current.target;
    store.commit(docId, dn == null ? 'Use the guessed pipe size' : 'Set pipe size', (draft) => {
      const { routes } = draft.pages[pageIndex];
      const i = routes.findIndex((r) => r.id === routeId);
      if (i >= 0) routes[i] = setSize(routes[i], parts, dn);
    });
  }

  /** The length of a piece of a route (page points) as the table writes it. */
  const spanWords = (pt, n) => (n == null ? formatPaperMm(ptToMm(pt)) : formatMetres(metres(pt, n)));

  /** The DN cell of a row with a run. `ref` says whose route it is; `ref.read` is false while the page is being read. */
  function sizeCell(row, ref) {
    if (!ref.read) return el('span', 'bd-dn-wait', '\u2026');
    const { size = null, parts = [] } = row.run;
    const guess = size?.how === 'guess';
    const button = el('button', 'bd-dn', size ? `${guess ? '~' : ''}${size.dn}` : '\u2013');
    button.type = 'button';
    button.classList.toggle('is-guess', guess);
    button.classList.toggle('is-user', size?.how === 'user');
    button.title = size ? size.why : 'Nothing to go by. Click to set the size';
    button.setAttribute('aria-label', `Pipe size of run ${row.number}: ${size ? `${guess ? 'about ' : ''}DN ${size.dn}` : 'not known'}. Change`);
    button.setAttribute('aria-haspopup', 'dialog');
    // The cell is not part of the row's own click and keys, which centre the drawing.
    button.addEventListener('click', (ev) => {
      ev.stopPropagation();
      sizePopover.open(button, {
        title: `${ref.name}, run ${row.number}`,
        size,
        parts: parts.map((p) => ({ length: spanWords(p.to - p.from, ref.scaleN), size: p.size })),
        onPoint: (index) => setMark(ref.route, index === null ? [row.runSpan] : [parts[index]]),
        onSet: (dn, index) => setRowSize(ref.pageIndex, ref.routeId, index === null ? parts : [parts[index]], dn),
      });
    });
    button.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') ev.stopPropagation();
    });
    return button;
  }

  /**
   * The runs of one route, with their sizes. With `route`, its rows are marked on the drawing.
   * @param {{ pageIndex: number, route: object, sizes: Map<string, object>|null }} of the page's route that `plain` is the breakdown of
   */
  function runTable(plain, of, route = null) {
    const b = sizedBreakdown(plain, of.sizes?.get(of.route.id));
    const ref = { pageIndex: of.pageIndex, routeId: of.route.id, route: of.route, name: b.name, scaleN: b.scaleN, read: !!of.sizes };
    const table = el('table', 'bd-table');
    table.setAttribute('aria-label', `Runs of ${b.name}`);
    const head = table.createTHead().insertRow();
    for (const text of ['Run', b.scaleN == null ? 'Length (mm)' : 'Length (m)', 'DN', 'Fitting at its end']) {
      const th = el('th', '', text);
      th.scope = 'col';
      head.appendChild(th);
    }
    const body = table.createTBody();
    const addRow = (kind, cells) => {
      const tr = body.insertRow();
      tr.className = 'bd-item';
      tr.dataset.kind = kind;
      for (const cell of cells) tr.insertCell().append(cell);
      return tr;
    };
    const { start, rows } = runRows(b);
    if (start) addRow('note', ['', '', '', capital(start)]);
    for (const row of rows) {
      const length = !row.run ? '\u2013' : b.scaleN == null ? row.run.mm.toFixed(1) : row.run.m.toFixed(2);
      const words = el('div', 'bd-fit');
      if (row.fitting?.kind === 'size-change') words.append(el('span', 'bd-end', capital(itemText(row.fitting)))); // not a fitting, so no icon
      else if (row.fitting) words.append(fittingIcon(row.fitting), el('span', '', capital(itemText(row.fitting))));
      else if (row.end) words.append(el('span', 'bd-end', capital(row.end)));
      const tr = addRow(row.run ? 'run' : row.fitting ? 'fitting' : 'note', [String(row.number ?? '\u2013'), length, row.run ? sizeCell(row, ref) : '', words]);
      const spans = [row.runSpan, row.fittingSpan].filter(Boolean);
      if (route && spans.length) follow(tr, route, spans);
    }
    if (table.querySelector('.bd-dn.is-guess')) table.createCaption().textContent = '~ is a best guess.';
    return table;
  }

  function routeContent(page, route) {
    const b = routeBreakdown(page, route);
    const line = el('p', 'bd-headline');
    const parts = [lengthWords(b), ...shortFittingParts(b.counts)];
    parts.forEach((text, i) => line.append(i ? ' ' : '', el('span', '', i < parts.length - 1 ? `${text} /` : text)));
    const scroll = el('div', 'bd-scroll');
    const { pageIndex } = current.target;
    scroll.appendChild(runTable(b, { pageIndex, route, sizes: pageSizesOf(pageIndex, page) }, route));
    const width = Math.min(DOCK_WIDTH, (document.getElementById('stage')?.clientWidth ?? 0) * DOCK_SHARE) - DOCK_PADDING;
    return { heading: b.name, tool: scaleButton(page, route), parts: [line, routeStrip(b, width), scroll] };
  }

  function summary(label, totals) {
    const wrap = el('div', 'bd-summary');
    wrap.append(el('p', 'bd-total', panelLine(label, totals)), countsLine(totals));
    const note = quietNote(totals);
    if (note) wrap.appendChild(el('p', 'bd-note', note));
    return wrap;
  }

  /** One line per route with its counts under it; the name opens the table of its runs. */
  function routeList(page, routes, pageIndex) {
    const found = pageSizesOf(pageIndex, page);
    const list = el('ul', 'bd-routes');
    routes.forEach((b, i) => {
      const id = page.routes[i].id;
      const li = el('li', 'bd-route');
      const button = el('button', 'bd-toggle');
      button.type = 'button';
      button.dataset.routeId = id;
      const open = current.openRoutes.has(id);
      button.setAttribute('aria-expanded', String(open));
      button.append(el('span', 'bd-toggle-name', b.name), el('span', 'bd-toggle-length', b.scaleN == null ? `${formatPaperMm(b.paperMm)} on paper` : formatMetres(b.total)));
      const own = b.ownScaleN != null ? [`own scale ${scaleText(b.ownScaleN)}`] : [];
      const counts = el('p', 'bd-route-counts', [...shortFittingParts(b.counts), ...own].join('   ') || 'no fittings');
      const table = runTable(b, { pageIndex, route: page.routes[i], sizes: found });
      table.hidden = !open;
      button.addEventListener('click', () => {
        table.hidden = !table.hidden;
        button.setAttribute('aria-expanded', String(!table.hidden));
        if (table.hidden) current.openRoutes.delete(id);
        else current.openRoutes.add(id);
      });
      li.append(button, counts, table);
      list.appendChild(li);
    });
    return list;
  }

  function pageContent(page, target) {
    const pb = pageBreakdown(page);
    const scroll = el('div', 'bd-scroll');
    scroll.appendChild(routeList(page, pb.routes, target.pageIndex));
    return { heading: `Page ${target.pageIndex + 1} \u2014 all routes`, parts: [scroll, summary('This page', pb.totals)], empty: !pb.routes.length };
  }

  function fileContent(doc) {
    const fb = fileBreakdown(doc);
    const scroll = el('div', 'bd-scroll');
    for (const p of fb.pages) {
      const section = el('section', 'bd-page');
      section.append(el('h3', '', `Page ${p.number}`), routeList(doc.pages[p.number - 1], p.routes, p.number - 1));
      scroll.appendChild(section);
    }
    return { heading: 'This file \u2014 all routes', parts: [scroll, summary('This file', fb.totals)], empty: !fb.pages.length };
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

  /** The title line and everything under it, above the Close button. */
  function assemble({ heading, tool, parts }) {
    const content = el('div', 'bd-content');
    const head = el('div', 'bd-head');
    const title = el('h2', '', heading);
    title.id = 'breakdown-title';
    head.appendChild(title);
    if (tool) head.appendChild(tool);
    content.append(head, ...parts);
    return content;
  }

  /** What can hold the focus inside the dialog and is found again after a redraw. */
  const FOCUSABLE = '.bd-item[tabindex], .bd-toggle, .bd-scale-btn, .bd-dn';

  function refresh() {
    if (!current) return;
    const built = build();
    if (!built) {
      closeNow();
      return;
    }
    routeScale.close();
    sizePopover.close();
    const index = [...current.content.querySelectorAll(FOCUSABLE)].indexOf(document.activeElement);
    const scroll = current.content.querySelector('.bd-scroll').scrollTop;
    const content = assemble(built);
    current.content.replaceWith(content);
    current.content = content;
    content.querySelector('.bd-scroll').scrollTop = scroll;
    if (index >= 0) content.querySelectorAll(FOCUSABLE)[index]?.focus();
    else if (current.mark) setMark(null, null);
    keepToastsClear(current.dialog.getBoundingClientRect());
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
   * Docks the dialog at the bottom left of the drawing area, at most 45% of its width. A single route's dialog is as tall as its
   * table needs (up to 15 runs); the page and file views have one height. Neither is taller than the drawing area: the middle part scrolls.
   */
  function dock(dialog) {
    const stage = document.getElementById('stage')?.getBoundingClientRect();
    if (!stage) return;
    const width = Math.min(DOCK_WIDTH, stage.width * DOCK_SHARE);
    Object.assign(dialog.style, {
      left: `${stage.left + DOCK_GAP}px`, bottom: `${window.innerHeight - stage.bottom + DOCK_GAP}px`, width: `${width}px`,
      height: current.target.kind === 'route' ? '' : `${LIST_HEIGHT}px`, maxHeight: `${stage.height - 2 * DOCK_GAP}px`,
    });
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
    sizePopover.close();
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
    dialog.setAttribute('aria-labelledby', 'breakdown-title');
    current = { target, dialog, content: null, openRoutes: new Set(), opener: opener ?? null, openerLabel: opener?.getAttribute('aria-label') ?? null, mark: null, waiting: new Set(), stale: false, stopResize: () => {} };
    const built = build();
    if (!built) {
      current = null;
      return;
    }
    current.content = assemble(built);
    const close = el('button', 'btn btn-primary', 'Close');
    close.type = 'button';
    const actions = el('div', 'dialog-actions');
    actions.appendChild(close);
    dialog.append(current.content, actions);
    close.addEventListener('click', () => closeNow(true));
    // A dialog that does not block the page gets no Esc of its own from the browser.
    dialog.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      closeNow(true);
    });
    const redock = () => {
      dock(dialog);
      refresh(); // the strip's labels are chosen for its width
    };
    window.addEventListener('resize', redock);
    current.stopResize = () => window.removeEventListener('resize', redock);
    overlay.addLayer(LAYER, drawMark, { z: 24 });
    document.body.appendChild(dialog);
    dialog.show();
    dock(dialog);
    close.focus();
  }

  for (const event of ['page', 'active', 'documents']) store.on(event, (payload) => followStore({ type: event, payload }));
  sizes.on('ready', ({ docId, pageIndex }) => {
    if (current?.target.docId !== docId || !current.waiting.delete(pageIndex)) return;
    if (routeScale.isOpen || sizePopover.isOpen) current.stale = true;
    else refresh();
  });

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

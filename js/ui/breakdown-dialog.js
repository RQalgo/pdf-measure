// A read-only dialog that writes a route out as its runs and fittings, in order ("6.00 m total = 3.00 m > 90° elbow right >
// ..."), and the same for every route of a page or of a file. It never changes the drawing, the selection or the history.
// The numbers are recomputed from the store every time the data changes, so they are never stale; if what the dialog is about
// is gone (route deleted, file closed) it closes. In a single-route dialog, a line that is hovered or focused is marked on
// the drawing with an overlay layer of its own.

import { breakdownLines, breakdownText, itemSpans, pageBreakdown, fileBreakdown, routeBreakdown, routeSlice, totalText } from '../core/breakdown.js';
import { fittingParts } from '../core/route-text.js';
import { ownScaleOf, scaleText } from '../core/scale-ops.js';
import { panelLine, quietNote } from '../core/totals-text.js';
import { svg } from '../view/overlay.js';
import { afterRelease, guardOpeningClick } from './press.js';

const LAYER = 'breakdown';
const MARK = '#0b62b5';
const RUN_WIDTH = 11;
const FITTING_RADIUS = 13;
const POINT_STEP = 0.01; // page points, to find the point at a distance along a route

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

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           overlay: ReturnType<typeof import('../view/overlay.js').createOverlay>,
 *           viewport: ReturnType<typeof import('../view/viewport.js').createViewport> }} deps
 */
export function createBreakdownDialog({ store, overlay, viewport }) {
  /** The open dialog: what it is about, its node, and the marked line. @type {{ target: object, dialog: HTMLDialogElement, body: HTMLElement, title: HTMLElement, mark: { route: object, span: object|null }|null } | null} */
  let current = null;
  let result = Promise.resolve();

  const pageOf = (target) => store.getDoc(target.docId)?.pages[target.pageIndex] ?? null;

  // ---------------------------------------------------------------- the mark on the drawing

  function drawMark(g) {
    const m = current?.mark;
    if (!m || !m.span || store.activeDocId !== current.target.docId || store.activePageIndex !== current.target.pageIndex) return;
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
    const total = m.route.points.reduce((sum, p, i, all) => sum + (i ? Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y) : 0), 0);
    const from = Math.max(0, Math.min(m.span.from, total - POINT_STEP));
    const at = routeSlice(pts, from, from + POINT_STEP)[0];
    if (!at) return;
    const s = viewport.toScreen(at);
    svg('circle', { class: 'bd-mark', cx: s.x.toFixed(1), cy: s.y.toFixed(1), r: FITTING_RADIUS, fill: MARK, 'fill-opacity': 0.2, stroke: MARK, 'stroke-width': 2.5 }, g);
  }

  function setMark(route, span) {
    if (!current) return;
    current.mark = span ? { route, span } : null;
    overlay.invalidate(LAYER);
  }

  // ---------------------------------------------------------------- content

  function routeContent(page, route) {
    const b = routeBreakdown(page, route);
    const own = ownScaleOf(page, route);
    const heading = `${b.name} \u2014 ${totalText(b)}${own ? `, own scale ${scaleText(own.n)}` : ''}`;
    const body = el('div', 'bd-body');
    body.append(el('p', 'bd-line', breakdownText(b)), countsLine(b.counts));
    const list = el('ol', 'bd-list');
    list.setAttribute('aria-label', `Steps of ${b.name}`);
    const spans = itemSpans(b);
    breakdownLines(b).split('\n').slice(1).forEach((text, i) => {
      const li = el('li', 'bd-item', text);
      li.dataset.kind = b.items[i].type;
      if (spans[i]) {
        li.tabIndex = 0;
        li.addEventListener('mouseenter', () => setMark(route, spans[i]));
        li.addEventListener('focus', () => setMark(route, spans[i]));
        li.addEventListener('mouseleave', () => setMark(route, null));
        li.addEventListener('blur', () => setMark(route, null));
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
    const label = target.pageIndex === store.activePageIndex && target.docId === store.activeDocId ? 'This page' : `Page ${target.pageIndex + 1}`;
    const body = el('div', 'bd-body');
    body.append(routeLines(pb.routes), summary(label, pb.totals));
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
      current.dialog.close();
      return;
    }
    const was = document.activeElement;
    const index = was?.classList?.contains('bd-item') ? [...current.body.querySelectorAll('.bd-item')].indexOf(was) : -1;
    current.title.textContent = content.heading;
    current.body.replaceWith(content.body);
    current.body = content.body;
    if (index >= 0) current.body.querySelectorAll('.bd-item')[index]?.focus();
    else if (current.mark) setMark(null, null);
  }

  // ---------------------------------------------------------------- opening

  function open(target) {
    if (current) return result;
    const run = async () => {
      await afterRelease();
      return new Promise((resolve) => {
        const dialog = el('dialog', 'dialog dialog-wide breakdown-dialog');
        const title = el('h2');
        title.id = 'breakdown-title';
        dialog.setAttribute('aria-labelledby', title.id);
        const form = el('form');
        form.setAttribute('method', 'dialog');
        const close = el('button', 'btn btn-primary', 'Close');
        close.type = 'submit';
        const actions = el('div', 'dialog-actions');
        actions.appendChild(close);
        current = { target, dialog, body: null, title, mark: null };
        const content = build();
        if (!content) {
          current = null;
          resolve();
          return;
        }
        title.textContent = content.heading;
        current.body = content.body;
        form.append(title, content.body, actions);
        dialog.appendChild(form);
        overlay.addLayer(LAYER, drawMark, { z: 24 });
        dialog.addEventListener('close', () => {
          overlay.removeLayer(LAYER);
          dialog.remove();
          current = null;
          resolve();
        });
        document.body.appendChild(dialog);
        dialog.showModal();
        const stopGuard = guardOpeningClick();
        dialog.addEventListener('close', stopGuard);
        close.focus();
      });
    };
    result = run();
    return result;
  }

  for (const event of ['page', 'active', 'documents']) store.on(event, refresh);

  return {
    /** The breakdown of one route of a file and page. */
    openRoute: (docId, pageIndex, routeId) => open({ kind: 'route', docId, pageIndex, routeId }),
    /** Every route of a page. */
    openPage: (docId, pageIndex) => open({ kind: 'page', docId, pageIndex }),
    /** Every route of a file, by page. */
    openFile: (docId) => open({ kind: 'file', docId }),
    close: () => current?.dialog.close(),
    get isOpen() { return !!current; },
  };
}

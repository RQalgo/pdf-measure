// The Routes section of the side panel: one row per route of the active file. Routes on the page in front come first; when
// other pages have routes too, each page is a group under a small heading ("Page 2"), the other groups can be folded.
// A row has a colour swatch (click to change), the name (pencil or F2 to rename), the length, a breakdown button (the route as runs and fittings) and a delete
// button. Clicking a row selects the route on the drawing; double-clicking it zooms to the route. Each row also has an
// `.route-fittings` block (data-slot="fittings") with the fitting counts, left empty when there are none. A row on another
// page selects the route and goes to its page; rename, colour, scale and delete work on any page without leaving this one.
// While the merge tool is on, a row is the route to join instead (tools/merge.js): pointing at it previews, clicking joins.

import { boundingBox } from '../core/geometry.js';
import { PALETTE, PALETTE_NAMES } from '../core/palette.js';
import { fittingParts, lengthText } from '../core/route-text.js';
import { routeSummary } from '../core/totals.js';
import { icon } from './icons.js';
import { deleteRoute } from './route-ops.js';
import { ownScaleChip } from './route-scale.js';

const OPEN_LIMIT = 30; // routes on other pages up to which their groups start open
const SETTLE_MS = 500; // after a click that redraws the list, presses in the panel are ignored this long
const ZOOM_PADDING = 0.15; // of the route's longer side, and never less than 20 points

/**
 * @param {{ container: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('../view/viewport.js').createViewport>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           sections: ReturnType<typeof import('./panel-sections.js').createPanelSections>,
 *           breakdown: ReturnType<typeof import('./breakdown-dialog.js').createBreakdownDialog>,
 *           whenShown: () => Promise<unknown> }} deps `whenShown` resolves when the page now being shown is on screen
 */
export function createRoutesPanel({ container, store, viewport, tools, toast, sections, breakdown, whenShown }) {
  /** Groups that are open or folded by the person, by "docId:pageIndex"; the rest follow the default for the file. */
  const folds = new Map();
  /** The last click that went to another page, so a double-click that lands on the redrawn list still zooms to its route. */
  let jump = null;
  /**
   * Set when a click in the panel made the list redraw: whatever is under the pointer now is not what the person aimed at.
   * Every press in the panel is ignored until the pointer is up and SETTLE_MS have passed; only the second click of a
   * double-click is let through, and it only zooms (to the route that was clicked first). After a click on a trash icon the
   * trash icons of the same page (`trash`) stay live: clicking on in one place deletes one route after another.
   * @type {{ until: number, pressing: boolean, trash?: string } | null}
   */
  let lock = null;
  let scrolledTo = null; // the selection the list last scrolled to
  let editing = false; // a name is being typed; leave the list alone until it is done
  let stale = false;
  let closePopover = null;
  /** The merge tool while it is on, else null. */
  const merging = () => (tools.active?.id === 'merge' ? tools.active : null);

  const button = (className, label, iconName) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.setAttribute('aria-label', label);
    b.title = label;
    if (iconName) b.appendChild(icon(iconName));
    return b;
  };

  /** Changes a route of the file and page it was shown on when the person began (that file may no longer be the active one). */
  function editRoute(label, docId, pageIndex, routeId, change) {
    if (!store.getDoc(docId)) {
      toast.error('That file was closed, so nothing was changed.');
      return;
    }
    store.commit(docId, label, (doc) => {
      const route = doc.pages[pageIndex]?.routes.find((r) => r.id === routeId);
      if (route) change(route);
    });
  }

  function zoomTo(route) {
    const box = boundingBox(route.points);
    if (!box) return;
    const pad = Math.max(20, Math.max(box.width, box.height) * ZOOM_PADDING);
    viewport.fitRect({ x: box.minX - pad, y: box.minY - pad, width: box.width + 2 * pad, height: box.height + 2 * pad });
  }

  function openColours(route, anchor, docId, pageIndex) {
    closePopover?.();
    const pop = document.createElement('div');
    pop.className = 'colour-pop';
    pop.setAttribute('role', 'menu');
    pop.setAttribute('aria-label', 'Route colour');
    PALETTE.forEach((color, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'colour-choice';
      b.setAttribute('role', 'menuitem');
      b.setAttribute('aria-label', PALETTE_NAMES[i]);
      b.title = PALETTE_NAMES[i];
      b.style.background = color;
      b.setAttribute('aria-current', String(route.color.toLowerCase() === color));
      b.addEventListener('click', () => {
        closePopover();
        editRoute('Change route colour', docId, pageIndex, route.id, (r) => { r.color = color; });
      });
      pop.appendChild(b);
    });
    const rect = anchor.getBoundingClientRect();
    pop.style.left = `${rect.left}px`;
    pop.style.top = `${rect.bottom + 4}px`;
    document.body.appendChild(pop);
    const onDown = (ev) => {
      if (!pop.contains(ev.target)) closePopover();
    };
    // The menu owns the keyboard while it is open: Delete or Backspace must not reach the tools.
    const onKey = (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') {
        closePopover();
        anchor.focus();
      } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
        const choices = [...pop.children];
        const next = choices.indexOf(document.activeElement) + (ev.key === 'ArrowRight' ? 1 : -1);
        choices[(next + choices.length) % choices.length].focus();
        ev.preventDefault();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    closePopover = () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      pop.remove();
      closePopover = null;
    };
    pop.firstElementChild.focus();
  }

  function rename(route, nameEl, docId, pageIndex) {
    const input = document.createElement('input');
    input.className = 'route-name-input';
    input.value = route.name;
    input.setAttribute('aria-label', 'Route name');
    editing = true;
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      editing = false;
      const name = input.value.trim();
      if (save && name && name !== route.name) editRoute('Rename route', docId, pageIndex, route.id, (r) => { r.name = name; });
      if (stale) render();
      else {
        input.replaceWith(nameEl);
        nameEl.closest('.route-row')?.focus();
      }
    };
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') finish(true);
      else if (ev.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
    nameEl.replaceWith(input);
    input.focus();
    input.select();
  }

  function row(page, route, pageIndex) {
    const here = pageIndex === store.activePageIndex;
    const docId = store.activeDocId;
    const li = document.createElement('li');
    li.className = 'route-row';
    li.dataset.routeId = route.id;
    li.tabIndex = 0;

    const main = document.createElement('div');
    main.className = 'route-main';
    const swatch = button('route-swatch', `Change colour of ${route.name}`);
    swatch.style.background = route.color;
    swatch.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openColours(route, swatch, docId, pageIndex);
    });
    const name = document.createElement('span');
    name.className = 'route-name';
    name.textContent = route.name;
    name.title = route.name;
    const pencil = button('route-action', `Rename ${route.name}`, 'pencil');
    pencil.addEventListener('click', (ev) => {
      ev.stopPropagation();
      rename(route, name, docId, pageIndex);
    });
    const steps = button('route-action', `Breakdown of ${route.name}`, 'steps');
    steps.addEventListener('click', (ev) => {
      ev.stopPropagation();
      breakdown.openRoute(docId, pageIndex, route.id, steps);
    });
    const summary = routeSummary(page, route);
    const length = document.createElement('span');
    length.className = 'route-length';
    length.textContent = lengthText(summary, { compact: true });
    length.title = summary.metres == null ? 'Length on paper. This route has no scale yet.' : 'Real length';
    const trash = button('route-action route-delete', `Delete ${route.name}`, 'trash');
    trash.dataset.place = `${docId}:${pageIndex}`;
    trash.addEventListener('click', (ev) => {
      ev.stopPropagation();
      deleteRoute({ store, tools, toast }, route.id, { pageIndex, docId });
      if (lock) lock.trash = trash.dataset.place;
    });
    // The name takes the free width; the three buttons sit together at the right. A route with a scale
    // of its own shows its ratio on a line of its own (it is set in the route's breakdown).
    const chip = ownScaleChip(page, route);
    main.append(swatch, name, length, pencil, steps, trash);

    const fittings = document.createElement('div');
    fittings.className = 'route-fittings';
    fittings.dataset.slot = 'fittings';
    fittingParts(summary).forEach((text, i) => {
      if (i) fittings.append(' ');
      const chip = document.createElement('span');
      chip.className = 'fit-chip';
      chip.textContent = text;
      fittings.appendChild(chip);
    });
    if (fittings.firstChild) fittings.title = 'Elbows are counted from the bends. Tees are counted where a route starts on another, and where you placed them.';
    li.append(main);
    if (chip) {
      const own = document.createElement('div');
      own.className = 'route-own-line';
      own.append(chip);
      li.append(own);
    }
    li.append(fittings);

    /** The click or Enter while merging: this route joins the chosen one. Its own row does nothing. */
    const join = (tool) => {
      if (!here) toast.info(`${route.name} is on page ${pageIndex + 1}. Only routes on the same page can be merged.`);
      else if (!li.classList.contains('selected')) tool.take(route.id);
    };
    const select = (ev) => {
      jump = null;
      const tool = merging();
      if (tool) {
        // Not a click into the name being typed, and not the second click of a double-click.
        if (!ev.target.closest('input') && !(ev.detail > 1)) join(tool);
      } else if (!here) go(pageIndex, route.id);
      else store.setSelection({ type: 'route', id: route.id });
    };
    li.addEventListener('click', select);
    li.addEventListener('keydown', (ev) => {
      if (ev.target !== li) return;
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        select(ev);
      } else if (ev.key === 'F2') {
        ev.preventDefault();
        rename(route, name, docId, pageIndex);
      }
    });
    // A double-click zooms to the route, on this page and on any other. Renaming is the pencil, or F2 on the row.
    li.addEventListener('dblclick', (ev) => {
      if (!merging() && !ev.target.closest('button, input')) zoomTo(route);
    });
    const peek = () => merging()?.preview(here ? route.id : null);
    const unpeek = () => merging()?.preview(null);
    li.addEventListener('pointerenter', peek);
    li.addEventListener('pointerleave', unpeek);
    li.addEventListener('focusin', peek);
    li.addEventListener('focusout', unpeek);
    return li;
  }

  /** Goes to a page and selects a route there. */
  function go(pageIndex, routeId) {
    jump = { pageIndex, routeId, at: Date.now() };
    store.setActive(store.activeDocId, pageIndex);
    store.setSelection({ type: 'route', id: routeId });
  }

  function zoomToJump() {
    const { pageIndex, routeId } = jump;
    whenShown().then(() => {
      const page = store.activePage();
      const route = store.activePageIndex === pageIndex && page?.routes.find((r) => r.id === routeId);
      if (route) zoomTo(route);
    });
  }

  function markSelected() {
    const sel = store.selection;
    const id = sel && sel.type !== 'measure' ? (sel.type === 'route' ? sel.id : sel.routeId) : null;
    // The list follows the selection when it changes, not on every redraw: renaming or folding must not move it.
    const key = id ? `${store.activeDocId}:${store.activePageIndex}:${id}` : null;
    const follow = key !== null && key !== scrolledTo;
    scrolledTo = key;
    for (const li of container.querySelectorAll('.route-row')) {
      const on = li.dataset.routeId === id && li.dataset.here === 'true';
      li.classList.toggle('selected', on);
      li.setAttribute('aria-current', String(on));
      if (on && follow && !editing) {
        li.scrollIntoView({ block: 'nearest' });
        // The results block under the panel changes height when a route is selected, which moves the edge of the list.
        requestAnimationFrame(() => li.isConnected && li.scrollIntoView({ block: 'nearest' }));
      }
    }
  }

  function list(page, pageIndex, label) {
    const ul = document.createElement('ul');
    ul.className = 'route-list';
    ul.setAttribute('aria-label', label);
    for (const route of page.routes) {
      const li = row(page, route, pageIndex);
      li.dataset.here = String(pageIndex === store.activePageIndex);
      ul.appendChild(li);
    }
    return ul;
  }

  /** A page's heading and rows. The page in front is always open; the others fold. */
  function group(doc, pageIndex, open) {
    const here = pageIndex === store.activePageIndex;
    const page = doc.pages[pageIndex];
    const wrap = document.createElement('div');
    wrap.className = 'route-group';
    const head = document.createElement(here ? 'div' : 'button');
    head.className = 'route-group-head';
    const title = document.createElement('span');
    title.className = 'route-group-title';
    title.textContent = `Page ${pageIndex + 1}`;
    const count = document.createElement('span');
    count.className = 'route-group-count';
    count.textContent = here ? 'this page' : String(page.routes.length);
    head.append(title, count);
    head.dataset.page = String(pageIndex);
    wrap.appendChild(head);
    if (here || open) wrap.appendChild(list(page, pageIndex, `Routes on page ${pageIndex + 1}`));
    if (!here) {
      head.type = 'button';
      head.setAttribute('aria-expanded', String(open));
      head.title = `${open ? 'Fold' : 'Show'} the routes on page ${pageIndex + 1}`;
      head.addEventListener('click', () => {
        folds.set(`${doc.id}:${pageIndex}`, !open);
        render();
      });
    }
    return wrap;
  }

  function render() {
    if (editing) {
      stale = true;
      return;
    }
    stale = false;
    const clicked = clickedHere();
    const shown = [...container.querySelectorAll(':scope > .route-list, :scope > .route-group')].map((n) => n.outerHTML).join('');
    const was = focusedPlace();
    closePopover?.();
    const doc = store.activeDoc();
    const here = store.activePageIndex;
    const withRoutes = doc ? Object.keys(doc.pages).map(Number).filter((i) => doc.pages[i].routes.length).sort((a, b) => a - b) : [];
    const others = withRoutes.filter((i) => i !== here);
    const total = withRoutes.reduce((n, i) => n + doc.pages[i].routes.length, 0);
    sections.setSummary('panel-routes', total ? String(total) : '');
    // The list of a file with routes on one page is as it always was; a small file shows every page, a big one starts folded.
    const openByDefault = others.reduce((n, i) => n + doc.pages[i].routes.length, 0) <= OPEN_LIMIT;
    const parts = [];
    if (!others.length) {
      const page = store.activePage();
      if (page?.routes.length) parts.push(list(page, here, 'Routes on this page'));
    } else {
      if (doc.pages[here]?.routes.length) parts.push(group(doc, here, true));
      for (const i of others) parts.push(group(doc, i, folds.get(`${doc.id}:${i}`) ?? openByDefault));
    }
    for (const node of container.querySelectorAll(':scope > .route-list, :scope > .route-group')) node.remove();
    container.prepend(...parts);
    markSelected();
    // Only a list that now looks different can put something else under the pointer.
    if (clicked && parts.map((n) => n.outerHTML).join('') !== shown) lock = { until: performance.now() + SETTLE_MS, pressing: false };
    restoreFocus(was);
  }

  /** Where the keyboard focus is in the list: a row (and which of its buttons) or a page heading. */
  function focusedPlace() {
    const a = document.activeElement;
    if (!a || !container.contains(a)) return null;
    const li = a.closest('.route-row');
    if (li) return { route: li.dataset.routeId, button: [...li.querySelectorAll('button')].indexOf(a) };
    const head = a.closest('.route-group-head');
    return head ? { page: head.dataset.page } : null;
  }

  function restoreFocus(was) {
    if (!was) return;
    const target = was.route
      ? container.querySelector(`.route-row[data-route-id="${CSS.escape(was.route)}"]`)
      : container.querySelector(`.route-group-head[data-page="${was.page}"]`);
    if (!target) return;
    const inner = was.button >= 0 ? target.querySelectorAll('button')[was.button] : null;
    (inner ?? target).focus();
  }

  // ---------------------------------------------------------------- presses right after a redraw

  /** True while a click by the pointer in the panel, a menu or a toast is being handled (not one made with the keyboard). */
  function clickedHere() {
    const ev = window.event;
    return !!ev && ev.type === 'click' && ev.detail > 0 && !!ev.target?.closest?.('.panel, .colour-pop, .rscale-pop, .toasts');
  }

  const blocked = (ev) => !!lock && (lock.pressing || performance.now() < lock.until)
    && !(lock.trash && ev.target.closest?.('.route-delete')?.dataset.place === lock.trash);
  const panel = container.closest('.panel') ?? container;
  const swallow = (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
  };
  panel.addEventListener('pointerdown', (ev) => {
    if (!blocked(ev)) return;
    lock.pressing = true;
    swallow(ev);
  }, true);
  panel.addEventListener('mousedown', (ev) => blocked(ev) && swallow(ev), true);
  panel.addEventListener('dblclick', (ev) => blocked(ev) && swallow(ev), true);
  panel.addEventListener('click', (ev) => {
    if (!blocked(ev)) return;
    swallow(ev);
    // The second click of a double-click that went to another page: it zooms to the route clicked first, and does nothing else.
    if (ev.detail >= 2 && jump && Date.now() - jump.at < 1000) {
      zoomToJump();
      jump = null;
    }
  }, true);
  for (const type of ['pointerup', 'pointercancel']) {
    document.addEventListener(type, () => {
      if (lock?.pressing) lock = { until: performance.now() + SETTLE_MS, pressing: false };
    }, true);
  }

  // A file opened or closed replaces the whole list: there is nothing left that a press could have been aimed at.
  store.on('documents', (e) => { if (e.type === 'add' || e.type === 'remove') lock = null; });
  for (const event of ['page', 'active', 'documents']) store.on(event, render);
  store.on('selection', markSelected);
  // The rows of this page show that a click does something else while merging (css).
  tools.on('change', () => container.classList.toggle('merging', !!merging()));
  render();
  return { render };
}

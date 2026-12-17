// The Routes section of the side panel: one row per route of the active file. Routes on the page in front come first; when
// other pages have routes too, each page is a group under a small heading ("Page 2"), the other groups can be folded.
// A row has a colour swatch (click to change), the name (double-click or pencil to rename), the length and a delete
// button. Clicking a row selects the route on the drawing; double-clicking it zooms to the route. Each row also has an
// `.route-fittings` block (data-slot="fittings") with the fitting counts, left empty when there are none. A row on another
// page selects the route and goes to its page; rename, colour, scale and delete work on any page without leaving this one.

import { boundingBox } from '../core/geometry.js';
import { PALETTE, PALETTE_NAMES } from '../core/palette.js';
import { fittingParts, lengthText } from '../core/route-text.js';
import { routeSummary } from '../core/totals.js';
import { icon } from './icons.js';
import { deleteRoute } from './route-ops.js';
import { createRouteScale, ownScaleChip } from './route-scale.js';

const OPEN_LIMIT = 30; // routes on other pages up to which their groups start open
const ZOOM_PADDING = 0.15; // of the route's longer side, and never less than 20 points

/**
 * @param {{ container: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('../view/viewport.js').createViewport>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           actions: ReturnType<typeof import('./scale-actions.js').createScaleActions>,
 *           sections: ReturnType<typeof import('./panel-sections.js').createPanelSections>,
 *           whenShown: () => Promise<unknown> }} deps `whenShown` resolves when the page now being shown is on screen
 */
export function createRoutesPanel({ container, store, viewport, tools, toast, actions, sections, whenShown }) {
  const routeScale = createRouteScale({ actions });
  /** Groups that are open or folded by the person, by "docId:pageIndex"; the rest follow the default for the file. */
  const folds = new Map();
  /** The last click that went to another page, so a double-click that lands on the redrawn list still zooms to its route. */
  let jump = null;
  let editing = false; // a name is being typed; leave the list alone until it is done
  let stale = false;
  let closePopover = null;

  const button = (className, label, iconName) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.setAttribute('aria-label', label);
    b.title = label;
    if (iconName) b.appendChild(icon(iconName));
    return b;
  };

  function editRoute(label, pageIndex, routeId, change) {
    store.commit(store.activeDocId, label, (doc) => {
      const route = doc.pages[pageIndex].routes.find((r) => r.id === routeId);
      if (route) change(route);
    });
  }

  function zoomTo(route) {
    const box = boundingBox(route.points);
    if (!box) return;
    const pad = Math.max(20, Math.max(box.width, box.height) * ZOOM_PADDING);
    viewport.fitRect({ x: box.minX - pad, y: box.minY - pad, width: box.width + 2 * pad, height: box.height + 2 * pad });
  }

  function openColours(route, anchor, pageIndex) {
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
        editRoute('Change route colour', pageIndex, route.id, (r) => { r.color = color; });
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

  function rename(route, nameEl, pageIndex) {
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
      if (save && name && name !== route.name) editRoute('Rename route', pageIndex, route.id, (r) => { r.name = name; });
      if (stale) render();
      else input.replaceWith(nameEl);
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
      openColours(route, swatch, pageIndex);
    });
    const name = document.createElement('span');
    name.className = 'route-name';
    name.textContent = route.name;
    name.title = route.name;
    const pencil = button('route-action', `Rename ${route.name}`, 'pencil');
    pencil.addEventListener('click', (ev) => {
      ev.stopPropagation();
      rename(route, name, pageIndex);
    });
    const summary = routeSummary(page, route);
    const length = document.createElement('span');
    length.className = 'route-length';
    length.textContent = lengthText(summary, { compact: true });
    length.title = summary.metres == null ? 'Length on paper. This route has no scale yet.' : 'Real length';
    const trash = button('route-action route-delete', `Delete ${route.name}`, 'trash');
    trash.addEventListener('click', (ev) => {
      ev.stopPropagation();
      deleteRoute({ store, tools, toast }, route.id, { pageIndex });
    });
    // The name takes the free width; the three buttons sit together at the right. The scale button gives
    // the route a scale of its own; a route that has one shows its ratio on a line of its own.
    const chip = ownScaleChip(page, route);
    main.append(swatch, name, length, pencil, routeScale.button(page, route, rowActions(pageIndex)), trash);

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

    const select = () => {
      if (!here) go(pageIndex, route.id);
      else store.setSelection({ type: 'route', id: route.id });
    };
    li.addEventListener('click', (ev) => {
      // The second click of a double-click on a route of another page lands on the redrawn list: it zooms to that route.
      if (jump && ev.detail >= 2 && Date.now() - jump.at < 600) zoomToJump();
      else select();
    });
    li.addEventListener('keydown', (ev) => {
      if (ev.target === li && (ev.key === 'Enter' || ev.key === ' ')) {
        ev.preventDefault();
        select();
      }
    });
    li.addEventListener('dblclick', (ev) => {
      if (ev.target.closest('button, input') || (jump && Date.now() - jump.at < 600)) return;
      if (ev.target === name) rename(route, name, pageIndex);
      else zoomTo(route);
    });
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

  /** Scale actions for a row: those of another page change that page, and measuring a dimension goes there first. */
  function rowActions(pageIndex) {
    if (pageIndex === store.activePageIndex) return actions;
    return {
      setRouteRatio: (id, n) => actions.setRouteRatio(id, n, pageIndex),
      useRoutePageScale: (id) => actions.useRoutePageScale(id, pageIndex),
      startPick: (purpose, id) => {
        store.setActive(store.activeDocId, pageIndex);
        actions.startPick(purpose, id);
      },
    };
  }

  function markSelected() {
    const sel = store.selection;
    const id = sel && sel.type !== 'measure' ? (sel.type === 'route' ? sel.id : sel.routeId) : null;
    for (const li of container.querySelectorAll('.route-row')) {
      const on = li.dataset.routeId === id && li.dataset.here === 'true';
      li.classList.toggle('selected', on);
      li.setAttribute('aria-current', String(on));
      if (on && !editing) {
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
    closePopover?.();
    routeScale.close();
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
  }

  for (const event of ['page', 'active', 'documents']) store.on(event, render);
  store.on('selection', markSelected);
  render();
  return { render };
}

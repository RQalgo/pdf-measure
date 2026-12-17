// The Routes section of the side panel: one row per route on the active page.
// A row has a colour swatch (click to change), the name (double-click or pencil to rename), the length and a delete
// button. Clicking a row selects the route on the drawing; double-clicking it zooms to the route. Each row also has an
// `.route-fittings` block (data-slot="fittings") with the fitting counts, left empty when there are none.

import { boundingBox } from '../core/geometry.js';
import { PALETTE, PALETTE_NAMES } from '../core/palette.js';
import { fittingParts, lengthText } from '../core/route-text.js';
import { routeSummary } from '../core/totals.js';
import { icon } from './icons.js';
import { deleteRoute } from './route-ops.js';
import { createRouteScale, ownScaleChip } from './route-scale.js';

const ZOOM_PADDING = 0.15; // of the route's longer side, and never less than 20 points

/**
 * @param {{ container: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('../view/viewport.js').createViewport>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           actions: ReturnType<typeof import('./scale-actions.js').createScaleActions> }} deps
 */
export function createRoutesPanel({ container, store, viewport, tools, toast, actions }) {
  const routeScale = createRouteScale({ actions });
  /** @type {HTMLElement|null} */
  let list = null;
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

  function editRoute(label, routeId, change) {
    store.commit(store.activeDocId, label, (doc) => {
      const route = doc.pages[store.activePageIndex].routes.find((r) => r.id === routeId);
      if (route) change(route);
    });
  }

  function zoomTo(route) {
    const box = boundingBox(route.points);
    if (!box) return;
    const pad = Math.max(20, Math.max(box.width, box.height) * ZOOM_PADDING);
    viewport.fitRect({ x: box.minX - pad, y: box.minY - pad, width: box.width + 2 * pad, height: box.height + 2 * pad });
  }

  function openColours(route, anchor) {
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
        editRoute('Change route colour', route.id, (r) => { r.color = color; });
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

  function rename(route, nameEl) {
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
      if (save && name && name !== route.name) editRoute('Rename route', route.id, (r) => { r.name = name; });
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

  function row(page, route) {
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
      openColours(route, swatch);
    });
    const name = document.createElement('span');
    name.className = 'route-name';
    name.textContent = route.name;
    name.title = route.name;
    const pencil = button('route-action', `Rename ${route.name}`, 'pencil');
    pencil.addEventListener('click', (ev) => {
      ev.stopPropagation();
      rename(route, name);
    });
    const summary = routeSummary(page, route);
    const length = document.createElement('span');
    length.className = 'route-length';
    length.textContent = lengthText(summary, { compact: true });
    length.title = summary.metres == null ? 'Length on paper. This route has no scale yet.' : 'Real length';
    const trash = button('route-action route-delete', `Delete ${route.name}`, 'trash');
    trash.addEventListener('click', (ev) => {
      ev.stopPropagation();
      deleteRoute({ store, tools, toast }, route.id);
    });
    // The name takes the free width; the three buttons sit together at the right. The scale button gives
    // the route a scale of its own; a route that has one shows its ratio on a line of its own.
    const chip = ownScaleChip(page, route);
    main.append(swatch, name, length, pencil, routeScale.button(page, route), trash);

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

    const select = () => store.setSelection({ type: 'route', id: route.id });
    li.addEventListener('click', select);
    li.addEventListener('keydown', (ev) => {
      if (ev.target === li && (ev.key === 'Enter' || ev.key === ' ')) {
        ev.preventDefault();
        select();
      }
    });
    li.addEventListener('dblclick', (ev) => {
      if (ev.target.closest('button, input')) return;
      if (ev.target === name) rename(route, name);
      else zoomTo(route);
    });
    return li;
  }

  function markSelected() {
    const sel = store.selection;
    const id = sel && sel.type !== 'measure' ? (sel.type === 'route' ? sel.id : sel.routeId) : null;
    if (!list) return;
    for (const li of list.children) {
      const on = li.dataset.routeId === id;
      li.classList.toggle('selected', on);
      li.setAttribute('aria-current', String(on));
      if (on && !editing) {
        li.scrollIntoView({ block: 'nearest' });
        // The results block under the panel changes height when a route is selected, which moves the edge of the list.
        requestAnimationFrame(() => li.isConnected && li.scrollIntoView({ block: 'nearest' }));
      }
    }
  }

  function render() {
    if (editing) {
      stale = true;
      return;
    }
    stale = false;
    closePopover?.();
    routeScale.close();
    const page = store.activePage();
    const routes = page ? page.routes : [];
    list?.remove();
    list = null;
    if (routes.length) {
      list = document.createElement('ul');
      list.className = 'route-list';
      list.setAttribute('aria-label', 'Routes on this page');
      for (const route of routes) list.appendChild(row(page, route));
      container.prepend(list);
    }
    markSelected();
  }

  for (const event of ['page', 'active', 'documents']) store.on(event, render);
  store.on('selection', markSelected);
  render();
  return { render };
}

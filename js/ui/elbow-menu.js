// Right-click on a route. On a corner the menu first says what it counts as now ("Now: 90° elbow") and offers what its
// elbow counts as: Automatic, 90, 45 or Not an elbow. With the selected route within reach of the pointer, the menu is about it. Anywhere on a route it also offers Split here (Split at this corner within 9 px of
// one) and Merge. The menu follows the colour menu of the routes panel: it owns the keyboard while it is open, closes on
// Esc or a click elsewhere, and a choice is one undo step.

import { distance, projectOnPolyline } from '../core/geometry.js';
import { elbowState, setElbow } from '../core/fittings.js';
import { commitRoute } from '../tools/route-commit.js';
import { cutAt } from '../tools/split.js';

const CORNER_HIT_PX = 12;
const ROUTE_HIT_PX = 9;
const MENU_TOOLS = new Set(['select', 'fitting']);

/** What a corner counts as, in words: "90° elbow", "not an elbow", "tee (branch), no elbow". */
function countsAs({ kind, tee }) {
  const elbow = kind === 'none' ? null : `${kind}° elbow`;
  const t = tee ? `tee (${tee})` : null;
  if (elbow && t) return `${elbow} and ${t}`;
  return elbow ?? (t ? `${t}, no elbow` : 'not an elbow');
}

/**
 * @param {{ stageEl: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('../view/viewport.js').createViewport>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           routesLayer: { hoverId: string|null },
 *           ops: ReturnType<typeof import('./route-ops.js').createRouteOps> }} deps
 */
export function createElbowMenu({ stageEl, store, viewport, tools, routesLayer, ops }) {
  let close = null;

  /** The corner under a screen point, or null. A corner of the selected route wins when it is within reach. */
  function cornerAt(screen) {
    const page = store.activePage();
    const selectedId = ops.selectedRouteId();
    let best = null;
    for (const route of page?.routes ?? []) {
      route.points.slice(1, -1).forEach((p, i) => {
        const d = distance(screen, viewport.toScreen(p));
        if (d > CORNER_HIT_PX || !elbowState(route, p.id)) return;
        const score = d - (route.id === selectedId ? CORNER_HIT_PX : 0);
        if (!best || score < best.score) best = { score, route, pointId: route.points[i + 1].id };
      });
    }
    return best;
  }

  /** The route line under a screen point, the selected route winning when it is within reach. */
  function routeAt(screen) {
    const page = store.activePage();
    const selectedId = ops.selectedRouteId();
    let best = null;
    for (const route of page?.routes ?? []) {
      const near = projectOnPolyline(viewport.toPage(screen), route.points);
      const d = near ? near.distance * viewport.scale : Infinity;
      const score = d - (route.id === selectedId ? ROUTE_HIT_PX : 0);
      if (d <= ROUTE_HIT_PX && (!best || score < best.score)) best = { score, route };
    }
    return best?.route ?? null;
  }

  const button = (className, text, role) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.setAttribute('role', role);
    b.textContent = text;
    return b;
  };

  /** `elbow` is `{ route, pointId }` on a corner, else null; `route` is the route the menu is about. */
  function open(route, elbow, screen, clientX, clientY) {
    close?.();
    const menu = document.createElement('div');
    menu.className = 'elbow-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', elbow ? 'What this corner counts as, and what to do with the route' : 'What to do with the route');
    const head = document.createElement('div');
    head.className = 'elbow-menu-head';
    menu.appendChild(head);
    let state = null;
    if (elbow) {
      const page = store.activePage();
      state = elbowState(route, elbow.pointId, page);
      // What Automatic would give: with the correction taken away, and the page's other routes in place.
      const plain = setElbow(route, elbow.pointId, 'auto');
      const auto = elbowState(plain, elbow.pointId, { routes: page.routes.map((r) => (r.id === route.id ? plain : r)) });
      head.textContent = `This corner turns ${Math.round(state.angle)}°`;
      const now = document.createElement('div');
      now.className = 'elbow-menu-now';
      now.textContent = `Now: ${countsAs(state)}`;
      menu.appendChild(now);
      const options = [
        ['auto', `Automatic (${countsAs(auto)})`],
        ['90', '90° elbow'],
        ['45', '45° elbow'],
        ['none', 'Not an elbow'],
      ];
      for (const [choice, label] of options) {
        const b = button('elbow-choice', label, 'menuitemradio');
        b.dataset.choice = choice;
        b.setAttribute('aria-checked', String(state.choice === choice));
        b.addEventListener('click', () => {
          close();
          if (choice !== state.choice) commitRoute(store, 'Change elbow', route.id, (r) => setElbow(r, elbow.pointId, choice));
        });
        menu.appendChild(b);
      }
      const sep = document.createElement('div');
      sep.className = 'elbow-menu-sep';
      sep.setAttribute('role', 'separator');
      menu.appendChild(sep);
    } else head.textContent = route.name;

    const cut = cutAt(route, viewport.toPage(screen), viewport.scale);
    const split = button('menu-action', cut.atCorner && !cut.isEnd ? 'Split at this corner' : 'Split here', 'menuitem');
    split.dataset.action = 'split';
    if (cut.isEnd) {
      split.disabled = true;
      split.title = 'The end of a route cannot be split. Right-click further along the route.';
    }
    split.addEventListener('click', () => {
      close();
      store.setSelection({ type: 'route', id: route.id });
      ops.split(route.id, cut.at);
    });
    const merge = button('menu-action', 'Merge\u2026', 'menuitem');
    merge.dataset.action = 'merge';
    if (store.activePage().routes.length < 2) {
      merge.disabled = true;
      merge.title = 'There is no other route on this page to join it to.';
    }
    merge.addEventListener('click', () => {
      close();
      store.setSelection({ type: 'route', id: route.id });
      ops.startMerge(route.id);
    });
    menu.append(split, merge);
    menu.style.left = `${clientX}px`;
    menu.style.top = `${clientY}px`;
    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(clientX, window.innerWidth - rect.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(clientY, window.innerHeight - rect.height - 4))}px`;

    const choices = [...menu.querySelectorAll('.elbow-choice, .menu-action:not(:disabled)')];
    // A click elsewhere only closes the menu: on the drawing it must not also place or remove anything.
    const onDown = (ev) => {
      if (menu.contains(ev.target)) return;
      if (stageEl.contains(ev.target)) {
        ev.stopPropagation();
        ev.preventDefault();
      }
      close();
    };
    // The menu owns the keyboard while it is open: Delete or a tool shortcut must not reach the tools.
    const onKey = (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') close();
      else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        const next = choices.indexOf(document.activeElement) + (ev.key === 'ArrowDown' ? 1 : -1);
        choices[(next + choices.length) % choices.length].focus();
        ev.preventDefault();
      }
    };
    const offs = [store.on('page', () => close?.()), store.on('active', () => close?.()), viewport.on('change', () => close?.())];
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    close = () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      for (const off of offs) off();
      menu.remove();
      close = null;
    };
    (choices.find((b) => state && b.dataset.choice === state.choice) ?? choices[0])?.focus();
  }

  stageEl.addEventListener('contextmenu', (ev) => {
    if (!MENU_TOOLS.has(tools.active?.id)) return;
    ev.preventDefault();
    const r = stageEl.getBoundingClientRect();
    const screen = { x: ev.clientX - r.left, y: ev.clientY - r.top };
    const hit = cornerAt(screen);
    const route = hit?.route ?? routeAt(screen);
    if (!route) {
      close?.();
      return;
    }
    // The route the menu is about becomes the selected one, so its details and the split and merge buttons follow.
    if (ops.selectedRouteId() !== route.id) store.setSelection({ type: 'route', id: route.id });
    open(route, hit, screen, ev.clientX, ev.clientY);
  });
  tools.on('change', () => close?.());

  return { close: () => close?.() };
}

// Right-click on a corner of the selected (or hovered) route to choose what its elbow counts as:
// Automatic, 90, 45 or Not an elbow. The menu follows the colour menu of the routes panel: it owns the keyboard
// while it is open, closes on Esc or a click elsewhere, and a choice is one undo step.

import { distance } from '../core/geometry.js';
import { elbowState, setElbow } from '../core/fittings.js';
import { commitRoute } from '../tools/route-commit.js';
import { elbowTagSpots, labelBoxes } from '../view/fittings-layer.js';

const CORNER_HIT_PX = 12;
const MENU_TOOLS = new Set(['select', 'fitting']);
const KIND_TEXT = { 90: '90° elbow', 45: '45° elbow', none: 'not an elbow' };

/**
 * @param {{ stageEl: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('../view/viewport.js').createViewport>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           routesLayer: { hoverId: string|null } }} deps
 */
export function createElbowMenu({ stageEl, store, viewport, tools, routesLayer }) {
  let close = null;

  /** The corner under a screen point on the selected or hovered route, or null. */
  function cornerAt(screen) {
    const page = store.activePage();
    const sel = store.selection;
    const selectedId = sel && sel.type !== 'measure' ? (sel.type === 'route' ? sel.id : sel.routeId) : null;
    let best = null;
    for (const route of page?.routes ?? []) {
      if (route.id !== selectedId && route.id !== routesLayer.hoverId) continue;
      const spots = elbowTagSpots(route, viewport, labelBoxes(stageEl.querySelector('.overlay')));
      route.points.slice(1, -1).forEach((p, i) => {
        let d = distance(screen, viewport.toScreen(p));
        const state = elbowState(route, p.id);
        const tag = state && spots.find((s) => s.pointId === state.lead);
        if (tag) d = Math.min(d, distance(screen, tag));
        if (state && d <= CORNER_HIT_PX && (!best || d < best.d)) best = { d, route, pointId: route.points[i + 1].id };
      });
    }
    return best;
  }

  function open(route, pointId, clientX, clientY) {
    close?.();
    const state = elbowState(route, pointId);
    const menu = document.createElement('div');
    menu.className = 'elbow-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'What this corner counts as');
    const head = document.createElement('div');
    head.className = 'elbow-menu-head';
    head.textContent = `This corner turns ${Math.round(state.angle)}°`;
    menu.appendChild(head);
    const options = [
      ['auto', `Automatic (${KIND_TEXT[state.autoKind]})`],
      ['90', '90° elbow'],
      ['45', '45° elbow'],
      ['none', 'Not an elbow'],
    ];
    for (const [choice, label] of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'elbow-choice';
      b.dataset.choice = choice;
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(state.choice === choice));
      b.textContent = label;
      b.addEventListener('click', () => {
        close();
        if (choice !== state.choice) commitRoute(store, 'Change elbow', route.id, (r) => setElbow(r, pointId, choice));
      });
      menu.appendChild(b);
    }
    menu.style.left = `${clientX}px`;
    menu.style.top = `${clientY}px`;
    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(clientX, window.innerWidth - rect.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(clientY, window.innerHeight - rect.height - 4))}px`;

    const choices = [...menu.querySelectorAll('.elbow-choice')];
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
    (choices.find((b) => b.dataset.choice === state.choice) ?? choices[0]).focus();
  }

  stageEl.addEventListener('contextmenu', (ev) => {
    if (!MENU_TOOLS.has(tools.active?.id)) return;
    ev.preventDefault();
    const r = stageEl.getBoundingClientRect();
    const hit = cornerAt({ x: ev.clientX - r.left, y: ev.clientY - r.top });
    if (hit) open(hit.route, hit.pointId, ev.clientX, ev.clientY);
    else close?.();
  });
  tools.on('change', () => close?.());

  return { close: () => close?.() };
}

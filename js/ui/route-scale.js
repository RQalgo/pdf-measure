// The scale button of a route row and the small popover it opens: the route's own scale, set by a typed ratio or by
// measuring a dimension, or given up to use the page scale again. A route with its own scale shows a chip with its ratio.
// Everything goes through `actions`, so each change is one undo step.

import { hasOwnScale, nFieldText, ownScaleOf, pageScaleOf, scaleText } from '../core/scale-ops.js';
import { icon } from './icons.js';
import { createRatioForm } from './ratio-form.js';

const h = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

/** What the route uses now, in a short sentence. */
export function routeScaleState(page, route) {
  const own = ownScaleOf(page, route);
  if (own) return `Own scale, ${scaleText(own.n)}`;
  const shared = pageScaleOf(page);
  return shared && route.scaleId === shared.id ? `Uses the page scale, ${scaleText(shared.n)}` : 'No scale yet. Length shows paper mm';
}

/** A small chip with the route's own ratio, or null for a route that uses the page scale. */
export function ownScaleChip(page, route) {
  const own = ownScaleOf(page, route);
  if (!own) return null;
  const chip = h('span', 'route-scale-chip', scaleText(own.n));
  chip.title = 'This route has its own scale';
  return chip;
}

/** @param {{ actions: ReturnType<typeof import('./scale-actions.js').createScaleActions> }} deps */
export function createRouteScale({ actions }) {
  let close = null;

  function open(anchor, page, route, actions) {
    close?.();
    const pop = h('div', 'rscale-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', `Scale for ${route.name}`);
    const shut = () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      pop.remove();
      close = null;
    };
    const own = ownScaleOf(page, route);

    const measure = h('button', 'btn sc-measure', 'Measure a dimension');
    measure.type = 'button';
    measure.addEventListener('click', () => {
      shut();
      actions.startPick('route', route.id);
    });
    const form = createRatioForm({
      value: own ? nFieldText(own.n) : '',
      original: own ? nFieldText(own.n) : null,
      onSame: shut,
      onSet: (n) => {
        shut();
        actions.setRouteRatio(route.id, n);
      },
    });
    const back = h('button', 'btn rscale-back', 'Use page scale');
    back.type = 'button';
    const alreadyPage = !hasOwnScale(page, route);
    back.disabled = alreadyPage;
    back.title = alreadyPage ? 'This route already uses the page scale' : 'Give up the own scale of this route';
    back.addEventListener('click', () => {
      shut();
      actions.useRoutePageScale(route.id);
    });
    pop.append(h('p', 'rscale-title', route.name), h('p', 'rscale-state', routeScaleState(page, route)), measure, form.el, back);

    const onDown = (ev) => {
      if (!pop.contains(ev.target) && !anchor.contains(ev.target)) shut();
    };
    // The popover owns Escape while it is open. Delete and Backspace outside a field must not reach the tools.
    const onKey = (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        shut();
        anchor.focus();
      } else if (!(ev.target instanceof HTMLInputElement) && (ev.key === 'Delete' || ev.key === 'Backspace')) ev.stopPropagation();
    };
    const rect = anchor.getBoundingClientRect();
    pop.style.top = `${rect.bottom + 4}px`;
    pop.style.left = `${Math.max(8, Math.min(rect.right - 230, window.innerWidth - 238))}px`;
    document.body.appendChild(pop);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    close = shut;
    form.input.focus();
    form.input.select();
  }

  return {
    /** The ruler button of a route's row. `rowActions` are the scale actions for the page the route is on (the active page by default). */
    button(page, route, rowActions = actions) {
      const b = h('button', `route-action route-scale-btn${hasOwnScale(page, route) ? ' has-own' : ''}`);
      b.type = 'button';
      b.title = 'Scale for this route';
      b.setAttribute('aria-label', `Scale for ${route.name}`);
      b.setAttribute('aria-haspopup', 'dialog');
      b.appendChild(icon('scale'));
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        open(b, page, route, rowActions);
      });
      return b;
    },
    close: () => close?.(),
  };
}

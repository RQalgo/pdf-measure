// The button that opens Isometric gen in its own tab and hands it routes of the open files: the only one straight away,
// of several those that are picked. The drawings stay open here; nothing is stored.

import { createSender, handOverData } from '../iso/hand-over.js';
import { pickRoutes, sendable } from './isometric-picker.js';

/**
 * @param {{ button: HTMLElement, store: ReturnType<typeof import('../core/store.js').createStore>,
 *   toast: ReturnType<typeof import('./toast.js').createToast>, dialogs: ReturnType<typeof import('./dialogs.js').createDialogs> }} deps
 */
export function createIsometricButton({ button, store, toast, dialogs }) {
  const send = createSender({ win: window, pageUrl: new URL('isometric.html', location.href).href });

  /** Must be called straight from a click, for the new tab. */
  async function open(picked) {
    const result = await send(handOverData(store.project.documents, picked));
    if (result === 'blocked') toast.error('The browser blocked the new tab. Allow pop-ups for this page, then press Isometric gen again.');
    else if (result === 'no-answer') toast.error('Isometric gen did not answer, so the routes were not sent. Press the button again.');
  }

  button.addEventListener('click', () => {
    const groups = sendable(store.project.documents);
    if (groups.reduce((n, g) => n + g.routes.length, 0) < 2) {
      open();
      return;
    }
    // Ticked at first: the selected route and nothing else. A selected point or label says its route.
    const { selection, activeDocId } = store;
    const selected = selection && (selection.type === 'route' ? selection.id : selection.routeId);
    pickRoutes(dialogs, groups, (route, doc) => doc.id === activeDocId && route.id === selected, open);
  });
}

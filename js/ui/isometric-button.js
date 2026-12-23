// The button that opens Isometric gen in its own tab and hands it the routes of the open files. The drawings stay open
// here; nothing is stored.

import { createSender, handOverData } from '../iso/hand-over.js';

/** @param {{ button: HTMLElement, store: { project: { documents: object[] } }, toast: ReturnType<typeof import('./toast.js').createToast> }} deps */
export function createIsometricButton({ button, store, toast }) {
  const send = createSender({ win: window, pageUrl: new URL('isometric.html', location.href).href });
  button.addEventListener('click', async () => {
    const result = await send(handOverData(store.project.documents));
    if (result === 'blocked') toast.error('The browser blocked the new tab. Allow pop-ups for this page, then press Isometric gen again.');
    else if (result === 'no-answer') toast.error('Isometric gen did not answer, so the routes were not sent. Press the button again.');
  });
}

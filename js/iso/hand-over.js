// How PDF Measure passes its routes to the Isometric gen tab (docs/ISOMETRIC.md section 2), both sides. The routes are not
// stored on the way: the two tabs talk with postMessage, and each takes messages only from its own origin and from the window it
// is talking to.
//
// PDF Measure says hello to the tab until the page in it answers, then sends the routes once.

import { pipeRows } from '../core/pipe-rows.js';

/**
 * @typedef {{ name: string, rows: import('./pipe-list.js').PipeRow[], messages: string[] }} Loaded  the routes of one page,
 *   which `addRows` of the model takes
 */

const HELLO = 'isometric-hello';
const READY = 'isometric-ready';
const ROUTES = 'isometric-routes';

/** The name of the Isometric gen tab. It holds the folder, so the stable and the dev version never share a tab. */
export const tabName = (pageUrl) => `isometric ${new URL('.', pageUrl).pathname}`;

/**
 * The routes of the open files: one source per page that has any. A file's messages go with its first page.
 * @param {{ name: string, pages: Record<string, import('../core/model.js').PageData> }[]} docs
 * @param {Map<object, Set<string>>} [picked] the ids of the routes to send, by file; without it, every route
 * @returns {Loaded[]}
 */
export function handOverData(docs, picked) {
  return docs.flatMap((doc) => {
    const { rows, messages } = pipeRows(doc, { only: picked && (picked.get(doc) ?? new Set()) });
    const floors = [...new Set(rows.map((row) => row.floor))];
    return floors.map((floor, i) => ({
      name: `${doc.name}, ${floor.toLowerCase()}`,
      rows: rows.filter((row) => row.floor === floor),
      messages: i ? [] : messages,
    }));
  });
}

/** True when the window already shows the page, so it must be left as it is. A page of another site can't be read. */
function shows(target, url) {
  try {
    const at = new URL(target.location.href);
    return at.origin === url.origin && at.pathname === url.pathname;
  } catch {
    return false;
  }
}

/**
 * PDF Measure's side. Call `send` straight from a click, or the browser blocks the new tab.
 * @param {{ win: Window, pageUrl: string, every?: number, giveUpAfter?: number }} options
 * @returns {(sources: object[]) => Promise<'sent'|'blocked'|'no-answer'|'replaced'>} `replaced`: a later click took over
 */
export function createSender({ win, pageUrl, every = 200, giveUpAfter = 20000 }) {
  const url = new URL(pageUrl);
  let stopLast = null;
  return (sources) => {
    stopLast?.('replaced');
    const target = win.open('', tabName(url));
    if (!target) return Promise.resolve('blocked');
    if (!shows(target, url)) target.location.replace(url.href);
    target.focus();
    return new Promise((resolve) => {
      let timer = null;
      let waited = 0;
      const stop = (result) => {
        win.clearInterval(timer);
        win.removeEventListener('message', onMessage);
        stopLast = null;
        resolve(result);
      };
      const onMessage = (event) => {
        if (event.origin !== url.origin || event.source !== target || event.data?.type !== READY) return;
        target.postMessage({ type: ROUTES, sources }, url.origin);
        stop('sent');
      };
      const hello = () => {
        if (target.closed || waited > giveUpAfter) return stop('no-answer');
        waited += every;
        target.postMessage({ type: HELLO }, url.origin);
      };
      win.addEventListener('message', onMessage);
      timer = win.setInterval(hello, every);
      stopLast = stop;
      hello();
    });
  };
}

/**
 * Isometric gen's side: answers a hello, and takes routes only from a window that has said one.
 * @param {Window} win @param {(sources: Loaded[]) => void} onRoutes
 */
export function listenForRoutes(win, onRoutes) {
  const greeted = new Set();
  win.addEventListener('message', (event) => {
    const { origin, source, data } = event;
    if (origin !== win.location.origin || !source || source === win) return;
    if (data?.type === HELLO) {
      greeted.add(source);
      source.postMessage({ type: READY }, origin);
    } else if (data?.type === ROUTES && greeted.has(source) && Array.isArray(data.sources)) {
      greeted.delete(source);
      onRoutes(data.sources);
    }
  });
}

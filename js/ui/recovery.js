// The recovery copy of unsaved work, for both pages: kept in this browser (IndexedDB), offered when a page opens after the
// one that made it was closed. A copy is the text of a save file, so it never holds a drawing, a password or a folder.
// Each page holds a Web Lock named after its copy for as long as it lives, so a copy whose lock is free is one left behind.

import { formatWhen } from './save-text.js';
import { copiesToDelete, createSchedule, databaseName, lockName } from './recovery-rules.js';

const STORE = 'copies';
const NO_COPY = 'This browser can\u2019t keep a recovery copy. Save often.';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/**
 * @typedef {{ id: string, kind: string, at: number, text: string, label: string, routes: number }} Copy
 * @param {{ kind: 'measure'|'sheet',
 *   toast: ReturnType<typeof import('./toast.js').createToast>,
 *   dialogs: ReturnType<typeof import('./dialogs.js').createDialogs>,
 *   unsaved: () => boolean,
 *   snapshot: () => ({ text: string, label: string, routes: number }|null),
 *   read: (text: string) => any,
 *   restore: (work: any, copy: Copy, applied: () => Promise<void>) => Promise<unknown> }} deps
 *   `snapshot` is the work as it is, null when there is nothing in it to keep. `read` gives a copy's text to the reader of
 *   save files, which throws with a sentence when it can't. `restore` puts that on the page and calls `applied` once it is
 *   there.
 */
export function createRecovery({ kind, toast, dialogs, unsaved, snapshot, read, restore }) {
  const database = databaseName(location.href);
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  let connection = null;
  /** True while there may be a copy of this page's in the database. */
  let kept = false;
  let pruned = false;
  let told = false;
  let queue = Promise.resolve();

  function tell(err) {
    if (err) console.warn(err);
    if (told) return;
    told = true;
    toast.info(NO_COPY, { keep: true, timeout: 9000 });
  }

  const supported = Boolean(navigator.locks && window.indexedDB);
  if (supported) navigator.locks.request(lockName(database, id), () => new Promise(() => {}));

  /** The lock of a copy, when no page holds it: a function that lets it go, else null. */
  const claim = (copyId) => new Promise((resolve) => {
    navigator.locks.request(lockName(database, copyId), { ifAvailable: true }, (lock) => {
      if (!lock) return resolve(null);
      return new Promise((release) => resolve(release));
    });
  });

  function connect() {
    connection ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(database, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
      request.onsuccess = () => {
        // So that the database can be removed or upgraded while this page is open.
        request.result.onversionchange = () => {
          request.result.close();
          connection = null;
        };
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    }).catch((err) => {
      connection = null;
      throw err;
    });
    return connection;
  }

  /** One transaction. Resolves with what `work` asked for, once it is all on disk. */
  async function withStore(mode, work) {
    const transaction = (await connect()).transaction(STORE, mode);
    const request = work(transaction.objectStore(STORE));
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
    });
    return request?.result;
  }

  const remove = (ids) => withStore('readwrite', (store) => { for (const one of ids) store.delete(one); });
  const copies = async () => (await withStore('readonly', (store) => store.getAll())).filter((c) => c.kind === kind);

  /** Deletes what is too old or too many, never the copy of an open page. Returns the rest of those left behind, claimed. */
  async function prune() {
    const all = await copies();
    const left = [];
    for (const copy of all) {
      const release = copy.id === id ? null : await claim(copy.id);
      if (release) left.push({ copy, release });
    }
    const closed = new Set(left.map((one) => one.copy.id));
    const gone = new Set(copiesToDelete(all, new Set(all.map((c) => c.id).filter((c) => !closed.has(c))), Date.now()));
    if (gone.size) await remove([...gone]);
    for (const one of left) if (gone.has(one.copy.id)) one.release();
    return left.filter((one) => !gone.has(one.copy.id)).sort((a, b) => b.copy.at - a.copy.at);
  }

  /**
   * Writes this page's copy as the work is now, or removes it when nothing is unsaved. False when it couldn't.
   * `replaces` is the id of the copy that this one takes the place of: it goes in the same transaction, so there is always
   * exactly one of the two.
   */
  function write(replaces = null) {
    schedule.cancel();
    queue = queue.then(async () => {
      const work = unsaved() ? snapshot() : null;
      if (!work) {
        const gone = [kept && id, replaces].filter(Boolean);
        if (gone.length) await remove(gone);
        kept = false;
        return true;
      }
      kept = true;
      await withStore('readwrite', (store) => {
        store.put({ id, kind, at: Date.now(), ...work });
        if (replaces) store.delete(replaces);
      });
      // One more copy may be one too many.
      if (!pruned) for (const one of await prune()) one.release();
      pruned = true;
      return true;
    }).catch((err) => {
      tell(err);
      return false;
    });
    return queue;
  }

  const schedule = createSchedule(() => write());

  /** Call after anything that may have changed the work, or whether it is saved. */
  function changed() {
    if (!unsaved()) {
      schedule.cancel();
      if (kept) write();
    } else if (supported) schedule.touch();
    else tell();
  }

  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') schedule.flush(); });
  window.addEventListener('pagehide', () => schedule.flush());

  /** The copy goes only once this page has one of its own, so a crash right after still finds the work. */
  async function bringBack(one, work) {
    await restore(work, one.copy, () => write(one.copy.id));
  }

  /** The dialog of the copies left behind. Resolves with what was chosen to be restored, or null. */
  async function choose(left) {
    let chosen = null;
    let close = null;
    const list = el('ul', 'report-list recovery-list');
    for (const one of left) {
      const { copy } = one;
      const item = el('li');
      const words = el('div', 'report-item');
      const routes = `${copy.routes} ${copy.routes === 1 ? 'route' : 'routes'}`;
      words.append(el('span', 'report-name', copy.label), el('span', 'report-detail', `${formatWhen(new Date(copy.at).toISOString())}, ${routes}`));
      const bring = el('button', 'btn btn-small btn-primary', 'Restore');
      bring.type = 'button';
      bring.addEventListener('click', () => {
        try {
          chosen = { one, work: read(copy.text) };
        } catch (err) {
          words.append(el('span', 'report-warning', `This copy can\u2019t be restored. ${err.message}`));
          bring.disabled = true;
          return;
        }
        close.click();
      });
      const drop = el('button', 'btn btn-small', 'Delete');
      drop.type = 'button';
      drop.addEventListener('click', async () => {
        if (!drop.dataset.armed) {
          drop.dataset.armed = 'yes';
          drop.textContent = 'Click again to delete';
          drop.classList.add('btn-danger');
          return;
        }
        await remove([copy.id]).catch(tell);
        item.remove();
        if (!list.children.length) close.click();
      });
      const buttons = el('div', 'recovery-buttons');
      buttons.append(bring, drop);
      item.append(words, buttons);
      list.append(item);
    }
    await dialogs.alert({
      title: 'Unsaved work found', message: 'It was not saved when its page was closed. It is kept in this browser only.',
      content: list, okLabel: 'Not now', wide: true, setup: (button) => { close = button; },
    });
    return chosen;
  }

  async function offer() {
    if (!supported) return;
    let left;
    try {
      left = await prune();
    } catch (err) {
      // Nothing to offer; the message waits until there is work that would need a copy.
      console.warn(err);
      return;
    }
    if (!left.length) return;
    try {
      const chosen = await choose(left);
      if (chosen) await bringBack(chosen.one, chosen.work);
    } finally {
      for (const one of left) one.release();
    }
  }

  return {
    changed,
    /** Offers the copies left behind. Resolves when that is over. */
    offer: () => offer().catch((err) => {
      console.error(err);
      toast.error('The unsaved work could not be restored. It is still kept.');
    }),
  };
}

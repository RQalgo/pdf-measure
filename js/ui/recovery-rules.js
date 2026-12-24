// The rules of the recovery copy (ui/recovery.js): names, when to write, which copies go. Pure: no browser needed.

/** A copy is written this long after the last change, and at the latest this long after the first one not yet written. */
export const WAIT_MS = 2000;
export const MOST_MS = 10_000;
/** A copy that could not be written or deleted is tried again after this long. */
export const RETRY_MS = 10_000;
/** A page gives up offering copies when the browser takes longer than this to look for them. */
export const LOOK_MS = 3000;
/** Copies older than this are deleted, and no more than this many are kept for each page. */
export const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
export const KEEP_COUNT = 10;

/** The database of the copies. It holds the folder, so the stable and the dev version never share one. */
export const databaseName = (pageUrl) => `pdf-measure recovery ${new URL('.', pageUrl).pathname}`;

/** The Web Lock that a page holds while the copy with this id is its own. */
export const lockName = (database, id) => `${database} ${id}`;

/**
 * The copies to delete: of those no open page holds, the ones older than 30 days, then the oldest until 10 are left.
 * @param {{ id: string, at: number }[]} copies all of one page kind
 * @param {Set<string>} open ids of the copies that open pages hold
 * @returns {string[]} ids
 */
export function copiesToDelete(copies, open, now) {
  const closed = copies.filter((c) => !open.has(c.id)).sort((a, b) => a.at - b.at);
  const old = closed.filter((c) => now - c.at > KEEP_MS);
  const over = copies.length - old.length - KEEP_COUNT;
  return [...old, ...closed.slice(old.length, old.length + Math.max(0, over))].map((c) => c.id);
}

/**
 * Calls `write` 2 s after the last `touch`, at the latest 10 s after the first one since the last write. While `held()` is
 * true (a mouse button is down) a write that is due waits for `release()`.
 * @param {() => void} write
 * @param {{ now?: () => number, set?: (run: () => void, ms: number) => any, clear?: (timer: any) => void, held?: () => boolean }} [clock]
 */
export function createSchedule(write, { now = Date.now, set = (run, ms) => setTimeout(run, ms), clear = (t) => clearTimeout(t), held = () => false } = {}) {
  let timer = null;
  let since = null;
  /** A write is due and waits for the release. */
  let waiting = false;
  function cancel() {
    if (timer !== null) clear(timer);
    timer = null;
    since = null;
    waiting = false;
  }
  function run() {
    cancel();
    write();
  }
  function due() {
    if (!held()) return run();
    timer = null;
    waiting = true;
  }
  return {
    touch() {
      since ??= now();
      if (timer !== null) clear(timer);
      timer = set(due, Math.max(0, Math.min(WAIT_MS, since + MOST_MS - now())));
    },
    /** Writes again in 10 s, unless a write is on its way already. */
    retry() {
      if (timer === null && !waiting) timer = set(due, RETRY_MS);
    },
    cancel,
    release() {
      if (waiting) run();
    },
    /** Writes at once what is waiting to be written, held or not. */
    flush() {
      if (timer !== null || waiting) run();
    },
  };
}

const cut = (name, most) => (name.length > most ? `${name.slice(0, most - 1)}\u2026` : name);

/** PDF names for one line: the first two, shortened, and how many more. */
export function shortNames(names) {
  const shown = names.slice(0, 2).map((n) => cut(n, 32)).join(', ');
  return names.length > 2 ? `${shown} and ${names.length - 2} more` : shown;
}

// Frees the parsed drawing of files the user has left, when it is big.
//
// PDF.js keeps the parsed drawing of every page it has shown until the page is cleaned up. On a dense sheet that is
// hundreds of megabytes (about 800 MB for 300,000 paths), on an ordinary plan a few. So when the user moves to another
// file, a dense page is released first and the next page is parsed after that: two dense pages are never held, or parsed,
// at the same time. A light page is kept, so flipping back to it is quick.

/** Pages with at least this many drawing operations count as dense (about 50 MB parsed). */
export const DENSE_OPERATORS = 20000;

/** True when the page's drawing is big, or its size is not known yet (a page still being drawn counts as big). */
export function isDense(page) {
  const operators = page?.recordedBBoxes?.length;
  return !(operators < DENSE_OPERATORS);
}

/**
 * @param {{ getPdf: (docId: string) => ({ cleanup: () => Promise<void> } | undefined),
 *           wait?: (ms: number) => Promise<void> }} deps
 */
export function createReleaser({ getPdf, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  /** The last page shown from each file. @type {Map<string, any>} */
  const shown = new Map();
  return {
    /** Records that `page` of file `docId` is now on screen. */
    shown(docId, page) {
      shown.set(docId, page);
    },
    forget(docId) {
      shown.delete(docId);
    },
    /**
     * Cleans up every other file whose last page is dense, one after the other, and resolves when that is done.
     * PDF.js refuses while a page is still being drawn, so a refused cleanup is tried again a few times.
     */
    async releaseOthers(docId) {
      for (const [id, page] of [...shown]) {
        if (id === docId || !isDense(page)) continue;
        shown.delete(id);
        for (let tries = 0; tries < 4; tries++) {
          const pdf = getPdf(id);
          if (!pdf) break;
          try {
            await pdf.cleanup();
            break;
          } catch {
            await wait(100);
          }
        }
      }
    },
  };
}

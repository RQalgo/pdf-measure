// Opening files: sorts a batch by name, shows progress, asks for passwords, skips files that cannot be opened
// and reports them in one message, and switches to a tab instead of opening the same file twice.

import { createDoc } from '../core/model.js';
import { sha256Hex } from '../core/sha256.js';
import { hasPdfHeader, openPdf, PdfOpenError } from '../pdf/loader.js';
import { alreadyOpenSummary, failureSummary, reasonFor } from './open-summary.js';
import { naturalCompare } from './names.js';

const SHOW_PROGRESS_AFTER_MS = 250;

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           dialogs: ReturnType<typeof import('./dialogs.js').createDialogs>,
 *           progress: HTMLElement,
 *           isBusy: () => boolean,
 *           addPdf: (docId: string, pdf: any, password?: string) => void }} deps
 *   `isBusy()` is true while the user is in the middle of something a change of file would cut short (a route, picking points).
 *   `addPdf(docId, pdf, password)` receives each opened PDF.js document before its tab is added. `password` is the one the
 *   user typed for a protected file (undefined otherwise); the caller may keep it in memory while the file is open.
 */
export function createOpener({ store, toast, dialogs, progress, isBusy, addPdf }) {
  let queue = Promise.resolve();
  let waiting = 0; // calls of openFiles not finished yet

  /** Reads and opens one file. Returns { docId } (new or already open), { failure } or { skipped }. */
  async function openOne(file) {
    const name = file.name;
    // A file not named .pdf may still be one; look at its first bytes before reading all of it.
    if (!/\.pdf$/i.test(name) && !hasPdfHeader(new Uint8Array(await file.slice(0, 1024).arrayBuffer()))) {
      return fail(name, 'not-pdf', `“${name}” is not a PDF file. Choose a file that ends in .pdf.`);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());

    // The same file again (same size, then same content): show its tab. Checking before parsing saves the wait.
    const sameSize = store.project.documents.filter((d) => d.byteLength === bytes.length);
    if (sameSize.length) {
      const hash = await sha256Hex(bytes);
      const twin = sameSize.find((d) => d.fingerprint === hash);
      if (twin) return { docId: twin.id, twin: { name, openAs: twin.name } };
    }

    let password;
    let opened;
    for (;;) {
      try {
        opened = await openPdf(bytes, name, { password });
        break;
      } catch (err) {
        if (!(err instanceof PdfOpenError)) throw err;
        if (err.code !== 'password') return fail(name, err.code, err.message);
        const answer = await dialogs.prompt({
          title: 'Password needed',
          message: err.wrongPassword ? `${err.message} Try again.` : err.message,
          fields: [{ name: 'password', label: 'Password', type: 'password' }],
          okLabel: 'Open',
        });
        if (!answer) return fail(name, 'password', `“${name}” needs a password and was not opened.`);
        password = answer.password;
      }
    }

    const doc = createDoc({ name, byteLength: opened.byteLength, fingerprint: opened.fingerprint, pageSizes: opened.pageSizes });
    addPdf(doc.id, opened.pdf, password);
    store.addDocument(doc);
    return { docId: doc.id };
  }

  const fail = (name, code, message) => ({ failure: { name, reason: reasonFor(code), message } });

  async function run(files) {
    const batch = [...files].sort((a, b) => naturalCompare(a.name, b.name));
    const failures = [];
    const twins = [];
    let first = null;
    const startedOn = { docId: store.activeDocId, page: store.activePageIndex };
    const timer = setTimeout(() => { progress.hidden = false; }, SHOW_PROGRESS_AFTER_MS);
    try {
      for (const [i, file] of batch.entries()) {
        progress.textContent = batch.length > 1 ? `Opening ${i + 1} of ${batch.length}…` : 'Opening…';
        let result;
        try {
          result = await openOne(file);
        } catch (err) {
          console.error(err);
          result = fail(file.name, 'other', `“${file.name}” could not be opened. Try again, or try another file.`);
        }
        if (result.failure) failures.push(result.failure);
        else {
          first ??= result.docId;
          if (result.twin) twins.push(result.twin);
        }
      }
    } finally {
      clearTimeout(timer);
      progress.hidden = true;
    }
    // Show the first new file only if the user is where they were when the batch started: files that take a while to load
    // must not pull them away from another tab, or end a route they are tracing. With nothing open at the start, the
    // first file to open became active by itself.
    const stayedPut = startedOn.docId !== null && store.activeDocId === startedOn.docId && store.activePageIndex === startedOn.page;
    if (first && store.getDoc(first) && stayedPut && !isBusy()) store.setActive(first);
    if (twins.length) toast.info(alreadyOpenSummary(twins), { keep: true });
    if (failures.length) toast.error(failureSummary(failures));
  }

  return {
    /** Opens the files one after the other, after any earlier call. Never rejects. */
    openFiles(files) {
      waiting += 1;
      queue = queue.then(() => run(files)).catch((err) => console.error(err)).finally(() => { waiting -= 1; });
      return queue;
    },
    /** The promise of the latest `openFiles` call, so callers can wait for it to settle. */
    pending: () => queue,
    /** True while files are being opened. */
    isOpening: () => waiting > 0,
  };
}

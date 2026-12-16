// A short-lived second copy of a document, used only to read the lines of one page.
//
// Reading a page's operator list on the document the viewer shows would keep that list (all of the drawing's
// paths, tens of megabytes on a dense sheet) in the viewer's page until the page is cleaned up, and cleaning it up
// would also throw away what the viewer draws from. So the lines are read from a separate PDF.js document, built
// from the same bytes with its own worker, and that document is destroyed as soon as the lines are out. Cancelling
// destroys it at once, which also stops the parsing in its worker.

import * as pdfjs from '../../vendor/pdfjs/pdf.min.mjs';
import { PDFJS_ASSETS } from './loader.js';

const abortError = () => new DOMException('Reading lines was cancelled', 'AbortError');

/**
 * Opens page `pageIndex` (0-based) of the document behind `pdf` in a second PDF.js document.
 * @param {import('pdfjs-dist').PDFDocumentProxy} pdf the document the viewer shows
 * @param {number} pageIndex
 * @param {AbortSignal} [signal] aborting destroys the second document at once
 * @param {string} [password] the password of a protected file, handed to PDF.js and not kept here
 * @returns {Promise<{ page: import('pdfjs-dist').PDFPageProxy, optionalContent: Promise<any>, close: () => void }>}
 *   `close` destroys the second document (call it when the lines have been read)
 */
export async function openLinesReader(pdf, pageIndex, signal, password) {
  if (signal && signal.aborted) throw abortError();
  const data = await pdf.getData();
  if (signal && signal.aborted) throw abortError();
  // Its own worker, silent: stopping a parse half way makes PDF.js warn that the task was terminated, which is not news.
  // No font faces: the text is not drawn here, and the viewer already holds the fonts it needs.
  const worker = new pdfjs.PDFWorker({ verbosity: pdfjs.VerbosityLevel.ERRORS });
  const task = pdfjs.getDocument({ data, worker, password, ...PDFJS_ASSETS, disableFontFace: true });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    task.destroy().catch(() => {});
    worker.destroy(); // a worker handed to getDocument is not ours to forget: the task does not stop it
  };
  if (signal) signal.addEventListener('abort', close, { once: true });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(pageIndex + 1);
    return { page, optionalContent: doc.getOptionalContentConfig(), close };
  } catch (err) {
    close();
    if (signal && signal.aborted) throw abortError();
    throw err;
  }
}

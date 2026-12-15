// Opens PDF bytes with PDF.js and fingerprints them.
// Page space (docs/ARCHITECTURE.md): the size of each page is `page.getViewport({ scale: 1 })`, which
// already includes the page's own rotation, its crop box and UserUnit, and puts the origin at the
// top left of the page as displayed.

import * as pdfjs from '../../vendor/pdfjs/pdf.min.mjs';
import { sha256Hex } from '../core/sha256.js';

const vendor = (path) => new URL(`../../vendor/pdfjs/${path}`, import.meta.url).href;

pdfjs.GlobalWorkerOptions.workerSrc = vendor('pdf.worker.min.mjs');

// Everything PDF.js reads at run time, from our own copy (no CDN):
// cMapUrl (character maps for CJK fonts), standardFontDataUrl (substitutes for the 14 standard fonts),
// wasmUrl (JBIG2, JPEG 2000 and colour-management decoders) and iccUrl (CMYK profile).
export const PDFJS_ASSETS = {
  cMapUrl: vendor('cmaps/'),
  cMapPacked: true,
  standardFontDataUrl: vendor('standard_fonts/'),
  wasmUrl: vendor('wasm/'),
  iccUrl: vendor('iccs/'),
};

/**
 * Raised for files that cannot be opened. `code` is 'empty', 'not-pdf', 'password' or 'damaged'; the message is ready to show.
 * For 'password', `wrongPassword` tells a missing password from one that did not work.
 */
export class PdfOpenError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = 'PdfOpenError';
    this.code = code;
    this.wrongPassword = false;
  }
}

export function hasPdfHeader(bytes) {
  // The spec allows junk before the header, but only within the first 1024 bytes.
  const limit = Math.min(bytes.length - 4, 1024);
  for (let i = 0; i <= limit; i++) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) {
      return true;
    }
  }
  return false;
}

/**
 * @param {ArrayBuffer | Uint8Array} data the file contents
 * @param {string} [name] file name, used in error messages
 * @param {{ password?: string }} [options] the password of a protected file; it is passed on to PDF.js and not kept here
 * @returns {Promise<{ pdf: import('pdfjs-dist').PDFDocumentProxy, fingerprint: string, byteLength: number,
 *                     pageCount: number, pageSizes: { width: number, height: number }[] }>}
 * @throws {PdfOpenError}
 */
export async function openPdf(data, name = 'This file', { password } = {}) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const label = `“${name}”`;
  if (bytes.length === 0) throw new PdfOpenError('empty', `${label} is empty. Choose a PDF file.`);
  if (!hasPdfHeader(bytes)) throw new PdfOpenError('not-pdf', `${label} is not a PDF file. Choose a file that ends in .pdf.`);

  const fingerprint = await sha256Hex(bytes);
  // PDF.js hands its data to a worker, which empties the buffer, so give it a copy.
  const task = pdfjs.getDocument({ data: bytes.slice(), password, ...PDFJS_ASSETS });
  let pdf;
  try {
    pdf = await task.promise;
    const pageSizes = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const { width, height } = page.getViewport({ scale: 1 });
      page.cleanup();
      pageSizes.push({ width, height });
    }
    return { pdf, fingerprint, byteLength: bytes.length, pageCount: pdf.numPages, pageSizes };
  } catch (err) {
    task.destroy().catch(() => {});
    if (err && err.name === 'PasswordException') {
      const wrong = err.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD;
      const error = new PdfOpenError(
        'password',
        wrong ? `The password for ${label} did not work.` : `${label} is password-protected. Enter its password to open it.`,
        { cause: err },
      );
      error.wrongPassword = wrong;
      throw error;
    }
    throw new PdfOpenError(
      'damaged',
      `${label} could not be read. It may be damaged. Try opening it in another PDF program and saving a copy.`,
      { cause: err },
    );
  }
}

/** Frees a document opened with `openPdf`: stops its worker and releases its memory. */
export function closePdf(pdf) {
  return pdf.loadingTask.destroy();
}

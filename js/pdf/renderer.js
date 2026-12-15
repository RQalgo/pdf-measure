// Basic page renderer: draws a whole page into one canvas. Task 2 replaces this with tiled,
// cancellable, sharp rendering; the page-space rule stays the same.
//
// `scale` is CSS pixels per page point, as in the viewport. The PDF.js viewport at that scale has the
// same origin and orientation as page space, so no extra transform is needed.

/**
 * @param {import('pdfjs-dist').PDFPageProxy} pdfPage
 * @param {HTMLCanvasElement} canvas
 * @param {{ scale: number, pixelRatio?: number }} opts
 * @returns {{ promise: Promise<void>, cancel: () => void }}
 */
export function renderPage(pdfPage, canvas, { scale, pixelRatio = 1 }) {
  const viewport = pdfPage.getViewport({ scale: scale * pixelRatio });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  canvas.style.width = `${viewport.width / pixelRatio}px`;
  canvas.style.height = `${viewport.height / pixelRatio}px`;
  const task = pdfPage.render({ canvas, canvasContext: canvas.getContext('2d'), viewport });
  return {
    promise: task.promise.catch((err) => {
      if (err && err.name === 'RenderingCancelledException') return;
      throw err;
    }),
    cancel: () => task.cancel(),
  };
}

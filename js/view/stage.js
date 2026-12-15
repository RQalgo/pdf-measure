// The stage: shows one page and forwards pointer input to the tools. Basic version: renders the whole
// page fitted. Task 2 replaces the rendering with sharp tiles and adds zoom and pan; the viewport,
// overlay and tool hand-off stay as they are.

import { renderPage } from '../pdf/renderer.js';

const RERENDER_DELAY_MS = 120;

/**
 * @param {{ el: HTMLElement, viewport: ReturnType<typeof import('./viewport.js').createViewport>,
 *           overlay: ReturnType<typeof import('./overlay.js').createOverlay>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager> }} deps
 */
export function createStage({ el, viewport, overlay, tools }) {
  const paper = el.querySelector('.paper');
  const canvas = /** @type {HTMLCanvasElement} */ (paper.querySelector('canvas'));
  const pixelRatio = () => window.devicePixelRatio || 1;

  let pdfPage = null;
  let render = null; // { promise, cancel, scale }
  let timer = 0;
  let settled = Promise.resolve();

  function position() {
    if (!pdfPage) return;
    const k = render ? viewport.scale / render.scale : 1;
    paper.style.transform = `translate(${viewport.tx}px, ${viewport.ty}px) scale(${k})`;
  }

  function draw() {
    if (!pdfPage) return;
    if (render) render.cancel();
    const scale = viewport.scale;
    const task = renderPage(pdfPage, canvas, { scale, pixelRatio: pixelRatio() });
    render = { ...task, scale };
    const mine = render;
    settled = task.promise.then(() => {
      if (render === mine) position();
    });
    position();
  }

  function measure() {
    const r = el.getBoundingClientRect();
    viewport.setStageSize(r.width, r.height);
    overlay.resize(r.width, r.height);
  }

  new ResizeObserver(measure).observe(el);
  viewport.on('change', () => {
    position();
    clearTimeout(timer);
    if (pdfPage && render && Math.abs(viewport.scale / render.scale - 1) > 0.005) {
      timer = setTimeout(draw, RERENDER_DELAY_MS);
    }
  });

  // Pointer input goes to the tools in stage coordinates (CSS pixels from the stage's top-left).
  const screenOf = (ev) => {
    const r = el.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };
  el.addEventListener('pointerdown', (ev) => {
    if (!pdfPage) return;
    el.setPointerCapture?.(ev.pointerId);
    tools.pointerDown(ev, screenOf(ev));
  });
  el.addEventListener('pointermove', (ev) => pdfPage && tools.pointerMove(ev, screenOf(ev)));
  el.addEventListener('pointerup', (ev) => pdfPage && tools.pointerUp(ev, screenOf(ev)));
  el.addEventListener('pointercancel', (ev) => pdfPage && tools.pointerCancel(ev, screenOf(ev)));
  el.addEventListener('dblclick', (ev) => pdfPage && tools.doubleClick(ev, screenOf(ev)));

  const stage = {
    el,
    canvas,

    /** Shows a page, fitted. `size` is its size in page space. Passing null clears the stage. */
    showPage(page, size) {
      clearTimeout(timer);
      if (render) render.cancel();
      render = null;
      pdfPage = page;
      el.classList.toggle('has-page', !!page);
      if (!page) {
        canvas.width = canvas.height = 0;
        settled = Promise.resolve();
        return settled;
      }
      measure();
      viewport.setPage(size.width, size.height);
      draw();
      return settled;
    },

    /** Resolves when the picture on screen matches the current view. */
    whenIdle() {
      return settled;
    },
  };
  return stage;
}

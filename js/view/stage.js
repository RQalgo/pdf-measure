// The stage: shows one page, moves and zooms it, and forwards pointer input to the tools.
//
// Two pictures sit under the overlay:
//   base    the whole page at a moderate resolution. Always there, so a fast pan never shows blank paper.
//   detail  the view plus a margin, drawn sharp at the current zoom, on whole device pixels.
// While the user moves, both are only moved and stretched with CSS. About 120 ms after the last movement
// a new detail is drawn into an off-screen canvas and swapped in when it is complete. Moving inside the
// detail's margin needs no redraw. Nothing here waits for PDF.js.

import { isDense } from '../pdf/release.js';
import { renderPage } from '../pdf/renderer.js';
import { isTypingTarget } from '../tools/manager.js';
import { baseSize, chooseDetailRegion, detailServes } from './regions.js';
import { wheelFactor } from './wheel.js';

const SETTLE_MS = 120; // quiet time before a sharp picture is drawn
const BUSY_DELAY_MS = 250; // "Drawing…" only shows for renders that take longer than this
const ZOOM_STEP = 1.25; // zoom buttons and keys
const ZOOM_EASE_MS = 70; // how quickly an animated zoom closes on its target
const BASE_CACHE_SIZE = 6; // whole-page pictures kept for pages the user may come back to
const PAGES_KEPT = 3; // pages whose parsed drawing stays in memory: the one shown and the last two
const CULL = true; // skip operations that cannot touch the sharp picture (see pdf/renderer.js)

/**
 * @param {{ el: HTMLElement, viewport: ReturnType<typeof import('./viewport.js').createViewport>,
 *           overlay: ReturnType<typeof import('./overlay.js').createOverlay>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           controls?: HTMLElement | null, busy?: HTMLElement | null, progress?: HTMLElement | null,
 *           onError?: (err: Error) => void }} deps
 *   controls: element holding #btn-zoom-in, #btn-zoom-out and #btn-zoom-fit.
 *   busy, progress: shown while a picture is being drawn.
 */
export function createStage({ el, viewport, overlay, tools, controls = null, busy = null, progress = null, onError = (err) => console.error(err) }) {
  const paper = el.querySelector('.paper');
  let baseCanvas = /** @type {HTMLCanvasElement} */ (paper.querySelector('canvas'));
  const pixelRatio = () => window.devicePixelRatio || 1;

  let pdfPage = null;
  let pageW = 0;
  let pageH = 0;
  let viewKey = null;
  let generation = 0; // changes with every page shown; stale results are dropped
  let baseReady = false;
  let failed = false;
  let baseJob = null; // { task }
  let detailJob = null; // { task, layer }
  let detail = null; // the sharp picture on screen: { canvas, rect, scale, pixelRatio, view }
  let timer = 0;
  let anim = null; // zoom animation: { target, anchor, last, frame }
  let spaceDown = false;
  let panning = null; // { id, x, y }
  let busyTimer = 0;
  let idleWaiters = [];
  let pointerOver = false; // the mouse is over the stage (Space only pans then)
  let ignoreRelease = null; // pointer whose pan was cut short by losing focus; its release is not the tools' business
  let origin = { x: 0, y: 0 }; // the stage's corner on the screen, CSS pixels
  const views = new Map(); // remembered view per page key
  const baseCache = new Map(); // page key (or the page itself, when shown without a key) -> whole-page canvas, least recently used first
  let recent = []; // pages shown lately, newest first: { key, page }

  const timings = { shownAt: 0, firstPicture: null, base: null, detail: null, baseRenders: 0, detailRenders: 0, cancelled: 0, history: [] };
  const now = () => performance.now();

  // ------------------------------------------------------------------ placing the pictures

  function viewState() {
    return { scale: viewport.scale, pixelRatio: pixelRatio(), visible: viewport.visibleRect(), pageW, pageH };
  }

  function placeDetail() {
    if (!detail) return;
    const s = viewport.scale;
    const pr = detail.pixelRatio;
    let left = detail.rect.x * s + viewport.tx;
    let top = detail.rect.y * s + viewport.ty;
    if (Math.abs(s / detail.scale - 1) < 1e-3) {
      // Same zoom: sit on a whole device pixel of the screen so the picture stays sharp while it is panned.
      left = Math.round((left + origin.x) * pr) / pr - origin.x;
      top = Math.round((top + origin.y) * pr) / pr - origin.y;
    }
    const sx = (detail.rect.width * s) / detail.canvas.width;
    const sy = (detail.rect.height * s) / detail.canvas.height;
    detail.canvas.style.transform = `translate(${left}px, ${top}px) scale(${sx}, ${sy})`;
  }

  function layout() {
    if (!pdfPage) return;
    const corner = el.getBoundingClientRect(); // read before writing, so it costs no extra layout
    origin = { x: corner.left, y: corner.top };
    const s = viewport.scale;
    paper.style.transform = `translate(${viewport.tx}px, ${viewport.ty}px)`;
    paper.style.width = `${pageW * s}px`;
    paper.style.height = `${pageH * s}px`;
    placeDetail();
  }

  // ------------------------------------------------------------------ drawing

  function record(kind, ms, extra) {
    const entry = { kind, ms: Math.round(ms), ...extra };
    timings[kind] = entry;
    timings.history.push(entry);
    if (timings.history.length > 200) timings.history.shift();
  }

  function setBusy() {
    const on = !!(baseJob || detailJob);
    if (!on) {
      clearTimeout(busyTimer);
      busyTimer = 0;
      if (busy) busy.hidden = true;
      if (progress) progress.hidden = true;
    } else if (!busyTimer && !(busy && !busy.hidden)) {
      busyTimer = setTimeout(() => {
        busyTimer = 0;
        if (busy) busy.hidden = false;
        if (progress) progress.hidden = false;
      }, BUSY_DELAY_MS);
    }
  }

  function isIdle() {
    return !timer && !baseJob && !detailJob && !anim;
  }

  function checkIdle() {
    setBusy();
    if (!isIdle()) return;
    const waiting = idleWaiters;
    idleWaiters = [];
    for (const resolve of waiting) resolve();
  }

  function fail(err) {
    failed = true;
    onError(err);
  }

  function showBase(canvas) {
    canvas.id = 'page-canvas';
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    paper.replaceChildren(canvas);
    baseCanvas = canvas;
    baseReady = true;
  }

  function cacheBase(id, canvas) {
    baseCache.delete(id);
    baseCache.set(id, canvas);
    while (baseCache.size > BASE_CACHE_SIZE) {
      const [oldest, canvasToFree] = baseCache.entries().next().value;
      baseCache.delete(oldest);
      canvasToFree.width = canvasToFree.height = 0;
    }
  }

  /** Lets PDF.js drop the parsed drawing of pages that were shown a while ago. Dense pages hold hundreds of MB. */
  function trimMemory(page, key) {
    recent = [{ key, page }, ...recent.filter((r) => r.page !== page)];
    for (const old of recent.splice(PAGES_KEPT)) {
      try {
        old.page.cleanup();
      } catch {
        // the document is already closed
      }
    }
  }

  /** Drops the parsed drawing of every dense page held; the pictures stay. False while something is being drawn. */
  function releaseDrawings() {
    if (!isIdle()) return false;
    for (const { page } of recent) {
      if (!isDense(page)) continue;
      try {
        page.cleanup();
      } catch {
        // the document is already closed
      }
    }
    return true;
  }

  function startBase() {
    const id = viewKey || pdfPage;
    const cached = baseCache.get(id);
    if (cached) {
      cacheBase(id, cached);
      showBase(cached);
      timings.firstPicture = Math.round(now() - timings.shownAt);
      return;
    }
    const mine = generation;
    const page = pdfPage;
    const canvas = document.createElement('canvas');
    const started = now();
    const size = baseSize(pageW, pageH);
    const task = renderPage(page, canvas, { scale: size.scale, background: '#fff', record: true });
    const job = { task };
    baseJob = job;
    timings.baseRenders += 1;
    task.promise.then((result) => {
      if (baseJob === job) baseJob = null;
      if (result.cancelled || mine !== generation) {
        timings.cancelled += 1;
        canvas.width = canvas.height = 0;
      } else {
        showBase(canvas);
        cacheBase(id, canvas);
        timings.firstPicture = Math.round(now() - timings.shownAt);
        record('base', now() - started, { width: canvas.width, height: canvas.height, culled: false });
        scheduleSettle();
      }
      checkIdle();
    }, (err) => {
      if (baseJob === job) baseJob = null;
      if (mine === generation) fail(err);
      checkIdle();
    });
    setBusy();
  }

  function startDetail() {
    if (!pdfPage || !baseReady || failed || detailJob) return;
    const s = viewport.scale;
    const pr = pixelRatio();
    const region = chooseDetailRegion({
      stageW: viewport.stageWidth, stageH: viewport.stageHeight, tx: viewport.tx, ty: viewport.ty,
      scale: s, pixelRatio: pr, pageW, pageH, originX: origin.x * pr, originY: origin.y * pr,
    });
    if (!region) return;
    const mine = generation;
    const canvas = document.createElement('canvas');
    const layer = {
      canvas, rect: region.rect, scale: s, pixelRatio: pr, view: [s, viewport.tx, viewport.ty, viewport.stageWidth, viewport.stageHeight],
    };
    const started = now();
    const task = renderPage(pdfPage, canvas, {
      scale: s * region.density,
      pixelRatio: pr,
      origin: { x: (region.x0 - viewport.tx * pr) * region.density, y: (region.y0 - viewport.ty * pr) * region.density },
      size: { width: region.width, height: region.height },
      background: '#fff',
      cull: CULL,
    });
    const job = { task, layer };
    detailJob = job;
    timings.detailRenders += 1;
    task.promise.then((result) => {
      if (detailJob === job) detailJob = null;
      if (result.cancelled || mine !== generation) {
        timings.cancelled += 1;
        canvas.width = canvas.height = 0;
      } else {
        // The picture is complete: put it above the old one, then drop the old one. No flash, no gap.
        const old = detail;
        canvas.className = 'detail';
        canvas.style.transformOrigin = '0 0';
        el.insertBefore(canvas, old ? old.canvas.nextSibling : overlay.root);
        detail = layer;
        placeDetail();
        if (old) {
          old.canvas.remove();
          old.canvas.width = old.canvas.height = 0;
        }
        record('detail', now() - started, { width: canvas.width, height: canvas.height, culled: result.culled, density: region.density });
        scheduleSettle();
      }
      checkIdle();
    }, (err) => {
      if (detailJob === job) detailJob = null;
      if (mine === generation) fail(err);
      checkIdle();
    });
    setBusy();
  }

  function cancelDetail() {
    if (!detailJob) return;
    detailJob.task.cancel();
    detailJob = null;
  }

  /** The picture on screen is still right: drawn for this very view, or still covering it. */
  function servedBy(layer) {
    if (!layer) return false;
    const [s, tx, ty, w, h] = layer.view;
    if (s === viewport.scale && tx === viewport.tx && ty === viewport.ty && w === viewport.stageWidth && h === viewport.stageHeight
      && layer.pixelRatio === pixelRatio()) return true;
    return detailServes(layer, viewState());
  }

  /** Called whenever the view or a picture changed: decides whether a sharp picture is due. */
  function scheduleSettle() {
    clearTimeout(timer);
    timer = 0;
    if (!pdfPage || failed) return checkIdle();
    if (detailJob && !servedBy(detailJob.layer)) cancelDetail();
    if (!detailJob && baseReady && !servedBy(detail)) {
      timer = setTimeout(() => {
        timer = 0;
        startDetail();
        checkIdle();
      }, SETTLE_MS);
    }
    return checkIdle();
  }

  // ------------------------------------------------------------------ zoom

  function zoomBy(factor, anchor = { x: viewport.stageWidth / 2, y: viewport.stageHeight / 2 }, animate = true) {
    if (!pdfPage) return;
    if (!animate) {
      viewport.zoomAt(anchor, factor);
      return;
    }
    const s = viewport.scale;
    if (!anim) anim = { target: 1, anchor, last: now(), frame: 0 };
    anim.anchor = anchor;
    anim.target = Math.min(Math.max(s * anim.target * factor, viewport.minScale), viewport.maxScale) / s;
    if (!anim.frame) anim.frame = requestAnimationFrame(stepZoom);
  }

  function stepZoom(t) {
    if (!anim) return;
    const dt = Math.min(Math.max(t - anim.last, 1), 50);
    anim.last = t;
    const left = Math.abs(Math.log(anim.target)) < 0.0005;
    const f = left ? anim.target : anim.target ** (1 - Math.exp(-dt / ZOOM_EASE_MS));
    const moved = viewport.zoomAt(anim.anchor, f);
    anim.target /= f;
    if (!moved || left) {
      anim = null;
      scheduleSettle();
      return;
    }
    anim.frame = requestAnimationFrame(stepZoom);
  }

  function stopZoom() {
    if (!anim) return;
    cancelAnimationFrame(anim.frame);
    anim = null;
  }

  function fit() {
    if (!pdfPage) return;
    stopZoom();
    viewport.fit();
    scheduleSettle();
  }

  controls?.querySelector('#btn-zoom-in')?.addEventListener('click', () => zoomBy(ZOOM_STEP));
  controls?.querySelector('#btn-zoom-out')?.addEventListener('click', () => zoomBy(1 / ZOOM_STEP));
  controls?.querySelector('#btn-zoom-fit')?.addEventListener('click', fit);
  // Fit the page is 0, as in most viewers, and Home. Not in the help.
  for (const key of ['0', 'home']) tools.addShortcut(key, fit);

  el.addEventListener('wheel', (ev) => {
    ev.preventDefault(); // never scroll, and never let Ctrl+wheel zoom the browser page
    if (!pdfPage) return;
    const r = el.getBoundingClientRect();
    zoomBy(wheelFactor(ev), { x: ev.clientX - r.left, y: ev.clientY - r.top });
  }, { passive: false });

  // ------------------------------------------------------------------ panning and pointer input

  function updateCursor() {
    el.classList.toggle('pan-ready', !!pdfPage && (spaceDown || !tools.active));
    el.classList.toggle('panning', !!panning);
  }
  tools.on('change', () => {
    el.style.cursor = (tools.active && tools.active.cursor) || '';
    updateCursor();
  });

  const screenOf = (ev) => {
    const r = el.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };

  const onControls = (ev) => !!ev.target.closest?.('.zoom-controls, .live');

  function endPan(ev, { cut = false } = {}) {
    if (!panning || (ev && ev.pointerId !== panning.id)) return;
    el.releasePointerCapture?.(panning.id);
    if (cut) ignoreRelease = panning.id;
    panning = null;
    updateCursor();
  }

  el.addEventListener('pointerdown', (ev) => {
    if (!pdfPage || onControls(ev)) return;
    if (ev.button === 1 || (ev.button === 0 && (spaceDown || !tools.active))) {
      ev.preventDefault();
      el.setPointerCapture?.(ev.pointerId);
      panning = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
      updateCursor();
      return;
    }
    el.setPointerCapture?.(ev.pointerId);
    tools.pointerDown(ev, screenOf(ev));
  });
  el.addEventListener('pointermove', (ev) => {
    if (!pdfPage || (!panning && onControls(ev))) return;
    if (panning) {
      if (ev.pointerId !== panning.id) return;
      const dx = ev.clientX - panning.x;
      const dy = ev.clientY - panning.y;
      panning.x = ev.clientX;
      panning.y = ev.clientY;
      viewport.panBy(dx, dy);
      scheduleSettle();
      return;
    }
    tools.pointerMove(ev, screenOf(ev));
  });
  el.addEventListener('pointerup', (ev) => {
    if (ev.pointerId === ignoreRelease) {
      ignoreRelease = null;
      return;
    }
    if (!pdfPage || (!panning && onControls(ev))) return;
    if (panning) endPan(ev);
    else tools.pointerUp(ev, screenOf(ev));
  });
  el.addEventListener('pointercancel', (ev) => {
    if (ev.pointerId === ignoreRelease) ignoreRelease = null;
    if (!pdfPage) return;
    if (panning) endPan(ev);
    else tools.pointerCancel(ev, screenOf(ev));
  });
  el.addEventListener('dblclick', (ev) => pdfPage && ev.button === 0 && !spaceDown && !onControls(ev) && tools.doubleClick(ev, screenOf(ev)));
  // Stop the browser's middle-click autoscroll and the context of a middle click.
  el.addEventListener('mousedown', (ev) => ev.button === 1 && ev.preventDefault());
  el.addEventListener('auxclick', (ev) => ev.button === 1 && ev.preventDefault());

  // Space pans while the mouse is over the stage, so then it must not scroll the page or press the button that
  // has focus. Anywhere else it keeps its usual job (checkboxes, buttons in panels).
  el.addEventListener('pointerenter', () => { pointerOver = true; });
  el.addEventListener('pointerleave', () => { pointerOver = false; });
  const spaceKey = (ev) => ev.key === ' ' && pdfPage && pointerOver && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !isTypingTarget(ev.target);
  document.addEventListener('keydown', (ev) => {
    if (!spaceKey(ev)) return;
    ev.preventDefault();
    if (!spaceDown) {
      spaceDown = true;
      updateCursor();
    }
  }, true);
  document.addEventListener('keyup', (ev) => {
    if (ev.key !== ' ') return;
    if (spaceKey(ev)) ev.preventDefault();
    spaceDown = false;
    updateCursor();
  }, true);
  window.addEventListener('blur', () => {
    spaceDown = false;
    endPan(null, { cut: true });
    updateCursor();
  });

  // ------------------------------------------------------------------ size and view changes

  function measure() {
    const r = el.getBoundingClientRect();
    origin = { x: r.left, y: r.top };
    viewport.setStageSize(r.width, r.height);
    overlay.resize(r.width, r.height);
  }
  new ResizeObserver(measure).observe(el);

  viewport.on('change', () => {
    layout();
    if (viewKey) views.set(viewKey, viewport.getView());
    if (failed) {
      // A new view is a new chance: try the pictures that failed again.
      failed = false;
      if (pdfPage && !baseReady && !baseJob) startBase();
    }
    scheduleSettle();
  });

  // Moving the window to a screen with another pixel ratio changes the density the picture should have.
  function watchPixelRatio() {
    const query = matchMedia(`(resolution: ${pixelRatio()}dppx)`);
    query.addEventListener('change', () => {
      watchPixelRatio();
      scheduleSettle();
    }, { once: true });
  }
  watchPixelRatio();

  // ------------------------------------------------------------------ public

  function clearPictures() {
    paper.replaceChildren();
    if (detail) {
      detail.canvas.remove();
      detail.canvas.width = detail.canvas.height = 0;
      detail = null;
    }
    baseReady = false;
  }

  /** Cancels everything in flight and detaches from the current page. */
  function stop() {
    stopZoom();
    clearTimeout(timer);
    timer = 0;
    cancelDetail();
    if (baseJob) {
      baseJob.task.cancel();
      baseJob = null;
    }
    generation += 1;
    viewKey = null;
    pdfPage = null;
    failed = false;
    endPan();
    spaceDown = false;
  }

  const stage = {
    el,
    /** The whole-page picture on screen (moderate resolution). */
    get canvas() { return baseCanvas; },
    /** The sharp picture on screen, or null while there is none. */
    get detailCanvas() { return detail ? detail.canvas : null; },
    /** Page-space rectangle the sharp picture shows, or null. */
    get detailRect() { return detail ? { ...detail.rect } : null; },
    /** What is kept for pages and documents: whole-page pictures, remembered views, pages whose drawing stays parsed. */
    get kept() { return { pictures: baseCache.size, views: views.size, pages: recent.length }; },
    /**
     * Counters and durations (ms) for tests: `firstPicture` (from showPage to the whole-page picture),
     * `base` and `detail` (the latest of each: ms, size, whether operations were skipped), renders started
     * and cancelled, and `history` of every finished picture.
     */
    get timings() { return timings; },

    /**
     * Shows a page, at the view remembered for `key` or else fitted. `size` is its size in page space.
     * Passing null clears the stage. Returns at once; `whenIdle()` waits for the pictures.
     */
    showPage(page, size, { key = null } = {}) {
      stop();
      pdfPage = page;
      clearPictures();
      el.classList.remove('held');
      el.classList.toggle('has-page', !!page);
      for (const b of controls ? controls.querySelectorAll('button') : []) b.disabled = !page;
      updateCursor();
      if (!page) {
        checkIdle();
        return;
      }
      pageW = size.width;
      pageH = size.height;
      timings.shownAt = now();
      timings.firstPicture = null;
      measure();
      const remembered = key ? views.get(key) : null;
      viewport.setPage(pageW, pageH);
      if (remembered) viewport.setView(remembered);
      viewKey = key;
      if (key) views.set(key, viewport.getView());
      trimMemory(page, key);
      layout();
      startBase();
      scheduleSettle();
    },

    /**
     * Stops drawing and input for the current page but leaves its pictures on screen, and hides the overlay,
     * until the next `showPage`. Used while the next page is being fetched, so a page switch does not flash blank.
     */
    hold() {
      if (!pdfPage) return;
      stop();
      el.classList.add('held');
      for (const b of controls ? controls.querySelectorAll('button') : []) b.disabled = true;
      updateCursor();
      checkIdle();
    },

    /**
     * Forgets everything kept for pages whose key starts with `prefix`, for example a closed document's id:
     * remembered views, whole-page pictures and the page handles.
     */
    forgetViews(prefix) {
      for (const key of [...views.keys()]) if (key.startsWith(prefix)) views.delete(key);
      for (const [key, canvas] of [...baseCache]) {
        if (typeof key === 'string' && key.startsWith(prefix)) {
          baseCache.delete(key);
          canvas.width = canvas.height = 0;
        }
      }
      recent = recent.filter((r) => !(typeof r.key === 'string' && r.key.startsWith(prefix)));
    },

    /** Zooms by `factor` around a stage point (the centre by default), smoothly. */
    zoomBy,
    fit,
    releaseDrawings,

    /** Resolves when nothing is moving or being drawn and the picture on screen matches the view. */
    whenIdle() {
      if (isIdle()) return Promise.resolve();
      return new Promise((resolve) => idleWaiters.push(resolve));
    },
  };
  return stage;
}

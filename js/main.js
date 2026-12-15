// Creates every module and wires them together. Keep this file short: behaviour lives in the modules.

import { createDoc } from './core/model.js';
import { createStore } from './core/store.js';
import { closePdf, openPdf, PdfOpenError } from './pdf/loader.js';
import { createSnap } from './snap/index.js';
import { openLinesReader } from './pdf/lines-reader.js';
import { createToolManager } from './tools/manager.js';
import { createScaleTool } from './tools/scale.js';
import { createFittingTool } from './tools/fitting.js';
import { createSelectTool } from './tools/select.js';
import { createTraceTool } from './tools/trace.js';
import { createDialogs } from './ui/dialogs.js';
import { setupFileOpen } from './ui/file-open.js';
import { createCarryOver } from './ui/carry-over.js';
import { createRoutesPanel } from './ui/routes-panel.js';
import { createSnapUi } from './ui/snap-ui.js';
import { createScaleActions } from './ui/scale-actions.js';
import { createScalePanel } from './ui/scale-panel.js';
import { createElbowMenu } from './ui/elbow-menu.js';
import { createStatus } from './ui/status.js';
import { createTabs } from './ui/tabs.js';
import { createToast } from './ui/toast.js';
import { createToolbar } from './ui/toolbar.js';
import { createTopbar } from './ui/topbar.js';
import { createFittingsLayer } from './view/fittings-layer.js';
import { createOverlay } from './view/overlay.js';
import { createRoutesLayer } from './view/routes-layer.js';
import { createScaleRefLayer } from './view/scale-ref-layer.js';
import { createStage } from './view/stage.js';
import { createViewport } from './view/viewport.js';

const $ = (id) => document.getElementById(id);

const store = createStore();
const viewport = createViewport();
const snap = createSnap();
const tools = createToolManager({ viewport, snap });
const toast = createToast($('toasts'));
const dialogs = createDialogs();
const overlay = createOverlay({ container: $('stage'), viewport });
const stage = createStage({
  el: $('stage'),
  viewport,
  overlay,
  tools,
  controls: $('zoom-controls'),
  busy: $('status-busy'),
  progress: $('stage-progress'),
  onError: (err) => {
    console.error(err);
    toast.error('The drawing could not be drawn. Try another zoom level, or reopen the file.');
  },
});
const status = createStatus({ store, viewport });
const routesLayer = createRoutesLayer({ store, viewport, overlay });
const scaleRefLayer = createScaleRefLayer({ store, viewport, overlay });
const fittingsLayer = createFittingsLayer({ store, viewport, overlay, routesLayer });

/** Open PDF.js documents by store document id. */
const pdfs = new Map();
let pending = Promise.resolve();

async function openFile(file) {
  try {
    const opened = await openPdf(new Uint8Array(await file.arrayBuffer()), file.name);
    const twin = store.project.documents.find((d) => d.fingerprint === opened.fingerprint);
    if (twin) {
      closePdf(opened.pdf);
      toast.info(`“${file.name}” is already open${twin.name === file.name ? '' : ` as “${twin.name}”`}.`);
      return twin.id;
    }
    const doc = createDoc({
      name: file.name,
      byteLength: opened.byteLength,
      fingerprint: opened.fingerprint,
      pageSizes: opened.pageSizes,
    });
    pdfs.set(doc.id, opened.pdf);
    store.addDocument(doc);
    return doc.id;
  } catch (err) {
    if (err instanceof PdfOpenError) toast.error(err.message);
    else {
      console.error(err);
      toast.error(`“${file.name}” could not be opened. Try again, or try another file.`);
    }
    return null;
  }
}

function openFiles(files) {
  pending = pending.then(async () => {
    const ids = [];
    for (const file of files) ids.push(await openFile(file));
    const first = ids.find(Boolean);
    if (first) store.setActive(first, 0);
  });
  pending = pending.catch((err) => console.error(err));
  return pending;
}

// Showing a page never waits for file loading or an older render: the stage is held at once (so tools
// get no input and overlays have nothing stale to sit on), then the new page is drawn over the old picture.
let showToken = 0;
let display = Promise.resolve();
let shownDocId = null; // the document the stage is showing or about to show
function showActive() {
  const token = ++showToken;
  snap.setPage(null, 0, null);
  const doc = store.activeDoc();
  if (!doc) {
    stage.showPage(null);
    shownDocId = null;
    display = Promise.resolve();
    return;
  }
  stage.hold();
  shownDocId = doc.id;
  const index = store.activePageIndex;
  display = (async () => {
    try {
      const page = await pdfs.get(doc.id).getPage(index + 1);
      if (token !== showToken) return;
      const data = doc.pages[index];
      stage.showPage(page, { width: data.width, height: data.height }, { key: `${doc.id}:${index}` });
      // Lines are read only after the pictures are on screen, so snapping never delays them.
      await stage.whenIdle().catch(() => {});
      if (token !== showToken) return;
      snap.setPage(doc.id, index, page, { open: (signal) => openLinesReader(pdfs.get(doc.id), index, signal) });
    } catch (err) {
      if (token !== showToken) return;
      console.error(err);
      toast.error(`Page ${index + 1} of \u201c${doc.name}\u201d could not be drawn. Try another page or file.`);
    }
  })();
}
store.on('active', showActive);
// Overlay layers draw from the store, so they redraw when its data, selection or active page change.
for (const event of ['page', 'selection', 'active']) store.on(event, () => overlay.invalidate());
// Free a document's PDF and worker as soon as it leaves the store, however it was removed.
store.on('documents', (e) => {
  if (e.type !== 'remove') return;
  // Stop drawing from a file that is about to be closed, if the stage is on it. When it is on another file
  // nothing is held: no new page is coming to un-hold it.
  if (e.docId === shownDocId) stage.hold();
  stage.forgetViews(`${e.docId}:`);
  snap.release(e.docId);
  closePdf(pdfs.get(e.docId));
  pdfs.delete(e.docId);
});

const { openPicker } = setupFileOpen({ input: $('file-input'), onFiles: openFiles });
$('btn-open-empty').addEventListener('click', openPicker);

async function closeDocument(docId) {
  const doc = store.getDoc(docId);
  const hasData = Object.values(doc.pages).some((p) => p.scales.length || p.routes.length || p.measures.length);
  const unfinished = tools.hasUnsavedWork(docId);
  if (hasData || unfinished) {
    const ok = await dialogs.confirm({
      title: `Close ${doc.name}?`,
      message: unfinished
        ? 'A route you are tracing is not finished, and it will be lost along with any scales, routes and measurements you have not saved.'
        : 'Its scales, routes and measurements will be lost unless you save them first.',
      okLabel: 'Close file',
      danger: true,
    });
    if (!ok) return;
  }
  store.removeDocument(docId);
}

const topbar = createTopbar({ store, tools, openPicker });
createToolbar({ container: $('toolcol'), tools });
createTabs({ container: $('tabs'), store, onClose: closeDocument });

const snapUi = createSnapUi({
  snap, tools, viewport, overlay, store, stageEl: $('stage'), toolColumn: $('toolcol'), statusBar: document.querySelector('.statusbar'),
});

const ctx = { store, viewport, overlay, snap, toast, dialogs, status, tools, routesLayer, fittingsLayer };
tools.setContext(ctx);
tools.register(createSelectTool());
tools.register(createTraceTool());
tools.register(createFittingTool());
const scaleActions = createScaleActions({ store, toast, dialogs, tools, snap });
tools.register(createScaleTool(scaleActions));
tools.use('select');
createRoutesPanel({ container: $('panel-routes'), store, viewport });
const carryOver = createCarryOver({ store, toast, actions: scaleActions });
createScalePanel({ container: $('panel-scale'), store, actions: scaleActions, carry: carryOver, refLayer: scaleRefLayer });
createElbowMenu({ stageEl: $('stage'), store, viewport, tools, routesLayer });

document.addEventListener('keydown', (ev) => tools.keyDown(ev));
window.addEventListener('beforeunload', (ev) => {
  if (store.dirty || tools.hasUnsavedWork()) ev.preventDefault();
});

// For tests and debugging in the browser console.
window.__app = {
  ...ctx,
  stage,
  topbar,
  snapUi,
  openFiles,
  /** How many PDF.js documents are still held open. */
  openPdfCount: () => pdfs.size,
  /** The PDF.js page proxy of the active document, for tests that render at their own scale. */
  pdfPage: (index = store.activePageIndex) => pdfs.get(store.activeDocId).getPage(index + 1),
  /** Resolves when opening files and drawing the current page have finished. */
  async whenIdle() {
    let seen;
    do {
      seen = [pending, display];
      await Promise.all(seen);
    } while (seen[0] !== pending || seen[1] !== display); // opening a file starts drawing it, so look again
    await stage.whenIdle().catch(() => {});
  },
};

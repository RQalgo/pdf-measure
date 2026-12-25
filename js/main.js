// Creates every module and wires them together. Keep this file short: behaviour lives in the modules.

import { createStore } from './core/store.js';
import { closePdf } from './pdf/loader.js';
import { releaseWhenAway } from './pdf/away.js';
import { createReleaser } from './pdf/release.js';
import { createSnap } from './snap/index.js';
import { openLinesReader } from './pdf/lines-reader.js';
import { createToolManager } from './tools/manager.js';
import { createScaleTool } from './tools/scale.js';
import { createFittingTool } from './tools/fitting.js';
import { createMeasureTool } from './tools/measure.js';
import { createMergeTool } from './tools/merge.js';
import { createSelectTool } from './tools/select.js';
import { createSplitTool } from './tools/split.js';
import { createTraceTool } from './tools/trace.js';
import { AUTO_TRACES, createAutoTraceTool } from './tools/auto-trace.js';
import { createAutoTrace } from './auto/index.js';
import { hasRecording, renderPage } from './pdf/renderer.js';
import { createAutoBar } from './ui/auto-bar.js';
import { createDialogs } from './ui/dialogs.js';
import { setupFileOpen } from './ui/file-open.js';
import { createCarryOver } from './ui/carry-over.js';
import { createMeasuresPanel } from './ui/measures-panel.js';
import { createPanelSections } from './ui/panel-sections.js';
import { createRouteDetails } from './ui/route-details.js';
import { createBreakdownDialog } from './ui/breakdown-dialog.js';
import { createRoutesPanel } from './ui/routes-panel.js';
import { createRouteOps } from './ui/route-ops.js';
import { createTotalsPanel } from './ui/totals-panel.js';
import { createSnapUi } from './ui/snap-ui.js';
import { createScaleActions } from './ui/scale-actions.js';
import { createSaveLoad } from './ui/save-load.js';
import { createRecovery } from './ui/recovery.js';
import { parse } from './core/project.js';
import { createScalePanel } from './ui/scale-panel.js';
import { createElbowMenu } from './ui/elbow-menu.js';
import { createOpener } from './ui/opener.js';
import { createPages } from './ui/pages.js';
import { createHelp } from './ui/help.js';
import { createIsometricButton } from './ui/isometric-button.js';
import { createStatus } from './ui/status.js';
import { createTabs } from './ui/tabs.js';
import { createToast } from './ui/toast.js';
import { createToolbar } from './ui/toolbar.js';
import { createTopbar } from './ui/topbar.js';
import { createFittingsLayer } from './view/fittings-layer.js';
import { createMeasuresLayer } from './view/measures-layer.js';
import { createOverlay } from './view/overlay.js';
import { createRoutesLayer } from './view/routes-layer.js';
import { createScaleRefLayer } from './view/scale-ref-layer.js';
import { createStage } from './view/stage.js';
import { createViewport } from './view/viewport.js';

const $ = (id) => document.getElementById(id);

const store = createStore();
const viewport = createViewport();
const snap = createSnap();
snap.setRoutes(() => store.activePage()?.routes ?? []);
const tools = createToolManager({ viewport, snap });
const toast = createToast($('toasts'));
const dialogs = createDialogs();
store.on('active', () => toast.sweep()); // messages are about the page or file that was in front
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
const status = createStatus({ element: $('status-hint'), store });
const routesLayer = createRoutesLayer({ store, viewport, overlay });
const scaleRefLayer = createScaleRefLayer({ store, viewport, overlay });
const fittingsLayer = createFittingsLayer({ store, viewport, overlay });
const measuresLayer = createMeasuresLayer({ store, viewport, overlay, routesLayer });

/** Open PDF.js documents by store document id. */
const pdfs = new Map();
/**
 * Passwords of protected files, by document id. Only the line reader needs them, because it opens its own copy of the
 * file. They live here, in memory, while the file is open: never saved, logged or put on `window.__app`.
 */
const passwords = new Map();
const releaser = createReleaser({ getPdf: (docId) => pdfs.get(docId) });
const opener = createOpener({
  store, toast, dialogs, progress: $('status-opening'),
  isBusy: () => !!tools.active?.ownsHistory?.() || tools.active?.id === 'scale' || tools.hasUnsavedWork(),
  addPdf: (docId, pdf, password) => {
    pdfs.set(docId, pdf);
    if (password !== undefined) passwords.set(docId, password);
  },
});
const { openFiles } = opener;

// Showing a page never waits for file loading or an older render: the stage is held at once (so tools
// get no input and overlays have nothing stale to sit on), then the new page is drawn over the old picture.
let showToken = 0;
let display = Promise.resolve();
let shownDocId = null; // the document the stage is showing or about to show
function showActive() {
  const token = ++showToken;
  const doc = store.activeDoc();
  // Until the page is drawn and its lines are read, the status says so rather than that there is nothing to snap to.
  if (doc) snap.pending();
  else snap.setPage(null, 0, null);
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
      // Dense drawings of the files the user has left are released before this page is parsed.
      await releaser.releaseOthers(doc.id);
      if (token !== showToken) return;
      const page = await pdfs.get(doc.id).getPage(index + 1);
      if (token !== showToken) return;
      const data = doc.pages[index];
      stage.showPage(page, { width: data.width, height: data.height }, { key: `${doc.id}:${index}` });
      releaser.shown(doc.id, page);
      // Lines are read only after the pictures are on screen, so snapping never delays them.
      await stage.whenIdle().catch(() => {});
      if (token !== showToken) return;
      snap.setPage(doc.id, index, page, { open: (signal) => openLines(doc.id, index, signal) });
    } catch (err) {
      if (token !== showToken) return;
      snap.setPage(null, 0, null);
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
  passwords.delete(e.docId);
  releaser.forget(e.docId);
});

/** Files from the picker or a drop: PDFs open as drawings, a .txt file is a save file and loads once the PDFs are open. */
async function handleFiles(files) {
  const saves = files.filter((f) => /\.txt$/i.test(f.name));
  const pdfFiles = files.filter((f) => !saves.includes(f));
  if (pdfFiles.length) await openFiles(pdfFiles);
  if (saves.length > 1) toast.info(`Only one save file can be loaded at a time. Loading \u201c${saves[0].name}\u201d.`, { keep: true });
  if (saves.length) await saveLoad.loadFile(saves[0]);
}
const { openPicker } = setupFileOpen({ input: $('file-input'), onFiles: handleFiles });
$('btn-open-empty').addEventListener('click', openPicker);

/** Closes files after asking once about any that have unsaved work (a route being traced counts). */
async function closeDocuments(docIds) {
  const risky = docIds.map((id) => store.getDoc(id)).filter((d) => d && (store.hasUnsavedChanges(d.id) || tools.hasUnsavedWork(d.id)));
  if (risky.length) {
    const unfinished = risky.some((d) => tools.hasUnsavedWork(d.id));
    const title = risky.length === 1 ? `Close ${risky[0].name}?` : `Close ${risky.length} files with unsaved work?`;
    const lost = risky.length === 1 ? 'Its' : 'Their';
    const ok = await dialogs.confirm({
      title,
      message: unfinished
        ? 'A route you are tracing is not finished, and it will be lost. Scales, routes and measurements you have not saved are kept for the next save, but will be lost if you leave this page without saving.'
        : `${lost} scales, routes and measurements are kept for the next save, but will be lost if you leave this page without saving.`,
      okLabel: risky.length === 1 ? 'Close file' : 'Close files',
      danger: unfinished, // only an unfinished route is really lost; the rest is kept for the next save
    });
    if (!ok) return;
  }
  // The file on screen goes last, so closing many does not draw each page that is about to be closed too.
  const order = [...docIds].sort((a, b) => (a === store.activeDocId) - (b === store.activeDocId));
  for (const id of order) {
    if (!store.getDoc(id)) continue;
    saveLoad.keepForLater(id); // its measurements stay in the next save file, and come back when the PDF is opened again
    store.removeDocument(id);
  }
}

const topbar = createTopbar({ store, tools, openPicker });
/** Made after save and load, which tell it of changes while they are being made. */
let recovery = null;
const saveLoad = createSaveLoad({
  store, toast, dialogs, tools, openPdfPicker: openPicker, onChange: () => recovery?.changed(),
  saveButton: $('btn-save'), waitingButton: $('status-waiting'), saveInput: $('save-input'),
});
recovery = createRecovery({
  kind: 'measure', toast, dialogs, unsaved: saveLoad.isDirty, snapshot: saveLoad.recoveryCopy, read: parse, restore: saveLoad.restore,
});
store.on('change', recovery.changed);
topbar.enableAction('save', { run: () => saveLoad.save(), title: 'Save measurements (Ctrl+S)' });
topbar.enableAction('load', { run: () => saveLoad.chooseSaveFile(), title: 'Load a save file' });
createToolbar({ container: $('topbar-tools'), tools });
createHelp({ button: $('btn-help'), dialogs, tools });
createIsometricButton({ button: $('btn-isometric'), store, toast, dialogs });
createTabs({ container: $('tabs'), store, tools, onClose: closeDocuments });

const snapUi = createSnapUi({
  snap, tools, viewport, overlay, store, stageEl: $('stage'), toolContainer: $('topbar-tools'), statusEl: $('status-snap'),
});

const ctx = { store, viewport, overlay, snap, toast, dialogs, status, tools, routesLayer, fittingsLayer, measuresLayer };
tools.setContext(ctx);
tools.register(createSelectTool());
tools.register(createTraceTool());
const openLines = (docId, pageIndex, signal) => openLinesReader(pdfs.get(docId), pageIndex, signal, passwords.get(docId));
const autoTrace = createAutoTrace({
  openLines,
  async drawTile(docId, pageIndex, { x, y, size, scale }) {
    const page = await pdfs.get(docId).getPage(pageIndex + 1);
    const canvas = document.createElement('canvas');
    const side = Math.round(size * scale);
    await renderPage(page, canvas, { scale, pixelRatio: 1, origin: { x: x * scale, y: y * scale }, size: { width: side, height: side }, cull: hasRecording(page) }).promise;
    return canvas.getContext('2d').getImageData(0, 0, side, side);
  },
});
store.on('active', () => autoTrace.release()); // it holds the lines of one page
const autoBar = createAutoBar({ stageEl: $('stage'), store, overlay, viewport });
for (const def of AUTO_TRACES) tools.register(createAutoTraceTool(def, { auto: autoTrace, bar: autoBar }));
tools.register(createFittingTool());
tools.register(createMeasureTool());
const routeOps = createRouteOps({ store, tools, toast });
tools.register(createSplitTool(routeOps));
tools.register(createMergeTool(routeOps));
const scaleActions = createScaleActions({ store, toast, tools, snap });
tools.register(createScaleTool(scaleActions));
tools.use('select');
const panelSections = createPanelSections($('panel'), { collapsed: ['panel-measurements'] });
const breakdown = createBreakdownDialog({ store, overlay, viewport, toast, actions: scaleActions });
createRoutesPanel({ container: $('panel-routes'), store, viewport, tools, toast, sections: panelSections, breakdown, whenShown: () => display });
createMeasuresPanel({ container: $('panel-measurements'), store, viewport, toast, sections: panelSections, tools });
createRouteDetails({ container: $('panel-details'), store, ops: routeOps, breakdown });
createTotalsPanel({ container: $('panel-totals'), store, toast, breakdown });
const carryOver = createCarryOver({ store, actions: scaleActions });
createScalePanel({ container: $('panel-scale'), store, actions: scaleActions, carry: carryOver, sections: panelSections, refLayer: scaleRefLayer });
createElbowMenu({ stageEl: $('stage'), store, viewport, tools, routesLayer, ops: routeOps });
createPages({ container: $('page-control'), store, tools, toast, status });

document.addEventListener('keydown', (ev) => tools.keyDown(ev));
window.addEventListener('beforeunload', (ev) => {
  if (saveLoad.isDirty() || tools.hasUnsavedWork()) ev.preventDefault();
});

// A tab out of sight for a while gives its dense drawings back, unless something is still being opened, read or drawn.
const away = releaseWhenAway({ release: () => !opener.isOpening() && snap.status !== 'loading' && stage.releaseDrawings() });

recovery.offer();

// For tests and debugging in the browser console.
window.__app = {
  ...ctx,
  away,
  stage,
  topbar,
  saveLoad,
  snapUi,
  routeOps,
  openFiles,
  /** How many PDF.js documents are still held open. */
  openPdfCount: () => pdfs.size,
  /** The PDF.js page proxy of the active document, for tests that render at their own scale. */
  pdfPage: (index = store.activePageIndex) => pdfs.get(store.activeDocId).getPage(index + 1),
  /** Resolves when opening files and drawing the current page have finished. */
  async whenIdle() {
    let seen;
    do {
      seen = [opener.pending(), display];
      await Promise.all(seen);
    } while (seen[0] !== opener.pending() || seen[1] !== display); // opening a file starts drawing it, so look again
    await stage.whenIdle().catch(() => {});
  },
};

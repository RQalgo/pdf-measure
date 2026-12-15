// Creates every module and wires them together. Keep this file short: behaviour lives in the modules.

import { createDoc } from './core/model.js';
import { createStore } from './core/store.js';
import { closePdf, openPdf, PdfOpenError } from './pdf/loader.js';
import { createSnap } from './snap/index.js';
import { createToolManager } from './tools/manager.js';
import { createDialogs } from './ui/dialogs.js';
import { setupFileOpen } from './ui/file-open.js';
import { createStatus } from './ui/status.js';
import { createTabs } from './ui/tabs.js';
import { createToast } from './ui/toast.js';
import { createToolbar } from './ui/toolbar.js';
import { createTopbar } from './ui/topbar.js';
import { createOverlay } from './view/overlay.js';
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
const stage = createStage({ el: $('stage'), viewport, overlay, tools });
const status = createStatus({ store, viewport });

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
  return pending;
}

let showToken = 0;
async function showActive() {
  const token = ++showToken;
  const doc = store.activeDoc();
  if (!doc) return stage.showPage(null);
  const index = store.activePageIndex;
  const page = await pdfs.get(doc.id).getPage(index + 1);
  if (token !== showToken) return;
  const data = doc.pages[index];
  await stage.showPage(page, { width: data.width, height: data.height });
}
store.on('active', () => {
  pending = pending.then(showActive);
});

const { openPicker } = setupFileOpen({ input: $('file-input'), onFiles: openFiles });
$('btn-open-empty').addEventListener('click', openPicker);

async function closeDocument(docId) {
  const doc = store.getDoc(docId);
  const hasData = Object.values(doc.pages).some((p) => p.scales.length || p.routes.length || p.measures.length);
  if (hasData) {
    const ok = await dialogs.confirm({
      title: `Close ${doc.name}?`,
      message: 'Its scales, routes and measurements will be lost unless you save them first.',
      okLabel: 'Close file',
      danger: true,
    });
    if (!ok) return;
  }
  store.removeDocument(docId);
  closePdf(pdfs.get(docId));
  pdfs.delete(docId);
}

const topbar = createTopbar({ store, tools, openPicker });
createToolbar({ container: $('toolcol'), tools });
createTabs({ container: $('tabs'), store, onClose: closeDocument });

const ctx = { store, viewport, overlay, snap, toast, dialogs, status, tools };
tools.setContext(ctx);

document.addEventListener('keydown', (ev) => tools.keyDown(ev));
window.addEventListener('beforeunload', (ev) => {
  if (store.dirty) ev.preventDefault();
});

// For tests and debugging in the browser console.
window.__app = {
  ...ctx,
  stage,
  topbar,
  openFiles,
  /** The PDF.js page proxy of the active document, for tests that render at their own scale. */
  pdfPage: (index = store.activePageIndex) => pdfs.get(store.activeDocId).getPage(index + 1),
  /** Resolves when opening files and drawing the current page have finished. */
  async whenIdle() {
    let seen;
    do {
      seen = pending;
      await seen;
    } while (seen !== pending); // opening a file queues the drawing of it, so look again
    await stage.whenIdle();
  },
};

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyFirstScale, createDoc, createMeasure, createPageData, createRoute, createRoutePt, createScale } from '../../js/core/model.js';
import { createStore } from '../../js/core/store.js';

const HEX = (c) => c.repeat(64);
const mkDoc = (name = 'a.pdf', pages = 2, c = 'a') =>
  createDoc({ name, byteLength: 1, fingerprint: HEX(c), pageSizes: Array.from({ length: pages }, () => ({ width: 100, height: 100 })) });

function setup() {
  const store = createStore();
  const doc = mkDoc();
  store.addDocument(doc);
  const log = [];
  for (const e of ['documents', 'active', 'page', 'selection', 'dirty']) store.on(e, (p) => log.push([e, p]));
  const names = () => log.map(([e]) => e);
  return { store, doc, log, names };
}
const addMeasure = (store, docId, id = 'q1', label = 'Add measurement') =>
  store.commit(docId, label, (d) => d.pages[0].measures.push(createMeasure({ id, a: { x: 0, y: 0 }, b: { x: 3, y: 4 } })));

test('the first document becomes active, page 0', () => {
  const { store, doc } = setup();
  assert.equal(store.activeDocId, doc.id);
  assert.equal(store.activePageIndex, 0);
  assert.equal(store.activePage(), doc.pages[0]);
  assert.equal(store.dirty, false);
  assert.equal(store.canUndo(), false);
});

test('commit makes one undo step, fires page and dirty, and undo/redo restore exactly', () => {
  const { store, doc, names } = setup();
  assert.equal(addMeasure(store, doc.id), true);
  assert.equal(store.activePage().measures.length, 1);
  assert.deepEqual(names(), ['page', 'dirty']);
  assert.equal(store.dirty, true);
  assert.equal(store.canUndo(), true);
  assert.equal(store.undoLabel(), 'Add measurement');

  assert.equal(store.undo(), true);
  assert.equal(store.activePage().measures.length, 0);
  assert.equal(store.canRedo(), true);
  assert.equal(store.dirty, false, 'back at the saved state is clean again');

  assert.equal(store.redo(), true);
  assert.equal(store.activePage().measures[0].id, 'q1');
  assert.equal(store.dirty, true);
  assert.equal(store.redo(), false);
});

test('a new commit clears the redo steps', () => {
  const { store, doc } = setup();
  addMeasure(store, doc.id, 'q1');
  store.undo();
  addMeasure(store, doc.id, 'q2');
  assert.equal(store.canRedo(), false);
  assert.equal(store.activePage().measures[0].id, 'q2');
});

test('commit that changes nothing is not an undo step and fires nothing', () => {
  const { store, doc, log } = setup();
  assert.equal(store.commit(doc.id, 'noop', () => {}), false);
  assert.equal(store.canUndo(), false);
  assert.equal(log.length, 0);
});

test('commit that throws changes nothing', () => {
  const { store, doc } = setup();
  assert.throws(() => store.commit(doc.id, 'bad', (d) => { d.pages[0].width = 5; throw new Error('boom'); }), /boom/);
  assert.equal(doc.pages[0].width, 100);
  assert.equal(store.canUndo(), false);
  assert.equal(store.dirty, false);
});

test('the draft is a copy: the old state is never mutated, so undo is exact', () => {
  const { store, doc } = setup();
  const before = doc.pages;
  const snapshot = JSON.stringify(before);
  addMeasure(store, doc.id);
  assert.equal(JSON.stringify(before), snapshot);
  store.undo();
  assert.equal(doc.pages, before);
});

test('each document has its own history', () => {
  const { store, doc } = setup();
  const other = mkDoc('b.pdf', 1, 'b');
  store.addDocument(other);
  addMeasure(store, doc.id);
  addMeasure(store, other.id, 'q9');
  store.setActive(other.id, 0);
  store.undo(); // undoes b's step only
  assert.equal(other.pages[0].measures.length, 0);
  assert.equal(doc.pages[0].measures.length, 1);
  assert.equal(store.canUndo(), false);
  store.setActive(doc.id, 0);
  assert.equal(store.canUndo(), true);
});

test('committing to a document that is not active does not fire page', () => {
  const { store, doc, names } = setup();
  const other = mkDoc('b.pdf', 1, 'b');
  store.addDocument(other);
  names().length = 0;
  const seen = [];
  store.on('page', () => seen.push('page'));
  addMeasure(store, other.id);
  assert.deepEqual(seen, []);
  assert.equal(store.dirty, true);
  assert.equal(doc.pages[0].measures.length, 0);
});

test('undo steps work on page data across pages of a document', () => {
  const { store, doc } = setup();
  store.commit(doc.id, 'p1', (d) => d.pages[1].measures.push(createMeasure({ id: 'x', a: { x: 0, y: 0 }, b: { x: 1, y: 1 } })));
  store.setActive(doc.id, 1);
  assert.equal(store.activePage().measures.length, 1);
  store.undo();
  assert.equal(store.activePage().measures.length, 0);
});

test('dirty flag: markSaved clears it, undoing past the save point sets it again', () => {
  const { store, doc } = setup();
  addMeasure(store, doc.id);
  assert.equal(store.dirty, true);
  store.markSaved();
  assert.equal(store.dirty, false);
  store.undo();
  assert.equal(store.dirty, true);
  store.redo();
  assert.equal(store.dirty, false);
});

test('dirty fires only when it changes', () => {
  const { store, doc, log } = setup();
  addMeasure(store, doc.id, 'a');
  addMeasure(store, doc.id, 'b');
  assert.equal(log.filter(([e]) => e === 'dirty').length, 1);
  store.markSaved();
  assert.deepEqual(log.filter(([e]) => e === 'dirty').map(([, v]) => v), [true, false]);
  store.markSaved();
  assert.equal(log.filter(([e]) => e === 'dirty').length, 2);
});

test('setActive fires active, validates, and clears the selection', () => {
  const { store, doc, log } = setup();
  addMeasure(store, doc.id);
  store.setSelection({ type: 'measure', id: 'q1' });
  log.length = 0;
  store.setActive(doc.id, 1);
  assert.deepEqual(log.map(([e]) => e), ['selection', 'active']);
  assert.equal(store.selection, null);
  assert.throws(() => store.setActive(doc.id, 2), /outside/);
  assert.throws(() => store.setActive(doc.id, -1), /outside/);
  assert.throws(() => store.setActive('nope', 0), /No open document/);
  log.length = 0;
  store.setActive(doc.id, 1);
  assert.equal(log.length, 0, 'no event when nothing changed');
});

test('selection fires only on change, and is cleared when undo removes what it points at', () => {
  const { store, doc, log } = setup();
  addMeasure(store, doc.id);
  store.setSelection({ type: 'measure', id: 'q1' });
  store.setSelection({ type: 'measure', id: 'q1' });
  assert.equal(log.filter(([e]) => e === 'selection').length, 1);
  store.undo();
  assert.equal(store.selection, null);
  assert.equal(log.filter(([e]) => e === 'selection').length, 2);
});

test('selection of a route point or marker survives while it exists', () => {
  const { store, doc } = setup();
  store.commit(doc.id, 'route', (d) => {
    d.pages[0].routes.push(createRoute({ id: 'r1', name: 'R', color: '#000', points: [createRoutePt({ id: 'p1', x: 0, y: 0 }), createRoutePt({ id: 'p2', x: 1, y: 1 })] }));
  });
  store.setSelection({ type: 'point', id: 'p2', routeId: 'r1' });
  store.commit(doc.id, 'rename', (d) => { d.pages[0].routes[0].name = 'Renamed'; });
  assert.equal(store.selection.id, 'p2');
  store.commit(doc.id, 'drop point', (d) => { d.pages[0].routes[0].points.pop(); });
  assert.equal(store.selection, null);
});

test('removeDocument: neighbour becomes active, history is dropped, events fire', () => {
  const { store, doc, log } = setup();
  const b = mkDoc('b.pdf', 1, 'b');
  const c = mkDoc('c.pdf', 1, 'c');
  store.addDocument(b);
  store.addDocument(c);
  store.setActive(b.id, 0);
  log.length = 0;
  store.removeDocument(b.id);
  assert.deepEqual(store.project.documents.map((d) => d.name), ['a.pdf', 'c.pdf']);
  assert.equal(store.activeDocId, c.id);
  assert.deepEqual(log.map(([e]) => e), ['documents', 'active']);
  store.removeDocument(c.id);
  assert.equal(store.activeDocId, doc.id, 'falls back to the previous tab');
  store.removeDocument(doc.id);
  assert.equal(store.activeDocId, null);
  assert.equal(store.activePage(), null);
  assert.equal(store.canUndo(), false);
  assert.throws(() => store.removeDocument(doc.id), /No open document/);
});

test('closing a document with unsaved changes leaves the project dirty; a clean one does not', () => {
  const { store, doc } = setup();
  const b = mkDoc('b.pdf', 1, 'b');
  store.addDocument(b);
  store.removeDocument(b.id);
  assert.equal(store.dirty, false);
  addMeasure(store, doc.id);
  store.markSaved();
  store.removeDocument(doc.id);
  assert.equal(store.dirty, false, 'its data was saved');
  const c = mkDoc('c.pdf', 1, 'c');
  store.addDocument(c);
  addMeasure(store, c.id);
  store.removeDocument(c.id);
  assert.equal(store.dirty, true);
  store.markSaved();
  assert.equal(store.dirty, false);
});

test('addDocument does not make the project dirty and refuses a repeated id', () => {
  const { store, doc } = setup();
  assert.equal(store.dirty, false);
  assert.throws(() => store.addDocument(doc), /already open/);
});

test('replaceDocumentData swaps pages, clears history, fills missing pages, marks dirty', () => {
  const { store, doc, log } = setup();
  addMeasure(store, doc.id);
  const loaded = createPageData({ width: 100, height: 100 });
  loaded.measures.push(createMeasure({ id: 'L', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } }));
  log.length = 0;
  store.replaceDocumentData(doc.id, { 0: loaded });
  assert.equal(store.activePage().measures[0].id, 'L');
  assert.equal(doc.pages[1].measures.length, 0);
  assert.equal(doc.pages[1].width, 100);
  assert.equal(store.canUndo(), false);
  assert.equal(store.canRedo(), false);
  assert.ok(log.some(([e]) => e === 'page'));
  assert.equal(store.dirty, true);
  store.markSaved();
  assert.equal(store.dirty, false);
});

test('first-scale rule through commit: one undo step', () => {
  const { store, doc } = setup();
  addMeasure(store, doc.id);
  store.commit(doc.id, 'Set scale', (d) => {
    const s = createScale({ id: 's1', name: '1:100', n: 100, method: 'ratio' });
    d.pages[0].scales.push(s);
    applyFirstScale(d.pages[0], s.id);
  });
  assert.equal(store.activePage().measures[0].scaleId, 's1');
  assert.equal(store.activePage().activeScaleId, 's1');
  store.undo();
  assert.equal(store.activePage().measures[0].scaleId, null);
  assert.equal(store.activePage().scales.length, 0);
});

test('on() returns an unsubscribe function, and a failing listener does not stop the others', () => {
  const { store, doc } = setup();
  const seen = [];
  const off = store.on('page', () => seen.push(1));
  const orig = console.error;
  console.error = () => {};
  store.on('page', () => { throw new Error('listener bug'); });
  store.on('page', () => seen.push(2));
  addMeasure(store, doc.id, 'a');
  off();
  addMeasure(store, doc.id, 'b');
  console.error = orig;
  assert.deepEqual(seen, [1, 2, 2]);
  assert.equal(store.activePage().measures.length, 2);
});

test('history is capped', () => {
  const { store, doc } = setup();
  for (let i = 0; i < 250; i++) addMeasure(store, doc.id, `q${i}`);
  let steps = 0;
  while (store.undo()) steps += 1;
  assert.equal(steps, 200);
});

test('listeners of "documents" see a consistent store when the active document is closed', () => {
  const { store, doc } = setup();
  const b = mkDoc('b.pdf', 1, 'b');
  store.addDocument(b);
  const seen = [];
  store.on('documents', () => seen.push([store.activeDocId, store.canUndo(), store.activePage() !== null]));
  store.removeDocument(doc.id);
  assert.deepEqual(seen, [[b.id, false, true]]);
  store.removeDocument(b.id);
  assert.deepEqual(seen[1], [null, false, false]);
});

test('replaceDocumentData on a document that is not active fires documents, not page', () => {
  const { store, doc } = setup();
  const other = mkDoc('b.pdf', 1, 'b');
  store.addDocument(other);
  const seen = [];
  store.on('page', () => seen.push('page'));
  store.on('documents', (e) => seen.push(`documents:${e.type}:${e.docId === other.id}`));
  store.replaceDocumentData(other.id, {});
  assert.deepEqual(seen, ['documents:data:true']);
  store.replaceDocumentData(doc.id, {});
  assert.deepEqual(seen.slice(1), [`documents:data:false`, 'page']);
});

test('deleting saved measurements and then closing the document still counts as unsaved', () => {
  const { store, doc } = setup();
  addMeasure(store, doc.id);
  store.markSaved();
  store.commit(doc.id, 'Delete measurement', (d) => { d.pages[0].measures.length = 0; });
  store.removeDocument(doc.id);
  assert.equal(store.dirty, true);
});

test('undo and redo say which pages they changed', () => {
  const { store, doc } = setup();
  store.commit(doc.id, 'Measure on both pages', (d) => {
    d.pages[1].measures.push(createMeasure({ id: 'm2', a: { x: 0, y: 0 }, b: { x: 3, y: 4 } }));
  });
  addMeasure(store, doc.id);
  const seen = [];
  store.on('page', (e) => seen.push([e.kind, e.pages]));
  store.undo();
  store.undo();
  store.redo();
  assert.deepEqual(seen, [['undo', [0]], ['undo', [1]], ['redo', [1]]]);
});

test('a document opens on the page it was last showing', () => {
  const { store, doc } = setup();
  const other = mkDoc('b.pdf', 3, 'b');
  store.addDocument(other);
  store.setActive(doc.id, 1);
  store.setActive(other.id, 2);
  store.setActive(doc.id);
  assert.equal(store.activePageIndex, 1);
  store.setActive(other.id);
  assert.equal(store.activePageIndex, 2);
  store.setActive(doc.id, 0);
  store.setActive(other.id);
  store.removeDocument(other.id);
  assert.equal(store.activeDocId, doc.id);
  assert.equal(store.activePageIndex, 0, 'a neighbour after a close also opens on its remembered page');
});

test('documents can be moved in the tab order', () => {
  const { store, doc } = setup();
  const b = mkDoc('b.pdf', 1, 'b');
  const c = mkDoc('c.pdf', 1, 'c');
  store.addDocument(b);
  store.addDocument(c);
  const seen = [];
  store.on('documents', (e) => seen.push(e.type));
  store.moveDocument(doc.id, 2);
  assert.deepEqual(store.project.documents.map((d) => d.name), ['b.pdf', 'c.pdf', 'a.pdf']);
  store.moveDocument(c.id, 0);
  assert.deepEqual(store.project.documents.map((d) => d.name), ['c.pdf', 'b.pdf', 'a.pdf']);
  store.moveDocument(c.id, 0);
  store.moveDocument(c.id, 99);
  assert.deepEqual(store.project.documents.map((d) => d.name), ['b.pdf', 'a.pdf', 'c.pdf'], 'a place past the end means the end');
  assert.deepEqual(seen, ['move', 'move', 'move']);
  assert.equal(store.activeDocId, doc.id, 'moving does not change the active file');
});

test('each document knows whether it has unsaved changes, and undoing back to the saved state clears it', () => {
  const { store, doc } = setup();
  const other = mkDoc('b.pdf', 1, 'b');
  store.addDocument(other);
  assert.equal(store.hasUnsavedChanges(doc.id), false);
  addMeasure(store, doc.id);
  assert.equal(store.hasUnsavedChanges(doc.id), true);
  assert.equal(store.hasUnsavedChanges(other.id), false);
  store.undo();
  assert.equal(store.hasUnsavedChanges(doc.id), false);
  addMeasure(store, doc.id);
  store.markSaved();
  assert.equal(store.hasUnsavedChanges(doc.id), false);
});

test('replaceDocumentData with { saved: true } makes that document clean without touching the others', () => {
  const { store, doc } = setup();
  const other = mkDoc('b.pdf', 1, 'b');
  store.addDocument(other);
  addMeasure(store, other.id);
  const pages = { 0: { ...createPageData({ width: 100, height: 100 }), measures: [createMeasure({ id: 'q9', a: { x: 0, y: 0 }, b: { x: 1, y: 1 } })] } };
  store.replaceDocumentData(doc.id, pages, { saved: true });
  assert.equal(store.hasUnsavedChanges(doc.id), false);
  assert.equal(store.hasUnsavedChanges(other.id), true);
  assert.equal(store.dirty, true);
  store.replaceDocumentData(doc.id, pages);
  assert.equal(store.hasUnsavedChanges(doc.id), true, 'without the option it counts as a change');
});

test('markSaved(written) marks only what was written: later edits stay unsaved', () => {
  const { store, doc } = setup();
  addMeasure(store, doc.id, 'q1');
  const written = { [doc.id]: doc.pages };
  addMeasure(store, doc.id, 'q2');
  store.markSaved(written);
  assert.equal(store.dirty, true);
  store.undo();
  assert.equal(store.dirty, false, 'back at the written state is clean');
  addMeasure(store, doc.id, 'q3');
  store.markSaved();
  assert.equal(store.dirty, false);
});

test('every committed change has an id, and the latest one is findable', async () => {
  const { createStore } = await import('../../js/core/store.js');
  const { createDoc } = await import('../../js/core/model.js');
  const store = createStore();
  const doc = createDoc({ name: 'a.pdf', byteLength: 1, fingerprint: 'f', pageSizes: [{ width: 100, height: 100 }] });
  store.addDocument(doc);
  assert.equal(store.latestStepId(doc.id), null);
  store.commit(doc.id, 'one', (d) => { d.pages[0].width = 101; });
  const one = store.latestStepId(doc.id);
  store.commit(doc.id, 'one', (d) => { d.pages[0].width = 102; });
  assert.notEqual(store.latestStepId(doc.id), one, 'two changes with the same label are told apart');
  store.undo();
  assert.equal(store.latestStepId(doc.id), one);
});

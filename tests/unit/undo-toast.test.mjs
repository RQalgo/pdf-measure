import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../js/core/store.js';
import { createDoc } from '../../js/core/model.js';
import { toastWithUndo } from '../../js/ui/undo-toast.js';

function setup() {
  const store = createStore();
  const doc = createDoc({ name: 'a.pdf', byteLength: 1, fingerprint: 'f', pageSizes: [{ width: 100, height: 100 }] });
  store.addDocument(doc);
  store.setActive(doc.id, 0);
  const shown = [];
  const toast = { info: (text, opts) => { const t = { text, opts, closed: false }; shown.push(t); return () => { t.closed = true; }; } };
  const busy = { value: false };
  const tools = { hasUnsavedWork: () => busy.value };
  const edit = (label, w) => store.commit(doc.id, label, (d) => { d.pages[0].width = w; });
  return { store, doc, shown, toast, tools, busy, edit };
}

test('Undo undoes the change while it is still the latest', () => {
  const s = setup();
  s.edit('Split route', 101);
  toastWithUndo(s, 'Split');
  s.shown[0].opts.action.run();
  assert.equal(s.doc.pages[0].width, 100);
  assert.equal(s.shown[0].closed, true);
});

test('after another change, even one with the same label, the toast closes itself and Undo does nothing', () => {
  const s = setup();
  s.edit('Split route', 101);
  toastWithUndo(s, 'Split');
  s.edit('Split route', 102);
  assert.equal(s.shown[0].closed, true, 'closed as soon as it is stale');
  s.shown[0].opts.action.run();
  assert.equal(s.doc.pages[0].width, 102);
});

test('while a route is being drawn Undo does nothing and the toast closes', () => {
  const s = setup();
  s.edit('Split route', 101);
  toastWithUndo(s, 'Split');
  s.busy.value = true;
  s.shown[0].opts.action.run();
  assert.equal(s.doc.pages[0].width, 101);
  assert.equal(s.shown[0].closed, true);
});

test('after switching to another file Undo does nothing', () => {
  const s = setup();
  const other = createDoc({ name: 'b.pdf', byteLength: 1, fingerprint: 'g', pageSizes: [{ width: 100, height: 100 }] });
  s.store.addDocument(other);
  s.edit('Split route', 101);
  toastWithUndo(s, 'Split');
  s.store.setActive(other.id, 0);
  assert.equal(s.shown[0].closed, true);
  s.shown[0].opts.action.run();
  assert.equal(s.doc.pages[0].width, 101);
});

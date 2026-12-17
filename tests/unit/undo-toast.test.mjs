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

test('when a route is being drawn the toast has no Undo, says why, and offers it once the route is cancelled', async () => {
  const s = setup();
  s.edit('Delete route', 101);
  s.busy.value = true;
  toastWithUndo(s, 'Deleted Route 5 on page 3.', { pollMs: 10 });
  assert.equal(s.shown.length, 1);
  assert.equal(s.shown[0].opts.action, undefined, 'no button while drawing');
  assert.match(s.shown[0].text, /Finish or cancel the route you are drawing to undo this\./);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(s.shown.length, 1, 'still waiting');
  s.busy.value = false;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(s.shown[0].closed, true);
  assert.equal(s.shown.length, 2);
  assert.ok(s.shown[1].opts.action, 'now Undo is offered');
  s.shown[1].opts.action.run();
  assert.equal(s.doc.pages[0].width, 100);
});

test('when finishing the route made a newer step, the waiting toast just closes', async () => {
  const s = setup();
  s.edit('Delete route', 101);
  s.busy.value = true;
  toastWithUndo(s, 'Deleted.', { pollMs: 10 });
  s.edit('Trace route', 102);
  s.busy.value = false;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(s.shown[0].closed, true);
  assert.equal(s.shown.length, 1);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comboOf, createToolManager, isTypingTarget } from '../../js/tools/manager.js';
import { createViewport } from '../../js/view/viewport.js';

function setup() {
  const viewport = createViewport();
  viewport.setStageSize(1000, 800);
  viewport.setPage(1000, 800); // fits at scale ~0.9
  const queries = [];
  const hit = { x: 5, y: 6, kind: 'end' };
  const snap = { status: 'ready', query: (pt, r, o) => (queries.push({ pt, r, o }), hit) };
  const tools = createToolManager({ viewport, snap });
  const calls = [];
  const mk = (id, extra = {}) => ({
    id,
    activate: (ctx) => calls.push(`${id}:activate:${ctx.marker}`),
    deactivate: () => calls.push(`${id}:deactivate`),
    pointerDown: (e) => calls.push(`${id}:down`) && (calls.last = e),
    ...extra,
  });
  tools.setContext({ marker: 'ctx' });
  return { tools, viewport, snap, queries, calls, mk, hit };
}

test('register, use: the old tool is deactivated before the new one is activated, with the context', () => {
  const { tools, calls, mk } = setup();
  tools.register(mk('a'));
  tools.register(mk('b'));
  assert.equal(tools.active, null);
  tools.use('a');
  tools.use('b');
  assert.deepEqual(calls, ['a:activate:ctx', 'a:deactivate', 'b:activate:ctx']);
  assert.equal(tools.active.id, 'b');
  tools.use('b');
  assert.equal(calls.length, 3, 'using the active tool again does nothing');
  tools.use(null);
  assert.equal(tools.active, null);
  assert.equal(calls.at(-1), 'b:deactivate');
});

test('register and use reject bad input', () => {
  const { tools, mk } = setup();
  tools.register(mk('a'));
  assert.throws(() => tools.register(mk('a')), /already registered/);
  assert.throws(() => tools.register({}), /needs an id/);
  assert.throws(() => tools.use('zzz'), /No tool called/);
  assert.equal(tools.has('a'), true);
  assert.equal(tools.has('zzz'), false);
});

test('change and register events fire', () => {
  const { tools, mk } = setup();
  const seen = [];
  tools.on('register', (id) => seen.push(`reg:${id}`));
  tools.on('change', (e) => seen.push(`change:${e.previous}>${e.id}`));
  tools.register(mk('a'));
  tools.use('a');
  tools.use(null);
  assert.deepEqual(seen, ['reg:a', 'change:null>a', 'change:a>null']);
});

test('pointer events reach the active tool with page point, snap hit and modifiers', () => {
  const { tools, viewport, queries, mk, hit } = setup();
  let got;
  tools.register(mk('a', { snaps: true, pointerMove: (e) => (got = e) }));
  tools.use('a');
  const screen = { x: 300, y: 200 };
  const original = { shiftKey: true, ctrlKey: false, metaKey: true, altKey: false, button: 1 };
  tools.pointerMove(original, screen);
  const page = viewport.toPage(screen);
  assert.deepEqual(got.page, page);
  assert.deepEqual(got.screen, screen);
  assert.equal(got.snap, hit);
  assert.equal(got.shift, true);
  assert.equal(got.ctrl, true, 'meta counts as ctrl');
  assert.equal(got.alt, false);
  assert.equal(got.button, 1);
  assert.equal(got.original, original);
  // the snap radius is a fixed number of screen pixels, converted to page points
  assert.ok(Math.abs(queries[0].r * viewport.scale - 10) < 1e-9);
  assert.equal(queries[0].o.enabled, true);
});

test('snapping is asked for only by tools that declare it, and Alt switches it off', () => {
  const { tools, queries, mk } = setup();
  tools.register(mk('plain', { pointerMove() {} }));
  tools.register(mk('snapper', { snaps: true, pointerMove() {} }));
  tools.use('plain');
  tools.pointerMove({ altKey: false }, { x: 10, y: 10 });
  assert.equal(queries.at(-1).o.enabled, false);
  tools.use('snapper');
  tools.pointerMove({ altKey: false }, { x: 10, y: 10 });
  assert.equal(queries.at(-1).o.enabled, true);
  tools.pointerMove({ altKey: true }, { x: 10, y: 10 });
  assert.equal(queries.at(-1).o.enabled, false);
});

test('missing handlers and no active tool are fine', () => {
  const { tools, mk, queries } = setup();
  tools.pointerDown({}, { x: 0, y: 0 });
  tools.doubleClick({}, { x: 0, y: 0 });
  assert.equal(queries.length, 0, 'no snapping work with no tool');
  tools.register(mk('a', { pointerDown: undefined }));
  tools.use('a');
  tools.pointerUp({}, { x: 0, y: 0 });
  tools.pointerDown({}, { x: 0, y: 0 });
});

test('keys go to the tool first; unhandled keys fall through to shortcuts', () => {
  const { tools, mk } = setup();
  const log = [];
  tools.register(mk('a', { key: (ev) => (log.push(`tool:${ev.key}`), ev.key === 'Escape') }));
  tools.use('a');
  tools.addShortcut('ctrl+z', () => log.push('undo'));
  tools.addShortcut('escape', () => log.push('shortcut-escape'));
  const press = (key, extra = {}) => {
    const ev = { key, target: { tagName: 'BODY' }, preventDefault() { this.prevented = true; }, ...extra };
    return [tools.keyDown(ev), ev.prevented];
  };
  assert.deepEqual(press('Escape'), [true, true]);
  assert.deepEqual(press('z', { ctrlKey: true }), [true, true]);
  assert.deepEqual(press('q'), [false, undefined]);
  assert.deepEqual(log, ['tool:Escape', 'tool:z', 'undo', 'tool:q']);
});

test('shortcuts do not fire while typing in a field or inside a dialog', () => {
  const { tools } = setup();
  let fired = 0;
  tools.addShortcut('v', () => fired++);
  tools.addShortcut('ctrl+z', () => fired++);
  const targets = [
    { tagName: 'INPUT', type: 'text' },
    { tagName: 'INPUT' },
    { tagName: 'INPUT', type: 'number' },
    { tagName: 'TEXTAREA' },
    { tagName: 'SELECT' },
    { tagName: 'DIV', isContentEditable: true },
    { tagName: 'BUTTON', closest: (sel) => (sel === 'dialog[open]' ? {} : null) },
  ];
  for (const target of targets) {
    assert.equal(tools.keyDown({ key: 'v', target }), false);
    assert.equal(tools.keyDown({ key: 'z', ctrlKey: true, target }), false);
  }
  assert.equal(fired, 0);
  assert.equal(tools.keyDown({ key: 'v', target: { tagName: 'INPUT', type: 'checkbox' } }), true);
  assert.equal(tools.keyDown({ key: 'v', target: { tagName: 'BUTTON', closest: () => null } }), true);
  assert.equal(fired, 2);
});

test('the active tool does not see keys typed in a field either', () => {
  const { tools, mk } = setup();
  let seen = 0;
  tools.register(mk('a', { key: () => { seen++; return true; } }));
  tools.use('a');
  tools.keyDown({ key: 'x', target: { tagName: 'INPUT', type: 'text' } });
  assert.equal(seen, 0);
});

test('comboOf and isTypingTarget', () => {
  assert.equal(comboOf({ key: 'Z', ctrlKey: true, shiftKey: true }), 'ctrl+shift+z');
  assert.equal(comboOf({ key: 'z', metaKey: true }), 'ctrl+z');
  assert.equal(comboOf({ key: 'Escape' }), 'escape');
  assert.equal(comboOf({ key: 'V', shiftKey: true }), 'v', 'shift on a letter is just its capital');
  assert.equal(comboOf({ key: ' ' }), 'space');
  assert.equal(isTypingTarget(null), false);
  assert.equal(isTypingTarget({}), false);
});

test('pointerCancel goes to the tool, or ends the gesture with pointerUp when the tool has no handler', () => {
  const { tools, mk } = setup();
  const seen = [];
  tools.register(mk('a', { pointerUp: () => seen.push('a:up'), pointerCancel: () => seen.push('a:cancel') }));
  tools.register(mk('b', { pointerUp: () => seen.push('b:up') }));
  tools.pointerCancel({}, { x: 0, y: 0 });
  tools.use('a');
  tools.pointerCancel({}, { x: 0, y: 0 });
  tools.use('b');
  tools.pointerCancel({}, { x: 0, y: 0 });
  assert.deepEqual(seen, ['a:cancel', 'b:up']);
});

test('undo and redo go to the store, except while the active tool owns history', () => {
  const calls = [];
  const store = {
    canUndo: () => true, canRedo: () => true, undoLabel: () => 'Store step', redoLabel: () => null,
    undo: () => (calls.push('store undo'), true), redo: () => (calls.push('store redo'), true),
  };
  const tools = createToolManager({ viewport: createViewport(), snap: { query: () => null } });
  tools.setContext({ store });
  tools.register({ id: 'plain' });
  let owns = false;
  let own = true;
  tools.register({
    id: 'owner', ownsHistory: () => owns, canUndo: () => own, canRedo: () => false,
    undo: () => (calls.push('tool undo'), true), undoLabel: () => 'last corner',
  });
  tools.use('plain');
  tools.undo();
  tools.redo();
  assert.deepEqual(calls, ['store undo', 'store redo']);
  assert.equal(tools.undoLabel(), 'Store step');
  calls.length = 0;
  tools.use('owner');
  assert.equal(tools.canUndo(), true);
  assert.equal(tools.undoLabel(), 'last corner');
  tools.undo();
  assert.equal(tools.canRedo(), true, 'no redo of its own, so the store is asked');
  owns = true;
  own = false;
  assert.equal(tools.canUndo(), false);
  assert.equal(tools.canRedo(), false);
  tools.undo();
  tools.redo();
  assert.deepEqual(calls, ['tool undo'], 'the store is left alone while the tool owns history');
  assert.equal(tools.hasUnsavedWork(), false);
});

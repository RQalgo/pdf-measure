import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_DEFS } from '../../js/ui/toolbar.js';
import { FITTING_KEYS, HELP_KEYS, KEYS, MOUSE, ROUTE_KEYS, SNAP_KEY, STEPS, TOOL_KEYS } from '../../js/ui/shortcuts.js';

const listed = new Set(KEYS.flatMap((k) => k.combos));
const shown = KEYS.map((k) => k.keys.toLowerCase()).join(' ');

test('every tool button in the top bar has its key in the help list', () => {
  assert.deepEqual(TOOL_DEFS.map((d) => d.key), TOOL_DEFS.map((d) => TOOL_KEYS[d.id]));
  for (const def of TOOL_DEFS) {
    assert.ok(listed.has(def.key), `${def.id} (${def.key}) is not listed`);
    assert.ok(KEYS.some((k) => k.keys === def.key.toUpperCase()), `${def.key} is not shown`);
  }
});

test('the other keys the app registers are listed', () => {
  for (const key of [SNAP_KEY, ROUTE_KEYS.split, ROUTE_KEYS.merge, ...HELP_KEYS]) assert.ok(listed.has(key), `${key} is not listed`);
  assert.ok(shown.includes(`${FITTING_KEYS.tee} / ${FITTING_KEYS.valve}`));
});

test('the help has five steps and no empty text', () => {
  assert.equal(STEPS.length, 5);
  for (const row of [...STEPS, ...MOUSE]) for (const cell of row) assert.ok(cell.trim());
  for (const k of KEYS) assert.ok(k.keys.trim() && k.what.trim());
});

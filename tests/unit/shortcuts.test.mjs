import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_DEFS } from '../../js/ui/toolbar.js';
import { HELP_KEYS, KEYS, MOUSE, QUIET_KEYS, SNAP_KEY, STEPS, TOOL_KEYS } from '../../js/ui/shortcuts.js';

const listed = new Set(KEYS.flatMap((k) => k.combos));

test('every tool button that has a key shows it in the help list; the tee tool has none', () => {
  assert.deepEqual(TOOL_DEFS.map((d) => d.key), TOOL_DEFS.map((d) => TOOL_KEYS[d.id]));
  assert.equal(TOOL_DEFS.find((d) => d.id === 'fitting').key, undefined);
  for (const def of TOOL_DEFS.filter((d) => d.key)) {
    assert.ok(listed.has(def.key), `${def.id} (${def.key}) is not listed`);
    assert.ok(KEYS.some((k) => k.keys === def.key.toUpperCase()), `${def.key} is not shown`);
  }
});

test('the other keys the app registers are listed', () => {
  for (const key of [SNAP_KEY, ...HELP_KEYS]) assert.ok(listed.has(key), `${key} is not listed`);
  assert.ok(!KEYS.some((k) => /valve/i.test(k.what)), 'valves are off for now');
});

test('quiet keys are not in the help and do not repeat a listed key', () => {
  for (const key of QUIET_KEYS) assert.ok(!listed.has(key), `${key} is listed as well`);
});

test('the help is short: five steps, ten mouse lines, no empty text', () => {
  assert.equal(STEPS.length, 5);
  assert.equal(MOUSE.length, 10);
  for (const row of [...STEPS, ...MOUSE]) for (const cell of row) assert.ok(cell.trim());
  for (const k of KEYS) assert.ok(k.keys.trim() && k.what.trim());
});

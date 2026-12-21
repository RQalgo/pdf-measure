import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, openFixtures } from './helpers.mjs';
import { GUIDE_URL, HELP_KEYS, KEYS, QUIET_KEYS } from '../../js/ui/shortcuts.js';

test('help: opens from the button, ? and F1, fits 1280x720, and links to the guide safely', async () => {
  const t = await launchApp();
  try {
    await openFixtures(t, 'a1-landscape-1-100');
    for (const open of [() => t.page.locator('#btn-help').click(), () => t.page.keyboard.press('?'), () => t.page.keyboard.press('F1')]) {
      await open();
      await t.page.waitForSelector('dialog.help-dialog[open]');
      const fit = await t.page.evaluate(() => {
        const d = document.querySelector('dialog.help-dialog');
        const r = d.getBoundingClientRect();
        return { scrolls: d.scrollHeight > d.clientHeight, top: r.top, bottom: r.bottom, h: innerHeight };
      });
      assert.equal(fit.scrolls, false);
      assert.ok(fit.top >= 0 && fit.bottom <= fit.h);
      assert.equal(await t.page.locator('.help-steps li').count(), 5);
      const link = t.page.locator('.help-more a');
      assert.equal(await link.getAttribute('href'), GUIDE_URL);
      assert.equal(await link.getAttribute('target'), '_blank');
      assert.match(await link.getAttribute('rel'), /noopener/);
      await t.page.keyboard.press('Escape');
      await t.page.waitForSelector('dialog.help-dialog', { state: 'detached' });
    }
    assert.deepEqual(t.problems, []);
  } finally {
    await t.close();
  }
});

test('every keyboard shortcut the app registers is in the help or among the quiet keys, and the removed ones are gone', async () => {
  const t = await launchApp();
  try {
    const combos = await t.page.evaluate(() => window.__app.tools.shortcutCombos());
    const known = new Set([...KEYS.flatMap((k) => k.combos), ...QUIET_KEYS]);
    assert.deepEqual(combos.filter((c) => !known.has(c)), []);
    for (const key of HELP_KEYS) assert.ok(combos.includes(key));
    for (const gone of ['f', 'x', 'j', '+', '=', '-', '[', ']', 'alt+arrowleft', 'alt+arrowright', 'ctrl+o', 'ctrl+shift+o']) assert.ok(!combos.includes(gone), `${gone} is still registered`);
  } finally {
    await t.close();
  }
});

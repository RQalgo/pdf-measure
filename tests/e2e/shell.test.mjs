import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { FIXTURES, appState, fixturePath, launchApp, openFixtures } from './helpers.mjs';

let t;
before(async () => {
  t = await launchApp();
});
after(() => t.close());
afterEach(async () => {
  // Every test starts from an empty app with no open dialog.
  await t.page.evaluate(() => {
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    const { store } = window.__app;
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
    document.getElementById('toasts').replaceChildren();
  });
  await t.page.evaluate(() => window.__app.whenIdle());
});

const toasts = async () => (await appState(t)).toasts;
const waitToast = async (pattern) => {
  await t.page.waitForFunction((p) => [...document.querySelectorAll('#toasts .toast')].some((n) => new RegExp(p).test(n.textContent)), pattern.source);
};

describe('the shell', () => {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
    test(`lays out at ${viewport.width}x${viewport.height} without scrolling`, async () => {
      await t.page.setViewportSize(viewport);
      const m = await t.page.evaluate(() => {
        const box = (sel) => {
          const r = document.querySelector(sel).getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height };
        };
        return {
          scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
          inner: [innerWidth, innerHeight],
          topbar: box('.topbar'), tabs: box('.tabs'), stage: box('#stage'), panel: box('#panel'), status: box('.statusbar'),
        };
      });
      assert.ok(m.scroll[0] <= m.inner[0] && m.scroll[1] <= m.inner[1], 'the page does not scroll');
      assert.ok(Math.abs(m.panel.w - 300) <= 1, `right panel is about 300 px wide (${m.panel.w})`);
      assert.ok(m.stage.w > 600 && m.stage.h > 450, `the stage gets the rest (${m.stage.w}x${m.stage.h})`);
      assert.ok(Math.abs(m.stage.x + m.stage.w - m.panel.x) <= 1 && m.stage.x === 0, 'the drawing starts at the left edge');
      assert.ok(Math.abs(m.status.y + m.status.h - m.inner[1]) <= 1, 'status bar sits at the bottom');
      assert.ok(m.topbar.h < 50 && m.tabs.y >= m.topbar.h - 1);
    });
  }
  test('back to the smallest supported window for the other tests', async () => {
    await t.page.setViewportSize({ width: 1280, height: 720 });
  });

  test('empty state invites opening files and says they stay local', async () => {
    const text = await t.page.locator('#drop-area').innerText();
    assert.match(text, /Open PDF files/);
    assert.match(text, /stay on this computer/i);
    assert.equal(await t.page.locator('#drop-area').isVisible(), true);
    assert.match(await t.page.locator('#status-page').innerText(), /No file open/);
  });

  test('panel sections exist as empty containers with ids', async () => {
    for (const id of ['panel-scale', 'panel-routes', 'panel-measurements']) {
      const info = await t.page.evaluate((id) => {
        const el = document.getElementById(id);
        return el && { children: el.children.length, text: el.textContent };
      }, id);
      assert.deepEqual(info, { children: 0, text: '' });
    }
  });

  test('buttons for features that are not built yet are disabled, not fake', async () => {
    const state = await t.page.evaluate(() => {
      const q = (sel) => [...document.querySelectorAll(sel)].map((b) => ({ id: b.id || b.dataset.tool, disabled: b.disabled, title: b.title, label: b.getAttribute('aria-label') || b.textContent.trim() }));
      return { top: q('.topbar button'), tools: q('#topbar-tools button.tool:not([data-action])') };
    });
    const byId = Object.fromEntries(state.top.map((b) => [b.id, b]));
    assert.equal(byId['btn-open'].disabled, false);
    for (const id of ['btn-undo', 'btn-redo']) assert.equal(byId[id].disabled, true, id);
    for (const id of ['btn-save', 'btn-load']) assert.equal(byId[id].disabled, false, id);
    assert.deepEqual(state.tools.map((x) => x.id), ['select', 'trace', 'measure', 'fitting']);
    for (const tool of state.tools) {
      assert.ok(tool.label, `${tool.id} has an accessible name`);
      const built = ['select', 'trace', 'measure', 'fitting'].includes(tool.id);
      assert.equal(tool.disabled, !built, tool.id);
      if (!built) assert.match(tool.title, /not available yet/);
    }
  });

  test('every control has an accessible name and keyboard focus is visible', async () => {
    const unnamed = await t.page.evaluate(() =>
      [...document.querySelectorAll('button, input, select')]
        .filter((el) => !el.hidden && !(el.getAttribute('aria-label') || el.textContent.trim() || el.title))
        .map((el) => el.id || el.className));
    assert.deepEqual(unnamed, []);
    await t.page.keyboard.press('Tab');
    const outline = await t.page.evaluate(() => {
      const s = getComputedStyle(document.activeElement);
      return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
    });
    assert.equal(outline.style, 'solid');
    assert.ok(outline.width >= 2);
  });

  test('a tool registered later switches its button on, and the button selects it', async () => {
    // A separate tool container and manager, so the app's own tools are untouched: every real tool is registered by now.
    const result = await t.page.evaluate(async () => {
      const { createToolManager } = await import('./js/tools/manager.js');
      const { createToolbar } = await import('./js/ui/toolbar.js');
      const container = document.createElement('div');
      document.body.appendChild(container);
      const tools = createToolManager({ viewport: window.__app.viewport, snap: window.__app.snap });
      createToolbar({ container, tools });
      const button = container.querySelector('[data-tool="measure"]');
      const before = { disabled: button.disabled, title: button.title, others: [...container.querySelectorAll('button')].every((b) => b.disabled) };
      const calls = [];
      tools.register({ id: 'measure', activate: () => calls.push('on'), deactivate: () => calls.push('off'), key: (e) => (calls.push(`key:${e.key}`), e.key === 'q') });
      const after = { disabled: button.disabled, title: button.title, otherStillOff: container.querySelector('[data-tool="trace"]').disabled };
      button.click();
      const pressed = button.getAttribute('aria-pressed');
      const active = tools.active?.id;
      // keys go to the tool; typing in a field does not
      const input = document.createElement('input');
      container.appendChild(input);
      const keys = { pressed: tools.keyDown({ key: 'q', target: document.body, preventDefault() {} }), typed: tools.keyDown({ key: 'q', target: input, preventDefault() {} }) };
      container.remove();
      return { before, after, pressed, active, keys, calls };
    });
    assert.equal(result.before.disabled, true);
    assert.match(result.before.title, /not available yet/);
    assert.equal(result.before.others, true);
    assert.equal(result.after.disabled, false);
    assert.doesNotMatch(result.after.title, /not available yet/);
    assert.equal(result.after.otherStillOff, true);
    assert.equal(result.pressed, 'true');
    assert.equal(result.active, 'measure');
    assert.deepEqual(result.keys, { pressed: true, typed: false });
    assert.deepEqual(result.calls, ['on', 'key:q']);
  });
});

describe('opening files', () => {
  test('a file dropped on the window opens, and the drop highlight goes away', async () => {
    const bytes = [...(await readFile(fixturePath('a4-rotated-90')))];
    const hint = await t.page.evaluate(async (bytes) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], 'dropped.pdf', { type: 'application/pdf' }));
      const fire = (type) => document.body.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
      fire('dragenter');
      fire('dragover');
      const highlighted = document.body.classList.contains('dragging');
      fire('drop');
      return highlighted;
    }, bytes);
    assert.equal(hint, true);
    await t.page.evaluate(() => window.__app.whenIdle());
    const s = await appState(t);
    assert.equal(s.documents[0].name, 'dropped.pdf');
    assert.equal(await t.page.evaluate(() => document.body.classList.contains('dragging')), false);
  });

  test('the empty-state button opens the file picker', async () => {
    const chooser = t.page.waitForEvent('filechooser');
    await t.page.locator('#btn-open-empty').click();
    const fc = await chooser;
    assert.equal(fc.isMultiple(), true);
    await fc.setFiles(fixturePath('a4-rotated-90'));
    await t.page.evaluate(() => window.__app.whenIdle());
    assert.equal((await appState(t)).documents.length, 1);
    assert.equal(await t.page.locator('#drop-area').isVisible(), false);
  });

  test('the Open PDFs button opens the file picker', async () => {
    const chooser = t.page.waitForEvent('filechooser');
    await t.page.locator('#btn-open').click();
    await (await chooser).setFiles(fixturePath('a4-rotated-90'));
    await t.page.evaluate(() => window.__app.whenIdle());
    assert.equal((await appState(t)).documents.length, 1);
  });

  test('opening the same file twice keeps one copy and says so', async () => {
    await openFixtures(t, 'a4-rotated-90');
    await openFixtures(t, 'a4-rotated-90');
    assert.equal((await appState(t)).documents.length, 1);
    assert.match((await toasts()).join(' '), /already open/);
  });

  test('several files become tabs in name order; clicking a tab shows that file; the status bar follows', async () => {
    await openFixtures(t, 'mixed-sizes', 'a4-rotated-90');
    let s = await appState(t);
    assert.deepEqual(s.documents.map((d) => d.name), ['a4-rotated-90.pdf', 'mixed-sizes.pdf']);
    assert.equal(s.activeDocId, s.documents[0].id, 'the first file is shown');
    assert.match(await t.page.locator('#status-page').innerText(), /^A4 landscape$/);
    const tabs = t.page.locator('#tabs [role=tab]');
    assert.equal(await tabs.count(), 2);
    assert.equal(await tabs.nth(0).getAttribute('aria-selected'), 'true');
    await tabs.nth(1).locator('.tab-label').click();
    await t.page.evaluate(() => window.__app.whenIdle());
    s = await appState(t);
    assert.equal(s.activeDocId, s.documents[1].id);
    assert.ok(Math.abs(s.canvas.width / s.canvas.height - 595.28 / 841.89) < 0.01);
    assert.equal(await t.page.locator('#page-control .page-input').inputValue(), '1');
    assert.match(await t.page.locator('#page-control').innerText(), /of 3/);
    assert.match(await t.page.locator('#status-zoom').innerText(), /^\d+%$/);
    assert.match(await t.page.locator('#status-scale').innerText(), /not set/);
  });

  test('closing a tab removes the file; one with measurements asks first', async () => {
    await openFixtures(t, 'a4-rotated-90', 'mixed-sizes');
    await t.page.evaluate(async () => {
      const { createMeasure } = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Add measurement', (d) => d.pages[0].measures.push(createMeasure({ a: { x: 0, y: 0 }, b: { x: 10, y: 0 } })));
    });
    await t.page.locator('#tabs [role=tab]').first().locator('.tab-close').click();
    const dialog = t.page.getByRole('dialog');
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /will be lost/);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    assert.equal((await appState(t)).documents.length, 2);
    await t.page.locator('#tabs [role=tab]').first().locator('.tab-close').click();
    await t.page.getByRole('dialog').getByRole('button', { name: 'Close file' }).click();
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 1);
    await t.page.evaluate(() => window.__app.whenIdle());
    const s = await appState(t);
    assert.deepEqual(s.documents.map((d) => d.name), ['mixed-sizes.pdf']);
    assert.equal(s.activeDocId, s.documents[0].id);
    // a file with nothing measured closes at once
    await t.page.locator('#tabs [role=tab]').first().locator('.tab-close').click();
    await t.page.waitForFunction(() => window.__app.store.project.documents.length === 0);
    await t.page.evaluate(() => window.__app.whenIdle());
    assert.equal(await t.page.locator('#drop-area').isVisible(), true);
  });
});

describe('files that cannot be opened', () => {
  const open = async (file) => {
    await t.page.setInputFiles('#file-input', [file]);
    await t.page.evaluate(() => window.__app.whenIdle());
  };

  test('a file that is not a PDF', async () => {
    await open({ name: 'notes.docx', mimeType: 'text/plain', buffer: Buffer.from('just some notes\n') });
    await waitToast(/not a PDF/);
    assert.match((await toasts())[0], /“notes\.docx” is not a PDF file\. Choose a file that ends in \.pdf\./);
    assert.equal((await appState(t)).documents.length, 0);
  });

  test('an empty file', async () => {
    await open({ name: 'empty.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) });
    await waitToast(/is empty/);
    assert.equal((await appState(t)).documents.length, 0);
  });

  test('a damaged PDF', async () => {
    const broken = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from('1 0 obj\n<< /Broken true >>\nendobj\nnot a real pdf at all\n'.repeat(20))]);
    await open({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: broken });
    await waitToast(/could not be read/);
    assert.match((await toasts())[0], /broken\.pdf.*damaged/);
    assert.equal((await appState(t)).documents.length, 0);
  });

  test('a password-protected PDF', { skip: !FIXTURES['password-protected'] }, async () => {
    let path;
    try { path = fixturePath('password-protected'); } catch { return; }
    await t.page.setInputFiles('#file-input', [{ name: 'locked.pdf', mimeType: 'application/pdf', buffer: await readFile(path) }]);
    const dialog = t.page.getByRole('dialog');
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /locked\.pdf.*password-protected/s);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await waitToast(/needs a password/);
    assert.equal((await appState(t)).documents.length, 0);
  });

  test('a bad file among good ones does not stop the good ones', async () => {
    await t.page.setInputFiles('#file-input', [
      { name: 'notes.docx', mimeType: 'text/plain', buffer: Buffer.from('hello') },
      { name: 'ok.pdf', mimeType: 'application/pdf', buffer: await readFile(fixturePath('a4-rotated-90')) },
    ]);
    await t.page.evaluate(() => window.__app.whenIdle());
    const s = await appState(t);
    assert.deepEqual(s.documents.map((d) => d.name), ['ok.pdf']);
    assert.match(s.toasts.join(' '), /notes\.docx/);
  });

  test('none of that was logged as an error', () => {
    assert.deepEqual(t.problems.filter((p) => !/Warning|damaged|Invalid|password/i.test(p)), []);
  });
});

describe('undo and redo', () => {
  test('buttons and shortcuts follow the store; dirty is tracked', async () => {
    await openFixtures(t, 'a4-rotated-90');
    const undo = t.page.locator('#btn-undo');
    const redo = t.page.locator('#btn-redo');
    assert.equal(await undo.isDisabled(), true);
    await t.page.evaluate(async () => {
      const { createMeasure } = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Add measurement', (d) => d.pages[0].measures.push(createMeasure({ a: { x: 0, y: 0 }, b: { x: 10, y: 0 } })));
    });
    assert.equal(await undo.isEnabled(), true);
    assert.match(await undo.getAttribute('title'), /Undo Add measurement/);
    assert.equal((await appState(t)).dirty, true);
    await undo.click();
    assert.equal((await appState(t)).page.measures.length, 0);
    assert.equal(await redo.isEnabled(), true);
    assert.equal((await appState(t)).dirty, false);
    await t.page.keyboard.press('Control+y');
    assert.equal((await appState(t)).page.measures.length, 1);
    await t.page.keyboard.press('Control+z');
    assert.equal((await appState(t)).page.measures.length, 0);
    await t.page.keyboard.press('Control+Shift+Z');
    assert.equal((await appState(t)).page.measures.length, 1);
  });
});

describe('dialogs and toasts', () => {
  const ask = () => t.page.evaluate(() => {
    window.__answer = undefined;
    window.__app.dialogs.prompt({
      title: 'Set scale',
      message: 'Enter the printed scale.',
      fields: [
        { name: 'n', label: 'Scale 1:', type: 'number', min: 1, value: 100, hint: 'For example 100 for 1:100.' },
        { name: 'name', label: 'Name', type: 'text' },
        { name: 'kind', label: 'Method', type: 'select', options: [{ value: 'ratio', label: 'Ratio' }, { value: 'factor', label: 'Factor' }] },
      ],
    }).then((v) => { window.__answer = v ?? 'cancelled'; });
  });
  const answer = () => t.page.evaluate(() => window.__answer);
  const dialog = () => t.page.getByRole('dialog');

  test('Enter submits typed values; the first field has focus; numbers come back as numbers', async () => {
    await ask();
    await dialog().waitFor();
    assert.equal(await t.page.evaluate(() => document.activeElement.name), 'n');
    await t.page.keyboard.type('250');
    await t.page.getByLabel('Name').fill('Level 2');
    await t.page.getByLabel('Method').selectOption('factor');
    await t.page.keyboard.press('Enter');
    await t.page.waitForFunction(() => window.__answer !== undefined);
    assert.deepEqual(await answer(), { n: 250, name: 'Level 2', kind: 'factor' });
    assert.equal(await t.page.locator('dialog').count(), 0, 'the dialog is removed');
  });

  test('invalid input shows a message, keeps the dialog open and focuses the field; fixing it works', async () => {
    await ask();
    await dialog().waitFor();
    await t.page.getByLabel('Scale 1:').fill('abc');
    await t.page.getByLabel('Name').fill('x');
    await t.page.keyboard.press('Enter');
    await t.page.getByText('Enter a number, for example 12.5.').waitFor();
    assert.equal(await answer(), undefined);
    assert.equal(await t.page.getByLabel('Scale 1:').getAttribute('aria-invalid'), '');
    assert.equal(await t.page.evaluate(() => document.activeElement.name), 'n');
    await t.page.getByLabel('Scale 1:').fill('0');
    await t.page.keyboard.press('Enter');
    await t.page.getByText('Enter a number of at least 1.').waitFor();
    await t.page.getByLabel('Scale 1:').fill('1.5');
    await t.page.getByLabel('Name').fill('');
    await t.page.keyboard.press('Enter');
    await t.page.getByText(/Enter a value for name/).waitFor();
    await t.page.getByLabel('Name').fill('ok');
    await t.page.keyboard.press('Enter');
    await t.page.waitForFunction(() => window.__answer !== undefined);
    assert.deepEqual(await answer(), { n: 1.5, name: 'ok', kind: 'ratio' });
  });

  test('Esc and the Cancel button give null', async () => {
    await ask();
    await dialog().waitFor();
    await t.page.keyboard.press('Escape');
    await t.page.waitForFunction(() => window.__answer !== undefined);
    assert.equal(await answer(), 'cancelled');
    await ask();
    await dialog().waitFor();
    await dialog().getByRole('button', { name: 'Cancel' }).click();
    await t.page.waitForFunction(() => window.__answer !== undefined);
    assert.equal(await answer(), 'cancelled');
  });

  test('confirm resolves true or false, and a second dialog waits for the first', async () => {
    const first = t.page.evaluate(() => window.__app.dialogs.confirm({ title: 'Delete route?', okLabel: 'Delete', danger: true }));
    await dialog().waitFor();
    const second = t.page.evaluate(() => window.__app.dialogs.confirm({ title: 'Second?' }));
    assert.equal(await t.page.locator('dialog').count(), 1);
    await dialog().getByRole('button', { name: 'Delete' }).click();
    assert.equal(await first, true);
    await t.page.getByRole('dialog', { name: 'Second?' }).waitFor();
    await t.page.keyboard.press('Escape');
    assert.equal(await second, false);
  });

  test('dialog text is shown as text, never as markup', async () => {
    await t.page.evaluate(() => {
      window.__answer = undefined;
      window.__app.dialogs.alert({ title: '<img src=x onerror="window.__xss=1">', message: '<b>bold</b>' }).then(() => { window.__answer = 'closed'; });
    });
    await dialog().waitFor();
    assert.equal(await t.page.locator('dialog img, dialog b').count(), 0);
    assert.equal(await t.page.evaluate(() => window.__xss), undefined);
    await dialog().getByRole('button', { name: 'OK' }).click();
  });

  test('toasts show, announce errors, and go away when clicked', async () => {
    await t.page.evaluate(() => {
      window.__app.toast.info('Saved.');
      window.__app.toast.error('Something <b>failed</b>.');
    });
    assert.equal(await t.page.locator('.toast-error[role=alert]').innerText(), 'Something <b>failed</b>.');
    assert.equal(await t.page.locator('.toast b').count(), 0);
    await t.page.locator('.toast-info').click();
    assert.equal(await t.page.locator('.toast-info').count(), 0);
  });
});

describe('stage input and overlay', () => {
  test('clicks reach the active tool as page-space points', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await t.page.evaluate(() => {
      window.__events = [];
      window.__app.tools.register({
        id: 'click-recorder',
        pointerDown: (e) => window.__events.push(['down', e.page, e.screen, e.button]),
        pointerMove: (e) => window.__events.push(['move', e.page]),
        pointerUp: (e) => window.__events.push(['up', e.page]),
        doubleClick: (e) => window.__events.push(['double', e.page]),
      });
      window.__app.tools.use('click-recorder');
    });
    const box = await t.page.locator('#stage').boundingBox();
    const at = { x: box.x + 400, y: box.y + 250 };
    await t.page.mouse.move(at.x, at.y);
    await t.page.mouse.down();
    await t.page.mouse.up();
    await t.page.mouse.dblclick(at.x, at.y);
    const { events, expected } = await t.page.evaluate(() => ({
      events: window.__events,
      expected: window.__app.viewport.toPage({ x: 400, y: 250 }),
    }));
    assert.deepEqual(events.slice(0, 3).map((e) => e[0]), ['move', 'down', 'up']);
    assert.equal(events.at(-1)[0], 'double');
    const down = events.find((e) => e[0] === 'down');
    assert.deepEqual(down[2], { x: 400, y: 250 });
    assert.ok(Math.abs(down[1].x - expected.x) < 1e-6 && Math.abs(down[1].y - expected.y) < 1e-6);
    assert.equal(down[3], 0);
    // outside the page nothing is sent while no page is shown
    await t.page.evaluate(() => window.__app.store.removeDocument(window.__app.store.activeDocId));
    await t.page.evaluate(() => window.__app.whenIdle());
    await t.page.evaluate(() => { window.__events.length = 0; });
    await t.page.mouse.click(at.x, at.y);
    assert.deepEqual(await t.page.evaluate(() => window.__events), []);
  });

  test('overlay layers keep their order and follow the viewport', async () => {
    await openFixtures(t, 'a4-rotated-90');
    const result = await t.page.evaluate(async () => {
      const { overlay, viewport } = window.__app;
      const { svg } = await import('./js/view/overlay.js');
      const pt = { x: 100, y: 100 };
      overlay.addLayer('top', (g) => svg('circle', { cx: 5, cy: 5, r: 2 }, g), { z: 20 });
      overlay.addLayer('marker', (g, vp) => {
        const s = vp.toScreen(pt);
        svg('circle', { cx: s.x, cy: s.y, r: 4 }, g);
      }, { z: 10 });
      overlay.addLayer('bottom', () => {}, { z: 0 });
      overlay.flush();
      const mine = ['bottom', 'marker', 'top'];
      const order = [...overlay.root.children].map((g) => g.dataset.layer).filter((id) => mine.includes(id));
      const at = () => { const c = overlay.root.querySelector('[data-layer=marker] circle'); return [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]; };
      const before = at();
      viewport.zoomAt({ x: 300, y: 200 }, 2);
      overlay.flush();
      const after = at();
      const expected = viewport.toScreen(pt);
      overlay.removeLayer('marker');
      return { order, before, after, expected: [expected.x, expected.y], ids: overlay.layerIds().filter((id) => mine.includes(id)), size: [overlay.root.getAttribute('width'), overlay.root.getAttribute('height')] };
    });
    assert.deepEqual(result.order, ['bottom', 'marker', 'top']);
    assert.notDeepEqual(result.before, result.after);
    assert.ok(Math.abs(result.after[0] - result.expected[0]) < 1e-6 && Math.abs(result.after[1] - result.expected[1]) < 1e-6);
    assert.deepEqual(result.ids.sort(), ['bottom', 'top']);
    const stage = await t.page.locator('#stage').boundingBox();
    assert.deepEqual(result.size, [String(stage.width), String(stage.height)]);
  });
});

describe('showing pages', () => {
  const registerRecorder = () => t.page.evaluate(() => {
    window.__events = [];
    const { tools } = window.__app;
    tools.register({ id: 'recorder', pointerDown: (e) => window.__events.push(e.page) });
    tools.use('recorder');
  });
  const clickStage = async () => {
    const box = await t.page.locator('#stage').boundingBox();
    await t.page.mouse.click(box.x + 400, box.y + 250);
  };

  test('switching tabs shows the new page at once, and tools get no input from a stale page', async () => {
    await openFixtures(t, 'a4-rotated-90', 'a0-dense');
    await registerRecorder();
    const tabs = t.page.locator('#tabs [role=tab] .tab-label');
    await tabs.nth(0).click(); // the dense drawing starts a slow render
    await t.page.waitForTimeout(250);
    await tabs.nth(1).click();
    await clickStage();
    // Whatever arrived must be a point on the A4 page the store says is active.
    const early = await t.page.evaluate(() => window.__events);
    for (const p of early) assert.ok(p.x >= 0 && p.x <= 842 && p.y >= 0 && p.y <= 595, `stale point (${p.x}, ${p.y})`);
    await t.page.evaluate(() => window.__app.whenIdle());
    await t.page.evaluate(() => { window.__events.length = 0; });
    await clickStage();
    const [p] = await t.page.evaluate(() => window.__events);
    assert.ok(p && p.x <= 842 && p.y <= 595);
    const s = await appState(t);
    assert.ok(Math.abs(s.canvas.width / s.canvas.height - 841.89 / 595.28) < 0.01);
    await t.page.evaluate(() => window.__app.tools.use(null));
  });

  test('a render that fails shows a message and does not stop later files from opening', async () => {
    await openFixtures(t, 'a4-rotated-90', 'mixed-sizes');
    await t.page.evaluate(async () => {
      const proto = Object.getPrototypeOf(await window.__app.pdfPage(0));
      const real = proto.render;
      proto.render = function () {
        proto.render = real;
        return { promise: Promise.reject(new Error('forced failure')), cancel() {} };
      };
    });
    await t.page.locator('#tabs [role=tab] .tab-label').nth(1).click();
    await waitToast(/could not be drawn/);
    await t.page.evaluate(() => window.__app.whenIdle());
    await t.page.locator('#tabs [role=tab] .tab-label').nth(0).click();
    await t.page.evaluate(() => window.__app.whenIdle());
    const s = await appState(t);
    assert.ok(s.canvas.width > 0, 'the next page still draws');
    await openFixtures(t, 'userunit');
    assert.equal((await appState(t)).documents.length, 3, 'a new file still opens');
    assert.ok(t.problems.some((p) => /forced failure/.test(p)));
    t.problems.length = 0;
  });

  test('removing documents through the store releases their PDFs', async () => {
    await openFixtures(t, 'a4-rotated-90', 'mixed-sizes', 'userunit');
    assert.equal(await t.page.evaluate(() => window.__app.openPdfCount()), 3);
    await t.page.evaluate(() => { const { store } = window.__app; for (const d of [...store.project.documents]) store.removeDocument(d.id); });
    assert.equal(await t.page.evaluate(() => window.__app.openPdfCount()), 0);
  });
});

describe('overlay and the store', () => {
  test('layers redraw when page data, selection or the active page change, and clear when the last file closes', async () => {
    await openFixtures(t, 'a4-rotated-90');
    const counts = async () => t.page.evaluate(() => {
      window.__app.overlay.flush();
      return document.querySelectorAll('[data-layer=measures] circle').length;
    });
    await t.page.evaluate(async () => {
      const { svg } = await import('./js/view/overlay.js');
      const { store, overlay } = window.__app;
      overlay.addLayer('measures', (g) => {
        for (const m of store.activePage()?.measures ?? []) svg('circle', { cx: m.a.x, cy: m.a.y, r: 3 }, g);
      });
    });
    assert.equal(await counts(), 0);
    await t.page.evaluate(async () => {
      const { createMeasure } = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Add measurement', (d) => d.pages[0].measures.push(createMeasure({ a: { x: 1, y: 1 }, b: { x: 5, y: 5 } })));
    });
    assert.equal(await counts(), 1);
    await t.page.evaluate(() => window.__app.store.undo());
    assert.equal(await counts(), 0);
    await t.page.evaluate(() => window.__app.store.redo());
    assert.equal(await counts(), 1);
    await t.page.evaluate(() => { const { store } = window.__app; store.removeDocument(store.activeDocId); });
    assert.equal(await counts(), 0, 'nothing is left on the empty stage');
    await t.page.evaluate(() => window.__app.overlay.removeLayer('measures'));
  });

  test('a layer that throws does not stop the layers after it', async () => {
    await openFixtures(t, 'a4-rotated-90');
    const drawn = await t.page.evaluate(async () => {
      const { svg } = await import('./js/view/overlay.js');
      const { overlay } = window.__app;
      overlay.addLayer('bad', () => { throw new Error('layer bug'); }, { z: 1 });
      overlay.addLayer('good', (g) => svg('circle', { cx: 1, cy: 1, r: 1 }, g), { z: 2 });
      overlay.flush();
      const n = document.querySelectorAll('[data-layer=good] circle').length;
      overlay.removeLayer('bad');
      overlay.removeLayer('good');
      return n;
    });
    assert.equal(drawn, 1);
    assert.ok(t.problems.some((p) => /layer bug|Overlay layer "bad"/.test(p)));
    t.problems.length = 0;
  });
});

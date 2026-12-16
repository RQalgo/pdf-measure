// End-to-end tests for Task 5: setting a scale from a known dimension, a ratio or a factor with the real mouse and
// keyboard, several scales on one page, editing and deleting, checking a scale, and carrying scales between pages.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURES, launchApp, openFixtures } from './helpers.mjs';
import { driver } from './route-helpers.mjs';

const t = {};
const { ev, routes, state, click, move, dblclick, press, addRoute, viewModes } = driver(t);
before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1280, height: 760 } }));
});
after(async () => {
  const problems = t.problems.slice();
  await t.close();
  assert.deepEqual(problems, [], 'no page errors, console errors or failed requests');
});
afterEach(async () => {
  await t.page.keyboard.up('Shift');
  await t.page.evaluate(() => {
    const { store, tools } = window.__app;
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    tools.use('select');
    for (const d of [...store.project.documents]) store.removeDocument(d.id);
    store.markSaved();
    document.getElementById('toasts').replaceChildren();
  });
  await t.page.evaluate(() => window.__app.whenIdle());
});

// ------------------------------------------------------------------ helpers

const dim = (name, id, pageIndex = 0) => FIXTURES[name].pages[pageIndex].dimensions.find((d) => d.id === id);
const scales = async () => (await state()).page.scales;
/** The scale tool has no key or button of its own: the panel's "Measure a dimension" button starts it. */
async function startPick() {
  const measure = t.page.locator('#panel-scale .sc-measure');
  if (!(await measure.isVisible())) await t.page.locator('#panel-scale').getByRole('button', { name: 'Add another scale' }).click(); // a page with a scale hides the ways to set one
  await measure.click();
}
const panel = () => t.page.locator('#panel-scale');
const dialog = () => t.page.locator('dialog.scale-dialog[open]');
const toasts = async () => (await state()).toasts;
const near = (a, b, tolerance, what) => assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} is not within ${tolerance} of ${b}`);
const within = (n, expected, pct, what) => near(n, expected, (expected * pct) / 100, what);

/** Start the picking, zoom to the dimension and click its two ends. The dialog is open when this returns. */
async function pick(d, { shift = false, endOffset = null } = {}) {
  await viewModes.route([d.a, d.b]);
  await startPick();
  await click(d.a);
  await move(d.b);
  const end = endOffset ? { x: d.b.x + endOffset.x, y: d.b.y + endOffset.y } : d.b;
  if (shift) await t.page.keyboard.down('Shift');
  await click(end);
  if (shift) await t.page.keyboard.up('Shift');
  await dialog().waitFor();
}
async function typeLength(text) {
  await dialog().locator('input[type=text]').fill(text);
}
const resultText = () => dialog().locator('.scale-result').innerText();
/** Waits until no dialog is open and what it decided has been committed. */
const closed = async () => {
  await t.page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await ev(() => new Promise((r) => setTimeout(r, 0)));
};
const choose = async (name) => {
  await dialog().getByRole('button', { name }).click();
  await closed();
};
const save = async () => {
  await t.page.locator('dialog[open]').getByRole('button', { name: 'Save' }).click();
  await closed();
};

async function ratioViaPanel(text) {
  await panel().locator('input[data-field=ratio]').fill(text);
  await panel().locator('form:has(input[data-field=ratio]) button[type=submit]').click();
}
const selectDoc = (index, pageIndex = 0) => ev(({ index, pageIndex }) => {
  const { store } = window.__app;
  store.setActive(store.project.documents[index].id, pageIndex);
}, { index, pageIndex });
const undoLabel = () => ev(() => window.__app.store.undoLabel());

// ------------------------------------------------------------------ from a known dimension

describe('scale from a known dimension', () => {
  const cases = [
    ['a1-landscape-1-100', 'three-bays', 'landscape'],
    ['a4-rotated-90', 'four-bays', 'rotated page'],
    ['negative-origin', 'four-bays', 'negative origin'],
    ['userunit', 'two-bays', 'UserUnit 2'],
  ];
  for (const [name, id, what] of cases) {
    test(`${what}: two clicks and the real length give the manifest scale`, async () => {
      await openFixtures(t, name);
      const d = dim(name, id);
      await viewModes.route([d.a, d.b]);
      await startPick();
      assert.equal((await state()).tool, 'scale');
      await click(d.a);
      await move(d.b);
      // The live line shows the length on paper while the second point is chosen.
      await ev(() => window.__app.overlay.flush());
      const readout = await t.page.locator('[data-layer=scale-pick] .label text').first().textContent();
      const paper = Number(/^([\d,.]+) mm on paper/.exec(readout)[1].replace(',', ''));
      within(paper, d.realMm / d.n, 1, 'paper mm readout');
      await click(d.b);
      await dialog().waitFor();
      await typeLength(String(d.realMm));
      assert.match(await resultText(), /^This gives 1:\d+(\.\d)?\./);
      await choose(/^Set scale$/);

      const s = await scales();
      assert.equal(s.length, 1);
      within(s[0].n, d.n, 0.2, `${what} N`);
      assert.equal(s[0].method, 'reference');
      assert.equal(s[0].ref.lengthMm, d.realMm);
      near(Math.hypot(s[0].ref.a.x - d.a.x, s[0].ref.a.y - d.a.y), 0, 1, 'reference starts where it was clicked');
      near(Math.hypot(s[0].ref.b.x - d.b.x, s[0].ref.b.y - d.b.y), 0, 1, 'reference ends where it was clicked');
      const after = await state();
      assert.equal(after.page.activeScaleId, s[0].id);
      assert.equal(after.tool, 'select');
      assert.match(await t.page.locator('#status-scale').innerText(), /^1:(99\.[6-9]|100|100\.[0-4])$/);
    });
  }

  test('Shift locks the angle of the second point', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d, { shift: true, endOffset: { x: 0, y: 9 } });
    await typeLength(String(d.realMm));
    await choose(/^Set scale$/);
    const [s] = await scales();
    assert.ok(Math.abs(s.ref.b.y - s.ref.a.y) < 1e-6, 'the reference is exactly horizontal');
  });

  test('a standard value is offered, never applied by itself', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength(String(d.realMm * 0.998));
    assert.match(await resultText(), /^This gives 1:99\.[6-9]\. Closest standard scale 1:100\./);
    const radios = dialog().locator('.scale-option');
    assert.equal(await radios.count(), 2);
    assert.equal(await radios.nth(0).innerText(), 'Standard 1:100');
    assert.match(await radios.nth(1).innerText(), /^Exactly as measured 1:99\.[6-9]$/);
    assert.ok(await radios.nth(1).locator('input').isChecked(), 'what was measured is picked at first');
    // Enter takes what was measured, not the suggestion.
    await dialog().locator('input[type=text]').press('Enter');
    await closed();
    const [exact] = await scales();
    assert.ok(Math.abs(exact.n - 100) > 0.05 && Math.abs(exact.n - 100) < 0.5, `N stays as measured (${exact.n})`);
  });

  test('Enter takes the value that is picked, and the pick survives more typing', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength(String(d.realMm * 0.998));
    await dialog().getByLabel(/^Standard 1:100$/).check();
    await typeLength(String(d.realMm * 0.997));
    assert.ok(await dialog().getByLabel(/^Standard 1:100$/).isChecked(), 'the pick stays while the number changes');
    await dialog().locator('input[type=text]').press('Enter');
    await closed();
    assert.equal((await scales())[0].n, 100);
  });

  test('"Standard" is picked for one value only: when the suggestion changes to another standard, it goes back to what was measured', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength(String(d.realMm * 0.998));
    await dialog().getByLabel(/^Standard 1:100$/).check();
    await typeLength(String(d.realMm * 1.248));
    const radios = dialog().locator('.scale-option');
    assert.match(await radios.nth(0).innerText(), /^Standard 1:125$/);
    assert.equal(await radios.nth(0).locator('input').isChecked(), false, 'only 1:100 was chosen, not 1:125');
    assert.equal(await radios.nth(1).locator('input').isChecked(), true);
    await dialog().locator('input[type=text]').press('Enter');
    await closed();
    const [s] = await scales();
    assert.notEqual(s.n, 125);
  });

  test('one click uses the standard value instead, and the reference is kept', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength(String(d.realMm * 0.998));
    await dialog().getByLabel(/^Standard 1:100$/).check();
    await choose(/^Set scale$/);
    const [s] = await scales();
    assert.equal(s.n, 100);
    assert.equal(s.method, 'reference');
    assert.equal(s.ref.lengthMm, d.realMm * 0.998);
    assert.match(await panel().locator('.sc-carried').innerText(), /standard scale/);
  });

  test('the length is read with units, and what cannot be read is explained', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    assert.match(await dialog().locator('.field .hint').innerText(), /8400.*8\.4 m.*27'6"/);
    await typeLength('25.2 m');
    assert.match(await resultText(), /^This gives 1:(99\.[6-9]|100|100\.[0-4])\./);
    await typeLength('25.200');
    assert.match(await resultText(), /decimal or thousands/);
    assert.equal(await dialog().locator('.btn-primary').count(), 0, 'nothing to confirm while the length cannot be read');
    await typeLength('hello');
    assert.match(await resultText(), /not a number/);
    await typeLength('30000 m');
    assert.match(await resultText(), /out of range/);
    await choose('Cancel');
    assert.equal((await scales()).length, 0);
    assert.equal((await state()).tool, 'scale', 'cancelling leaves the tool ready to pick again');
  });

  test('a very short reference is refused with the reason, a short one is allowed with a warning', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await viewModes.route([d.a, d.b]);
    await startPick();
    const mmPt = 72 / 25.4;
    await click(d.a);
    await click({ x: d.a.x + 5 * mmPt, y: d.a.y });
    assert.equal(await dialog().count(), 0, 'no dialog for two points 5 mm apart');
    assert.match((await toasts()).join(' '), /too close together/);
    await click({ x: d.a.x + 20 * mmPt, y: d.a.y });
    await dialog().waitFor();
    await typeLength('2000');
    assert.match(await resultText(), /only 20 mm apart on the sheet/);
    assert.equal(await dialog().locator('.btn-primary').count(), 1, 'a short reference can still be used');
  });

  test('the reference line is drawn faintly while its scale is active, and goes with undo', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength(String(d.realMm));
    await choose(/^Set scale$/);
    await ev(() => window.__app.overlay.flush());
    const line = t.page.locator('[data-layer=scale-ref] g[data-scale-id]');
    assert.equal(await line.count(), 1);
    assert.equal(await line.getAttribute('opacity'), '0.55');
    assert.equal(await line.locator('text').textContent(), 'Reference 25,200 mm');
    await press('Control+z');
    await ev(() => window.__app.overlay.flush());
    assert.equal(await line.count(), 0);
    assert.equal((await scales()).length, 0);
  });

  test('Esc takes back the first point, then leaves the tool', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await startPick();
    await click(d.a);
    await ev(() => window.__app.overlay.flush());
    assert.equal(await t.page.locator('[data-layer=scale-pick] circle').count(), 1);
    await press('Escape');
    await ev(() => window.__app.overlay.flush());
    assert.equal(await t.page.locator('[data-layer=scale-pick] circle').count(), 0);
    assert.equal((await state()).tool, 'scale');
    await press('Escape');
    assert.equal((await state()).tool, 'select');
  });
});

// ------------------------------------------------------------------ ratio and factor

describe('scale from a ratio or a factor', () => {
  test('a page with no scale says so and offers three ways, with the sheet size where the ratio is typed', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    assert.match(await panel().locator('.sc-none').innerText(), /No scale set\. Lengths show millimetres on paper/);
    const status = t.page.locator('#status-scale');
    assert.match(await status.innerText(), /not set, lengths are paper mm/);
    assert.ok(await status.evaluate((n) => n.parentElement.classList.contains('status-unscaled')));
    const titles = await panel().locator('.sc-way-title').allInnerTexts();
    assert.deepEqual(titles, ['Measure a known dimension', 'Enter a ratio', 'Enter a factor']);
    const note = panel().locator('form:has(input[data-field=ratio]) .sc-sheet');
    assert.ok(await note.isVisible());
    assert.match(await note.innerText(), /original size: A1, 841 × 594 mm/);
    assert.ok(await panel().locator('.sc-measure').isVisible());
  });

  test('a typed ratio sets the scale, with a message, and Ctrl+Z takes it back', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    const s = await scales();
    assert.equal(s.length, 1);
    assert.deepEqual({ n: s[0].n, method: s[0].method, ref: s[0].ref, name: s[0].name }, { n: 100, method: 'ratio', ref: null, name: 'Scale 1' });
    assert.equal((await state()).page.activeScaleId, s[0].id);
    assert.match((await toasts()).join(' '), /Scale 1 \(1:100\) set for this page/);
    assert.equal(await t.page.locator('#status-scale').innerText(), '1:100');
    assert.equal(await undoLabel(), 'Set scale');
    await press('Control+z');
    assert.equal((await scales()).length, 0);
    assert.match(await t.page.locator('#status-scale').innerText(), /not set/);
    assert.ok(await panel().locator('.sc-none').isVisible());
  });

  test('1:50 can be typed with the colon, and Enter submits', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await panel().locator('input[data-field=ratio]').fill('1:50');
    await t.page.keyboard.press('Enter');
    assert.equal((await scales())[0].n, 50);
  });

  test('a ratio that could be read two ways is refused without mentioning units', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('1:1.000');
    const error = await panel().locator('.sc-error').first().innerText();
    assert.match(error, /could be read two ways: 1 or 1000/);
    assert.doesNotMatch(error, /unit/i);
    assert.equal((await scales()).length, 0);
    await ratioViaPanel('abc');
    assert.match(await panel().locator('.sc-error').first().innerText(), /not a number/);
  });

  test('a factor of mm on paper to metres real sets the scale', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await panel().locator('input[data-field=paper]').fill('2');
    await panel().locator('input[data-field=real]').fill('0.5');
    assert.match(await panel().locator('.sc-factor-result').innerText(), /This is 1:250\./);
    await panel().locator('form:has(input[data-field=real]) button[type=submit]').click();
    const [s] = await scales();
    assert.deepEqual({ n: s.n, method: s.method, ref: s.ref }, { n: 250, method: 'factor', ref: null });
  });

  test('the first scale applies to everything drawn before it, and the toast says how many', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await addRoute([{ x: 200, y: 400 }, { x: 600, y: 400 }]);
    await addRoute([{ x: 200, y: 500 }, { x: 600, y: 500 }]);
    await ev(async () => {
      const { createMeasure } = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Measure', (d) => d.pages[0].measures.push(createMeasure({ a: { x: 0, y: 0 }, b: { x: 100, y: 0 } })));
    });
    assert.ok((await routes()).every((r) => r.scaleId === null));
    await ratioViaPanel('100');
    const s = (await scales())[0];
    assert.ok((await routes()).every((r) => r.scaleId === s.id), 'every route took the scale');
    assert.equal((await state()).page.measures[0].scaleId, s.id);
    assert.match((await toasts()).join(' '), /applies to the 2 routes and 1 measurement already on this page/);
    await press('Control+z');
    assert.ok((await routes()).every((r) => r.scaleId === null), 'one undo puts the page back as it was');
    assert.equal((await state()).page.measures[0].scaleId, null);
  });
});

// ------------------------------------------------------------------ several scales on one page

describe('several scales on one page', () => {
  test('a second scale from the 1:75 section of a0-dense is used for new routes; each route keeps its own', async () => {
    await openFixtures(t, 'a0-dense');
    const fx = FIXTURES['a0-dense'].pages[0];
    const plan = fx.routes.find((r) => r.name === 'A');
    const section = fx.routes.find((r) => r.name === 'S');
    await ratioViaPanel('200');
    await addRoute(plan.points);
    assert.equal(await t.page.locator('.route-scale').count(), 0, 'one scale: no scale shown in route rows');

    await panel().getByRole('button', { name: 'Add another scale' }).click();
    await panel().locator('.sc-measure').click();
    assert.equal((await state()).tool, 'scale');
    const d = dim('a0-dense', 'two-bays', 0);
    await viewModes.route([d.a, d.b]);
    await click(d.a);
    await move(d.b);
    await click(d.b);
    await dialog().waitFor();
    assert.match(await dialog().locator('.dialog-message').innerText(), /another scale on the page, or a corrected value/);
    await typeLength(String(d.realMm));
    await choose('Add as another scale');

    const s = await scales();
    assert.equal(s.length, 2);
    within(s[1].n, 75, 0.2, 'section scale');
    assert.equal(s[0].n, 200, 'the first scale is untouched');
    assert.equal((await state()).page.activeScaleId, s[1].id, 'the new scale is the active one');
    assert.equal((await routes())[0].scaleId, s[0].id, 'the plan route keeps 1:200');
    assert.match(await t.page.locator('#status-scale').innerText(), /^1:7[45]\.?\d? · Scale 2$/);

    await viewModes.route(section.points);
    await press('t');
    for (const p of section.points.slice(0, -1)) await click(p);
    await dblclick(section.points.at(-1));
    const r = await routes();
    assert.equal(r.length, 2);
    assert.equal(r[1].scaleId, s[1].id, 'the new route uses the active scale');
    const metres = await ev(async () => {
      const { routeSummary } = await import('./js/core/totals.js');
      const { store } = window.__app;
      const page = store.activePage();
      return page.routes.map((route) => routeSummary(page, route).metres);
    });
    within(metres[1], section.lengthM, 0.7, 'section route length');
    within(metres[0], plan.lengthM, 0.001, 'plan route length');
    const chips = await t.page.locator('.route-scale').allInnerTexts();
    assert.equal(chips[0], '1:200');
    assert.match(chips[1], /^1:7[45](\.\d)?$/);

    // Giving the plan route the section scale from the scale list.
    await t.page.locator('#panel-routes .route-row .route-name').first().click();
    assert.equal(await panel().locator('.sc-row:not(.active) .sc-assign').count(), 0, 'the plan route already uses that scale');
    await panel().locator('.sc-row.active .sc-assign').click();
    assert.equal((await routes())[0].scaleId, s[1].id);
    assert.match((await t.page.locator('.route-scale').first().innerText()), /^1:7[45]/);
    await press('Control+z');
    assert.equal((await routes())[0].scaleId, s[0].id);
  });

  test('"Use for selected route" and the chip in the route row change one route, as one undo step each', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await addRoute([{ x: 200, y: 400 }, { x: 600, y: 400 }]);
    await addRoute([{ x: 200, y: 500 }, { x: 600, y: 500 }]);
    await panel().getByRole('button', { name: 'Add another scale' }).click();
    await panel().locator('input[data-field=ratio]').fill('50');
    await panel().locator('form:has(input[data-field=ratio]) button[type=submit]').click();
    const s = await scales();
    assert.deepEqual(s.map((x) => x.n), [100, 50]);
    assert.equal((await state()).page.activeScaleId, s[1].id);

    assert.equal(await panel().locator('.sc-assign').count(), 0, 'no route selected: nothing to assign');
    await t.page.locator('#panel-routes .route-row .route-name').nth(0).click();
    await panel().locator('.sc-row.active .sc-assign').click();
    assert.deepEqual((await routes()).map((r) => r.scaleId), [s[1].id, s[0].id]);
    assert.equal(await undoLabel(), 'Change route scale');
    assert.deepEqual(await t.page.locator('.route-scale').allInnerTexts(), ['1:50', '1:100']);

    await t.page.locator('#panel-routes .route-row').nth(1).locator('.route-scale').click();
    await t.page.getByRole('menuitemradio', { name: /Scale 2/ }).click();
    assert.deepEqual((await routes()).map((r) => r.scaleId), [s[1].id, s[1].id]);
    await press('Control+z');
    assert.deepEqual((await routes()).map((r) => r.scaleId), [s[1].id, s[0].id], 'one undo reverts one route');
  });

  test('the active scale is clearly marked and can be changed', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await panel().getByRole('button', { name: 'Add another scale' }).click();
    await panel().locator('input[data-field=ratio]').fill('50');
    await t.page.keyboard.press('Enter');
    const rows = panel().locator('.sc-row');
    assert.equal(await rows.count(), 2);
    assert.equal(await rows.nth(1).getAttribute('aria-current'), 'true');
    assert.match(await rows.nth(1).locator('.sc-badge').innerText(), /^Active$/);
    assert.equal(await rows.nth(0).locator('.sc-badge').count(), 0);
    await rows.nth(0).locator('.sc-radio').click();
    const s = await scales();
    assert.equal((await state()).page.activeScaleId, s[0].id);
    assert.match(await t.page.locator('#status-scale').innerText(), /^1:100 · Scale 1$/);
    assert.equal(await rows.nth(0).locator('.sc-radio').getAttribute('aria-checked'), 'true');
  });
});

// ------------------------------------------------------------------ edit and delete

describe('editing and deleting a scale', () => {
  const lengthsText = () => t.page.locator('#panel-routes .route-length').allInnerTexts();
  const metresOf = (text) => Number(text.replace(/[^\d.]/g, ''));

  test('editing N updates every length that uses it and says how many routes', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await addRoute([{ x: 200, y: 400 }, { x: 600, y: 400 }]);
    await addRoute([{ x: 200, y: 500 }, { x: 800, y: 500 }]);
    const before = (await lengthsText()).map(metresOf);
    await panel().getByRole('button', { name: 'Edit Scale 1' }).click();
    assert.match(await t.page.locator('dialog[open] .dialog-message').innerText(), /updates the 2 routes on this page/);
    const n = t.page.locator('dialog[open] input[name=n]');
    assert.equal(await n.inputValue(), '100');
    await n.fill('1.000');
    await t.page.locator('dialog[open]').getByRole('button', { name: 'Save' }).click();
    assert.match(await t.page.locator('dialog[open] .field:has(input[name=n]) .error').innerText(), /read two ways|decimal or thousands/, 'ambiguous input stays in the dialog');
    await n.fill('50');
    await save();
    const after = (await lengthsText()).map(metresOf);
    near(after[0], before[0] / 2, 0.011, 'first route halves');
    near(after[1], before[1] / 2, 0.011, 'second route halves');
    assert.equal((await scales())[0].n, 50);
    assert.match((await toasts()).join(' '), /Scale 1 is now 1:50\. 2 routes updated\./);
    assert.equal(await undoLabel(), 'Change scale');
    await press('Control+z');
    assert.deepEqual((await lengthsText()).map(metresOf), before, 'undo restores the lengths');
  });

  test('renaming keeps the exact N of a measured scale, and cancelling changes nothing', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ev(async () => {
      const { createScale, applyFirstScale } = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Set scale', (d) => {
        const s = createScale({ name: 'Scale 1', n: 99.8123, method: 'reference', ref: { a: { x: 10, y: 10 }, b: { x: 400, y: 10 }, lengthMm: 13000 } });
        d.pages[0].scales.push(s);
        applyFirstScale(d.pages[0], s.id);
      });
    });
    await panel().getByRole('button', { name: 'Edit Scale 1' }).click();
    assert.equal(await t.page.locator('dialog[open] input[name=n]').inputValue(), '99.8', 'the field shows a rounded value');
    await t.page.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click();
    assert.equal((await scales())[0].n, 99.8123);
    await panel().getByRole('button', { name: 'Edit Scale 1' }).click();
    await t.page.locator('dialog[open] input[name=name]').fill('Plan');
    await save();
    const [s] = await scales();
    assert.equal(s.name, 'Plan');
    assert.equal(s.n, 99.8123, 'an untouched N is kept exactly, not rounded');
    assert.equal(s.method, 'reference');
    assert.ok(s.ref);
  });

  test('a scale in use cannot be deleted, and the reason is shown', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await addRoute([{ x: 200, y: 400 }, { x: 600, y: 400 }]);
    await panel().getByRole('button', { name: 'Delete Scale 1' }).click();
    const alert = t.page.locator('dialog[open]');
    await alert.waitFor();
    assert.match(await alert.innerText(), /“Scale 1” is used by 1 route, so it cannot be deleted\. Give it another scale first, or delete it\./);
    await alert.getByRole('button', { name: 'OK' }).click();
    assert.equal((await scales()).length, 1);
    assert.equal(await undoLabel(), 'Add route', 'nothing was changed');
  });

  test('an unused scale is deleted in one step, and undo brings it back', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await panel().getByRole('button', { name: 'Delete Scale 1' }).click();
    assert.equal((await scales()).length, 0);
    assert.equal((await state()).page.activeScaleId, null);
    assert.ok(await panel().locator('.sc-none').isVisible());
    assert.match(await t.page.locator('#status-scale').innerText(), /not set/);
    await press('Control+z');
    assert.equal((await scales()).length, 1);
    assert.equal((await state()).page.activeScaleId, (await scales())[0].id);
  });
});

// ------------------------------------------------------------------ checking

describe('check scale', () => {
  async function startCheck(name, id) {
    await openFixtures(t, name);
    await ratioViaPanel(String(FIXTURES[name].pages[0].regions[0].n));
    const d = dim(name, id);
    await viewModes.route([d.a, d.b]);
    await panel().getByRole('button', { name: 'Check scale' }).click();
    assert.equal((await state()).tool, 'scale');
    await click(d.a);
    await move(d.b);
    await ev(() => window.__app.overlay.flush());
    assert.match(await t.page.locator('[data-layer=scale-pick] .label text').nth(1).textContent(), /at the current scale$/);
    await click(d.b);
    await dialog().waitFor();
    return d;
  }

  test('a right scale looks right, in plain words with the numbers, and suggests the other direction', async () => {
    const d = await startCheck('a1-landscape-1-100', 'bay');
    await typeLength(String(d.realMm));
    const text = await resultText();
    assert.match(text, /^Measured [\d,]+ mm, printed 8,400 mm\. Difference \d+ mm \(\d\.\d+%\)\. Looks right\./);
    assert.match(text, /Also check a vertical dimension\./);
    await choose('Done');
    assert.equal((await scales()).length, 1);
    assert.equal((await scales())[0].n, 100, 'checking never changes the scale');
    assert.equal((await state()).tool, 'select');
    assert.match((await toasts()).join(' '), /matches the printed dimension/);
  });

  test('a wrong scale says how far off and offers to set the scale from this dimension', async () => {
    const d = await startCheck('a1-landscape-1-100', 'bay');
    await addRoute([{ x: 200, y: 400 }, { x: 600, y: 400 }]);
    const before = (await routes())[0];
    await typeLength('6000');
    const text = await resultText();
    assert.match(text, /^Measured [\d,]+ mm, printed 6,000 mm\. Off by 40%\. This sheet may have been resized when printed\. Set the scale from this dimension instead\?/);
    await dialog().locator('input').press('Enter');
    assert.equal(await dialog().count(), 1, 'Enter does not change the scale on a failed check');
    await choose(/^Change Scale 1 to 1:71\.\d \(updates 1 route\)$/);
    const [s] = await scales();
    within(s.n, 6000 / (d.realMm / 100), 0.01, 'the scale this dimension gives');
    assert.equal(s.method, 'reference');
    assert.equal(s.ref.lengthMm, 6000);
    assert.equal((await scales()).length, 1, 'the checked scale is replaced, not added to');
    assert.equal((await routes())[0].scaleId, before.scaleId, 'routes keep following the same scale');
    assert.match((await toasts()).join(' '), /Scale 1 is now 1:71\.\d \(was 1:100\), measured from your dimension\. 1 route updated\./);
    await press('Control+z');
    assert.equal((await scales())[0].n, 100);
  });

  test('a dimension that is too short proves nothing, and the person is sent back to pick another', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    const d = dim('a1-landscape-1-100', 'bay');
    await viewModes.route([d.a, d.b]);
    await panel().getByRole('button', { name: 'Check scale' }).click();
    const mmPt = 72 / 25.4;
    await click(d.a);
    await click({ x: d.a.x + 5 * mmPt, y: d.a.y });
    await dialog().waitFor();
    await typeLength('500');
    assert.equal(await resultText(), 'Too short to tell. Pick a longer dimension.');
    await choose('Pick another dimension');
    assert.equal(await dialog().count(), 0);
    assert.equal((await state()).tool, 'scale');
    await click(d.a);
    await click(d.b);
    await dialog().waitFor();
    await typeLength(String(d.realMm));
    assert.match(await resultText(), /Looks right/);
  });

  test('a dimension drawn the other way round and a rotated sheet check the same way', async () => {
    const d = await startCheck('a4-rotated-90', 'bay');
    await typeLength(String(d.realMm));
    assert.match(await resultText(), /Looks right/);
  });
});

// ------------------------------------------------------------------ carry-over

describe('carrying a scale to another page or file', () => {
  const offers = () => panel().locator('.sc-offer-btn').allInnerTexts();

  test('another size is offered with a warning and never applied, and the carried scale is a copy', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a4-rotated-90');
    await ratioViaPanel('100');
    const dimA = dim('a1-landscape-1-100', 'three-bays');
    await ev(async (ref) => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Add reference', (d) => { d.pages[0].scales[0].ref = ref; d.pages[0].scales[0].method = 'reference'; });
    }, { a: dimA.a, b: dimA.b, lengthMm: dimA.realMm });
    await selectDoc(1);
    assert.equal((await scales()).length, 0, 'nothing is applied automatically');
    assert.deepEqual(await offers(), ['Use 1:100 from a1-landscape-1-100.pdf']);
    assert.equal(await panel().locator('.sc-warning').innerText(), 'This page is A4 but the scale was set on an A1 page. If it is a resized copy, 1:100 will be wrong. Check it against a known dimension.');
    assert.ok(await panel().locator('.sc-none').isVisible(), 'the page still shows that it has no scale');
    await panel().locator('.sc-offer-btn').click();

    const [s] = await scales();
    assert.equal(s.n, 100, 'N is never multiplied by the size ratio');
    assert.equal(s.method, 'ratio');
    assert.equal(s.ref, null, 'the reference stays with the page it was measured on');
    assert.match(s.name, /^Scale 1 from a1-landscape-1-100\.pdf$/);
    assert.match(await panel().locator('.sc-carried').innerText(), /Carried over from a1-landscape-1-100\.pdf\. Not checked on this page\./);
    assert.match(await undoLabel(), /^Carry scale over from a1-landscape/);

    await selectDoc(0);
    assert.equal((await scales())[0].method, 'reference', 'the original is untouched');
    await selectDoc(1);
    await press('Control+z');
    assert.equal((await scales()).length, 0, 'carrying over is one undo step of its own');
    await selectDoc(0);
    assert.equal((await scales()).length, 1, 'and the first scale is still there');
  });

  test('editing a carried scale does not change the page it came from', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a4-rotated-90');
    await ratioViaPanel('100');
    await selectDoc(1);
    await panel().locator('.sc-offer-btn').click();
    await panel().getByRole('button', { name: /^Edit Scale 1/ }).click();
    await t.page.locator('dialog[open] input[name=n]').fill('50');
    await save();
    assert.equal((await scales())[0].n, 50);
    await selectDoc(0);
    assert.equal((await scales())[0].n, 100);
  });

  test('distinct scales are listed most recent first', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a3-portrait-single-line', 'a4-rotated-90');
    await ratioViaPanel('100');
    await selectDoc(1);
    await ratioViaPanel('50');
    await selectDoc(2);
    assert.deepEqual(await offers(), ['Use 1:50 from a3-portrait-single-line.pdf', 'Use 1:100 from a1-landscape-1-100.pdf']);
    await selectDoc(0);
    await panel().getByRole('button', { name: 'Edit Scale 1' }).click();
    await t.page.locator('dialog[open] input[name=n]').fill('200');
    await save();
    await selectDoc(2);
    assert.deepEqual(await offers(), ['Use 1:200 from a1-landscape-1-100.pdf', 'Use 1:50 from a3-portrait-single-line.pdf'], 'a changed scale counts as recent');
  });

  test('"Use this scale for new pages and files" carries it to a page of the same size and asks about other sizes', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await panel().getByLabel('Use this scale for new pages and files').check();
    assert.match(await panel().innerText(), /New pages of the same sheet size get it automatically/);
    await openFixtures(t, 'mixed-sizes');
    let s = await state();
    assert.equal(s.activePageIndex, 0);
    assert.equal(s.page.scales.length, 0, 'the A4 page is not the same size, so nothing is applied');
    assert.match((await toasts()).join(' '), /1:100 was not applied to this page automatically/);
    assert.equal(await panel().locator('.sc-warning').innerText(), 'This page is A4 but the scale was set on an A1 page. If it is a resized copy, 1:100 will be wrong. Check it against a known dimension.');

    await selectDoc(1, 1);
    s = await state();
    assert.equal(s.page.scales.length, 1, 'the A1 page is the same size');
    assert.equal(s.page.scales[0].n, 100);
    assert.equal(s.page.scales[0].ref, null);
    assert.match((await toasts()).join(' '), /Used 1:100 from a1-landscape-1-100\.pdf on this page, because the sheet is the same size/);
    assert.match(await panel().locator('.sc-carried').innerText(), /Carried over from a1-landscape-1-100\.pdf because the sheet size is the same\. Not checked on this page\./);
    assert.match(await undoLabel(), /^Carry scale over from/);
    await press('Control+z');
    assert.equal((await scales()).length, 0, 'one undo removes the carried scale');

    await selectDoc(1, 2);
    assert.equal((await scales()).length, 0);
    assert.equal(await panel().locator('.sc-warning').innerText(), 'This page is A3 but the scale was set on an A1 page. If it is a resized copy, 1:100 will be wrong. Check it against a known dimension.');
    await panel().locator('.sc-offer-btn').click();
    assert.equal((await scales())[0].n, 100, 'the person decided, and N is exactly what was set');

    await selectDoc(1, 1);
    assert.equal((await scales()).length, 0, 'a page that was looked at is not carried to again after an undo');
  });

  test('without the checkbox nothing is carried by itself', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    const box = panel().getByLabel('Use this scale for new pages and files');
    await box.check();
    await box.uncheck();
    await openFixtures(t, 'mixed-sizes');
    await selectDoc(1, 1);
    assert.equal((await scales()).length, 0);
    assert.deepEqual(await offers(), ['Use 1:100 from a1-landscape-1-100.pdf'], 'it is offered as a button');
    assert.equal(await panel().locator('.sc-warning').count(), 0, 'same size: no warning');
  });

  test('several scales from one differently sized sheet show its warning once', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a4-rotated-90');
    await ratioViaPanel('100');
    await panel().getByRole('button', { name: 'Add another scale' }).click();
    await panel().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    await selectDoc(1);
    assert.deepEqual(await offers(), ['Use 1:75 from a1-landscape-1-100.pdf', 'Use 1:100 from a1-landscape-1-100.pdf']);
    const warnings = await panel().locator('.sc-warning').allInnerTexts();
    assert.match(warnings[0], /^This page is A4 but the scale was set on an A1 page\. If it is a resized copy, 1:75 will be wrong\./);
    assert.equal(warnings[1], 'Same sheet-size warning as above.');
  });

  test('a page that already has a scale is never offered or given another', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a4-rotated-90');
    await ratioViaPanel('100');
    await selectDoc(1);
    await ratioViaPanel('50');
    assert.equal(await panel().locator('.sc-offer-btn').count(), 0);
    await selectDoc(0);
    assert.equal((await scales()).length, 1);
  });
});

// ------------------------------------------------------------------ the panel

describe('the scale panel', () => {
  test('with no file open it says what to do', async () => {
    assert.equal(await panel().evaluate((n) => n.dataset.empty), 'Open a PDF to set a scale.');
    assert.equal(await panel().locator('*').count(), 0);
  });

  test('the top bar has no scale button and S does nothing; the panel button starts picking', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    assert.equal(await t.page.locator('.tool[data-tool=scale]').count(), 0);
    await press('s');
    assert.equal((await state()).tool, 'select');
    await startPick();
    assert.equal((await state()).tool, 'scale');
    assert.equal(await t.page.locator('.tool[aria-pressed=true]:not([data-action])').count(), 0, 'no tool button looks active while picking');
    assert.match(await t.page.locator('#status-hint').innerText(), /Click one end of a dimension you know the length of/);
  });

  test('route rows show their scale only when the page has more than one', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await addRoute([{ x: 200, y: 400 }, { x: 600, y: 400 }]);
    assert.equal(await t.page.locator('.route-scale').count(), 0);
    await panel().getByRole('button', { name: 'Add another scale' }).click();
    await panel().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    assert.deepEqual(await t.page.locator('.route-scale').allInnerTexts(), ['1:100']);
    await panel().getByRole('button', { name: 'Delete Scale 2' }).click();
    assert.equal(await t.page.locator('.route-scale').count(), 0, 'back to one scale: the chip goes');
  });
});

// ------------------------------------------------------------------ review fixes

describe('a dialog finishes on the page it started on', () => {
  const closedToast = /closed while you were working, so nothing was changed/;

  test('a scale picked on one file is not given to another that opens while the dialog is up', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await openFixtures(t, 'a3-portrait-single-line');
    assert.equal((await state()).documents.length, 2);
    assert.equal(await ev(() => window.__app.store.activeDoc().name), 'a1-landscape-1-100.pdf', 'opening files does not pull the person away while they pick a scale');
    await ev(() => { const { store } = window.__app; store.setActive(store.project.documents[1].id); }); // the other file comes to the front anyway
    await typeLength(String(d.realMm));
    await choose(/^Set scale/);
    const docs = await ev(() => window.__app.store.project.documents.map((x) => ({ name: x.name, scales: x.pages[0].scales.length })));
    assert.deepEqual(docs.map((x) => x.scales), [1, 0], 'the A1 page got the scale, the A3 page did not');
    assert.match((await toasts()).join(' '), /set on a1-landscape-1-100\.pdf/);
  });

  test('if the file is closed while the dialog is up, nothing changes and the person is told', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a3-portrait-single-line');
    await selectDoc(0);
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength(String(d.realMm));
    await ev(() => { const { store } = window.__app; store.removeDocument(store.project.documents[0].id); });
    await choose(/^Set scale/);
    assert.match((await toasts()).join(' '), closedToast);
    assert.equal((await scales()).length, 0, 'the file that is now in front was not touched');
  });

  test('an edit and a check land on their own page too', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await panel().getByRole('button', { name: 'Edit Scale 1' }).click();
    await t.page.locator('dialog[open] input[name=n]').fill('50');
    await openFixtures(t, 'a3-portrait-single-line');
    await save();
    const ns = await ev(() => window.__app.store.project.documents.map((x) => x.pages[0].scales.map((s) => s.n)));
    assert.deepEqual(ns, [[50], []]);

    await selectDoc(0);
    const d = dim('a1-landscape-1-100', 'bay');
    await viewModes.route([d.a, d.b]);
    await panel().getByRole('button', { name: 'Check scale' }).click();
    await click(d.a);
    await click(d.b);
    await dialog().waitFor();
    await openFixtures(t, 'a4-rotated-90');
    await typeLength('8400');
    await choose(/^Change Scale 1 to 1:/);
    const after = await ev(() => window.__app.store.project.documents.map((x) => x.pages[0].scales.map((s) => s.method)));
    assert.deepEqual(after, [['reference'], [], []], 'only the checked page changed');
  });
});

describe('a check that fails does not push the person into replacing the right scale', () => {
  async function planWithSectionCheck(typed) {
    await openFixtures(t, 'a0-dense');
    await ratioViaPanel('200');
    await addRoute(FIXTURES['a0-dense'].pages[0].routes[0].points);
    const d = dim('a0-dense', 'two-bays');
    await viewModes.route([d.a, d.b]);
    await panel().getByRole('button', { name: 'Check scale' }).click();
    await click(d.a);
    await click(d.b);
    await dialog().waitFor();
    await typeLength(typed);
    return d;
  }

  test('a section dimension may be drawn at another scale: add it, or change the scale, and Enter does neither', async () => {
    await planWithSectionCheck('6000');
    const text = await resultText();
    assert.match(text, /This dimension may be in a part of the sheet drawn at another scale\./);
    assert.doesNotMatch(text, /resized/);
    const labels = await dialog().locator('.dialog-actions button').allInnerTexts();
    assert.deepEqual(labels.slice(0, 1), ['Cancel']);
    assert.match(labels[1], /^Add 1:7[45](\.\d)? as another scale$/);
    assert.match(labels[2], /^Change Scale 1 to 1:7[45](\.\d)? \(updates 1 route\)$/);
    assert.equal(await dialog().locator('.btn-primary').count(), 0, 'neither is the default');
    await dialog().locator('input').press('Enter');
    assert.equal(await dialog().count(), 1);
    await choose(/^Add 1:7/);
    const s = await scales();
    assert.equal(s.length, 2);
    assert.equal(s[0].n, 200, 'the plan scale is untouched');
    assert.equal((await routes())[0].scaleId, s[0].id);
  });

  test('when the dimension fits another scale on the page, it is named', async () => {
    await openFixtures(t, 'a0-dense');
    await ratioViaPanel('200');
    await panel().getByRole('button', { name: 'Add another scale' }).click();
    await panel().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    await panel().locator('.sc-row').nth(0).locator('.sc-radio').click();
    const d = dim('a0-dense', 'two-bays');
    await viewModes.route([d.a, d.b]);
    await panel().getByRole('button', { name: 'Check scale' }).click();
    await click(d.a);
    await click(d.b);
    await dialog().waitFor();
    await typeLength('6000');
    assert.match(await resultText(), /It fits Scale 2 \(1:75\) on this page\./);
    assert.equal(await dialog().getByRole('button', { name: /^Add / }).count(), 0, 'no point adding a scale the page has');
  });

  test('the resized wording is for errors a resized print gives', async () => {
    await startCheckOn('a1-landscape-1-100', 'bay', '5940');
    assert.match(await resultText(), /This sheet may have been resized when printed\./);
  });
});

async function startCheckOn(name, id, typed) {
  if (!(await state()).documents.length) await openFixtures(t, name);
  await ratioViaPanel(String(FIXTURES[name].pages[0].regions[0].n));
  const d = dim(name, id);
  await viewModes.route([d.a, d.b]);
  await panel().getByRole('button', { name: 'Check scale' }).click();
  await click(d.a);
  await click(d.b);
  await dialog().waitFor();
  await typeLength(typed);
  return d;
}

describe('a number that is probably in the wrong unit', () => {
  test('metres typed without a unit are not accepted by Enter, and the metres reading is offered', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength('25.2');
    assert.match(await resultText(), /^25\.2 was read as millimetres, which gives 10:1\. That is unusual for a building drawing\. Did you mean 25\.2 m \(1:(99\.\d|100|100\.\d)\)\?/);
    assert.equal(await dialog().getByRole('button', { name: /read as 25\.2 m/ }).count(), 1);
    await dialog().locator('input').press('Enter');
    assert.equal(await dialog().count(), 1, 'Enter does not accept it');
    assert.equal((await scales()).length, 0);
    await choose(/read as 25\.2 m/);
    within((await scales())[0].n, 100, 0.2, 'the metres reading');
  });

  test('a factor of 1 mm = 100 offers 100 mm, and an unlikely ratio needs a deliberate click', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await panel().locator('input[data-field=real]').fill('100');
    await panel().locator('form:has(input[data-field=real]) button[type=submit]').click();
    assert.equal((await scales()).length, 0);
    assert.match(await panel().locator('.sc-warn-box .sc-warning').first().innerText(), /1:100000 is unusual/);
    await panel().getByRole('button', { name: /^Read 100 as millimetres \(1:100\)$/ }).click();
    assert.equal((await scales())[0].n, 100);
    await press('Control+z');
    await ratioViaPanel('20000');
    assert.equal((await scales()).length, 0, 'Enter or Set alone does not take an unlikely ratio');
    await panel().getByRole('button', { name: 'Use 1:20000 anyway' }).click();
    assert.equal((await scales())[0].n, 20000);
  });

  test('a check says when the number is right as metres', async () => {
    await startCheckOn('a1-landscape-1-100', 'three-bays', '25.2');
    assert.match(await resultText(), /^25\.2 was read as millimetres\. Read as 25\.2 m it matches Scale 1 \(1:100\)\. Type 25\.2 m to check it that way\./);
    assert.doesNotMatch(await resultText(), /Too short/);
  });
});

describe('measuring again to correct a scale', () => {
  test('with a scale and a route on the page, replacing is offered beside adding, with no default', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('50');
    await addRoute([{ x: 200, y: 400 }, { x: 600, y: 400 }]);
    const d = dim('a1-landscape-1-100', 'bay');
    await pick(d);
    await typeLength(String(d.realMm));
    const labels = await dialog().locator('.dialog-actions button').allInnerTexts();
    assert.equal(labels[1], 'Add as another scale');
    assert.equal(labels[2], 'Replace Scale 1 (updates 1 route)');
    assert.equal(await dialog().locator('.btn-primary').count(), 0);
    await dialog().locator('input').press('Enter');
    assert.equal(await dialog().count(), 1);
    await choose(/^Replace Scale 1 \(updates 1 route\)$/);
    const s = await scales();
    assert.equal(s.length, 1);
    within(s[0].n, 100, 0.5, 'the corrected scale');
    assert.equal(s[0].method, 'reference');
    assert.equal((await routes())[0].scaleId, s[0].id, 'the route follows the corrected scale');
    await press('Control+z');
    assert.equal((await scales())[0].n, 50);
  });
});

describe('the scale is on the label while tracing', () => {
  test('with two scales the total says which one it is read at', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await panel().getByRole('button', { name: 'Add another scale' }).click();
    await panel().locator('input[data-field=ratio]').fill('50');
    await t.page.keyboard.press('Enter');
    await press('t');
    await click({ x: 300, y: 400 });
    await move({ x: 500, y: 400 });
    await ev(() => window.__app.overlay.flush());
    const label = await t.page.locator('[data-layer=trace] .label text').allTextContents();
    assert.match(label.join(' '), /Total [\d.]+ m at 1:50/);
    await press('Escape');
    await press('Escape');
    await panel().locator('.sc-row').nth(0).locator('.sc-radio').click();
    await press('t');
    await click({ x: 300, y: 400 });
    await move({ x: 500, y: 400 });
    await ev(() => window.__app.overlay.flush());
    assert.match((await t.page.locator('[data-layer=trace] .label text').allTextContents()).join(' '), /at 1:100/);
  });

  test('with one scale the label stays as it was', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await press('t');
    await click({ x: 300, y: 400 });
    await move({ x: 500, y: 400 });
    await ev(() => window.__app.overlay.flush());
    assert.doesNotMatch((await t.page.locator('[data-layer=trace] .label text').allTextContents()).join(' '), / at 1:/);
  });
});

describe('checking against the dimension the scale came from', () => {
  test('says it proves nothing and asks for another', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength(String(d.realMm));
    await choose(/^Set scale/);
    await panel().getByRole('button', { name: 'Check scale' }).click();
    await click(d.a);
    await click(d.b);
    await dialog().waitFor();
    await typeLength(String(d.realMm));
    assert.match(await resultText(), /That is the dimension this scale was measured from, so checking against it proves nothing\./);
    assert.doesNotMatch(await resultText(), /Looks right/);
    await choose('Pick another dimension');
    const other = dim('a1-landscape-1-100', 'bay');
    await click(other.a);
    await click(other.b);
    await dialog().waitFor();
    await typeLength(String(other.realMm));
    assert.match(await resultText(), /Looks right/);
  });
});

describe('notes follow the value they describe', () => {
  test('editing a carried scale removes the "carried over" note', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a4-rotated-90');
    await ratioViaPanel('100');
    await selectDoc(1);
    await panel().locator('.sc-offer-btn').click();
    assert.equal(await panel().locator('.sc-carried').count(), 1);
    await panel().getByRole('button', { name: /^Edit Scale 1/ }).click();
    await t.page.locator('dialog[open] input[name=n]').fill('75');
    await save();
    assert.equal(await panel().locator('.sc-carried').count(), 0);
  });

  test('editing a scale rounded to the standard value removes that note too', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength(String(d.realMm * 0.998));
    await dialog().getByLabel(/^Standard 1:100$/).check();
    await choose(/^Set scale$/);
    assert.equal(await panel().locator('.sc-carried').count(), 1);
    await panel().getByRole('button', { name: 'Edit Scale 1' }).click();
    await t.page.locator('dialog[open] input[name=n]').fill('125');
    await save();
    assert.equal(await panel().locator('.sc-carried').count(), 0);
  });
});

describe('the other-direction hint names a scan only for a scan', () => {
  async function hintFor(name) {
    await openFixtures(t, name);
    await t.page.waitForFunction(() => window.__app.snap.status !== 'loading');
    const d = await startCheckOn(name, 'bay', String(dim(name, 'bay').realMm)).catch((e) => { throw e; });
    assert.ok(d);
    return { status: await ev(() => window.__app.snap.status), text: await resultText() };
  }

  test('a drawing with lines does not call itself a scan', async () => {
    const r = await hintFor('a1-landscape-1-100');
    assert.equal(r.status, 'ready');
    assert.match(r.text, /Looks right/);
    assert.doesNotMatch(r.text, /scan/i);
  });

  test('a scan does', async () => {
    const r = await hintFor('scan');
    assert.equal(r.status, 'none');
    assert.match(r.text, /A scan can be stretched one way\./);
  });
});

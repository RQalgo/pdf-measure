// End-to-end tests for Task 14: one scale per page, set from a known dimension or a ratio with the real mouse and keyboard,
// changed with Undo, checked, reused on other pages and files with one click, and an own scale for a single route.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { FIXTURES, launchApp, openFixtures } from './helpers.mjs';
import { driver } from './route-helpers.mjs';

const t = {};
const { ev, routes, state, at, click, move, press, addRoute, setScale, viewModes, labelText } = driver(t);
before(async () => {
  Object.assign(t, await launchApp({ viewport: { width: 1280, height: 720 } }));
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
    document.querySelectorAll('.rscale-pop').forEach((n) => n.remove());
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
const panel = () => t.page.locator('#panel-scale');
const heading = () => t.page.locator('#h-scale button');
const dialog = () => t.page.locator('dialog.scale-dialog[open]');
const toasts = async () => (await state()).toasts;
const near = (a, b, tolerance, what) => assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} is not within ${tolerance} of ${b}`);
const within = (n, expected, pct, what) => near(n, expected, (expected * pct) / 100, what);
const sectionOpen = async () => (await heading().getAttribute('aria-expanded')) === 'true';
const openSection = async () => {
  if (!(await sectionOpen())) await heading().click();
};
const link = (name) => panel().getByRole('button', { name, exact: true });
/** The scale tool has no key or button of its own: "Measure a dimension" (or "Measure again") in the Scale section starts it. */
async function startPick() {
  await openSection();
  if (await panel().locator('.sc-measure').count()) await panel().locator('.sc-measure').click();
  else await link('Measure again').click();
}
async function ratioViaPanel(text) {
  await openSection();
  if (!(await panel().locator('input[data-field=ratio]').count())) await link('Edit').click();
  await panel().locator('input[data-field=ratio]').fill(text);
  await panel().locator('form.sc-ratio button[type=submit]').click();
}
const undoToast = () => t.page.locator('#toasts .toast-action', { hasText: 'Undo' });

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
const selectDoc = (index, pageIndex = 0) => ev(({ index, pageIndex }) => {
  const { store } = window.__app;
  store.setActive(store.project.documents[index].id, pageIndex);
}, { index, pageIndex });
const gotoPage = (pageIndex) => ev((pageIndex) => window.__app.store.setActive(window.__app.store.activeDocId, pageIndex), pageIndex);
const shot = (name) => (process.env.SCALE_SHOTS ? t.page.screenshot({ path: `${process.env.SCALE_SHOTS}/${name}.png` }) : null);

/** A PDF with the given page sizes (points), opened through the real file input. */
async function openBlank(name, sizes) {
  const pdf = await PDFDocument.create();
  for (const [w, h] of sizes) pdf.addPage([w, h]);
  await openFixtures(t, { name, buffer: Buffer.from(await pdf.save()) });
}
const A1 = [2383.94, 1683.78];
const A4 = [595.28, 841.89];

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
      assert.match(await t.page.locator('#h-scale .section-summary').innerText(), /^1:(99\.[6-9]|100|100\.[0-4])$/);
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
  });

  test('the length is read with units, and what cannot be read is explained', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    assert.match(await dialog().locator('.field .hint').innerText(), /5600.*5\.6 m.*27'6"/);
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

  test('the reference line is drawn faintly, and only while the Scale section is open', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength(String(d.realMm));
    await choose(/^Set scale$/);
    const line = t.page.locator('[data-layer=scale-ref] g[data-scale-id]');
    const flush = () => ev(() => window.__app.overlay.flush());
    await flush();
    assert.equal(await sectionOpen(), false, 'the section folded by itself');
    assert.equal(await line.count(), 0, 'nothing is drawn while it is folded');
    await heading().click();
    await flush();
    assert.equal(await line.count(), 1);
    assert.equal(await line.getAttribute('opacity'), '0.55');
    assert.equal(await line.locator('text').textContent(), 'Reference 25,200 mm');
    await heading().click();
    await flush();
    assert.equal(await line.count(), 0);
    await heading().click();
    await press('Control+z');
    await flush();
    assert.equal(await line.count(), 0, 'undo takes the scale and its line away');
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

// ------------------------------------------------------------------ ratio

// ------------------------------------------------------------------ a page without a scale

describe('a page with no scale', () => {
  test('one short line, a measure button, a ratio field and the sheet size as a quiet note', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    assert.equal(await sectionOpen(), true, 'the section is open by itself');
    assert.equal(await panel().locator('.sc-intro').innerText(), 'No scale yet. Lengths show paper mm.');
    assert.equal(await panel().locator('.sc-measure').innerText(), 'Measure a dimension');
    assert.equal(await panel().locator('input[data-field=ratio]').getAttribute('placeholder'), '100');
    assert.equal(await panel().locator('.sc-static').innerText(), '1 :');
    assert.equal(await panel().locator('.sc-sheet').innerText(), 'A1, 841 × 594 mm. A ratio is only right at the original size.');
    const size = (sel) => panel().locator(sel).evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
    assert.ok((await size('.sc-sheet')) < (await size('.sc-measure')), 'the note is in smaller type');
    assert.equal(await panel().getByText(/factor/i).count(), 0, 'there is no factor entry');
    assert.equal(await panel().getByText(/Add another scale/i).count(), 0);
    assert.equal(await panel().getByText(/new pages and files/i).count(), 0);
    await shot('01-no-scale');
  });

  test('the heading says "not set" in the warning colour, and the panel says lengths are paper mm', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    assert.equal(await heading().innerText(), 'SCALE\nnot set');
    const warn = await t.page.locator('#h-scale .section-summary').evaluate((n) => getComputedStyle(n).color);
    const normal = await t.page.locator('#h-scale .section-name').evaluate((n) => getComputedStyle(n).color);
    assert.notEqual(warn, normal);
    assert.match(await panel().innerText(), /Lengths show paper mm/);
  });

  test('with no file open the section says what to do and has no summary', async () => {
    assert.equal(await panel().evaluate((n) => n.dataset.empty), 'Open a PDF to set a scale.');
    assert.equal(await panel().innerText(), '');
    assert.equal(await t.page.locator('#h-scale .section-summary').isHidden(), true);
  });
});

// ------------------------------------------------------------------ ratio

describe('scale from a ratio', () => {
  test('a typed ratio sets the page scale, says so with Undo, and Undo takes it back', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    const [s] = await scales();
    assert.equal(s.n, 100);
    assert.equal(s.method, 'ratio');
    assert.equal((await state()).page.activeScaleId, s.id);
    assert.match((await toasts()).join(' '), /Scale 1:100 set for this page\./);
    assert.equal(await t.page.locator('#h-scale .section-summary').innerText(), '1:100');
    assert.equal(await undoToast().count(), 1);
    await undoToast().click();
    assert.equal((await scales()).length, 0);
    assert.equal((await state()).page.activeScaleId, null);
  });

  test('1:50 can be typed with the colon, and Enter submits', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await panel().locator('input[data-field=ratio]').fill('1:50');
    await t.page.keyboard.press('Enter');
    assert.equal((await scales())[0].n, 50);
  });

  test('a ratio that could be read two ways is refused with an example, and nothing is set', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await panel().locator('input[data-field=ratio]').fill('1.000');
    await t.page.keyboard.press('Enter');
    assert.match(await panel().locator('.sc-error').innerText(), /1000/);
    assert.doesNotMatch(await panel().locator('.sc-error').innerText(), /unit/i);
    assert.equal(await panel().locator('input[data-field=ratio]').getAttribute('aria-invalid'), 'true');
    assert.equal((await scales()).length, 0);
  });

  test('an unlikely ratio needs a deliberate click, never Enter', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await panel().locator('input[data-field=ratio]').fill('20000');
    await t.page.keyboard.press('Enter');
    assert.equal((await scales()).length, 0, 'Enter alone does not take it');
    assert.match(await panel().locator('.sc-warn-box .sc-warning').innerText(), /1:20000 is unusual/);
    await panel().getByRole('button', { name: 'Use 1:20000 anyway' }).click();
    assert.equal((await scales())[0].n, 20000);
  });

  test('the first scale applies to everything drawn before it, and the message says how many', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await addRoute([{ x: 200, y: 400 }, { x: 600, y: 400 }]);
    await addRoute([{ x: 200, y: 500 }, { x: 600, y: 500 }]);
    await ev(() => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Measure', (d) => d.pages[0].measures.push({ id: 'q', scaleId: null, a: { x: 0, y: 0 }, b: { x: 100, y: 0 } }));
    });
    await ratioViaPanel('100');
    const { page } = await state();
    assert.ok(page.routes.every((r) => r.scaleId === page.activeScaleId));
    assert.equal(page.measures[0].scaleId, page.activeScaleId);
    assert.match((await toasts()).join(' '), /Scale 1:100 set for this page\. It applies to the 2 routes and 1 measurement already on this page\./);
  });
});

// ------------------------------------------------------------------ one scale per page, changing it

describe('a scale, shown as one compact row', () => {
  test('1:100 with Edit, Measure again and Check, and no list, names, radio buttons or delete', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await openSection();
    assert.equal(await panel().locator('.sc-value').innerText(), '1:100');
    assert.deepEqual(await panel().locator('.sc-link').allInnerTexts(), ['Edit', 'Measure again', 'Check']);
    assert.equal(await panel().locator('[role=radio], .sc-list, .route-delete, .sc-name').count(), 0);
    assert.equal(await panel().locator('.sc-measure').count(), 0, 'the ways to set one are gone');
    assert.equal(await heading().innerText(), 'SCALE\n1:100');
    await shot('02-scale-set');
  });

  test('Edit changes the ratio, says how many routes and measurements follow, and Undo takes it back', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await addRoute([{ x: 200, y: 400 }, { x: 600, y: 400 }]);
    await addRoute([{ x: 200, y: 500 }, { x: 600, y: 500 }]);
    await ev(() => {
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Measure', (d) => d.pages[0].measures.push({ id: 'q', scaleId: d.pages[0].activeScaleId, a: { x: 0, y: 0 }, b: { x: 100, y: 0 } }));
    });
    const before = (await ev(async () => { const { routeSummary } = await import('./js/core/totals.js'); const p = window.__app.store.activePage(); return routeSummary(p, p.routes[0]).metres; }));
    await openSection();
    await link('Edit').click();
    await shot('03-editing');
    const input = panel().locator('input[data-field=ratio]');
    assert.equal(await input.inputValue(), '100');
    await input.fill('50');
    await t.page.keyboard.press('Enter');
    assert.equal((await scales()).length, 1, 'still one scale');
    assert.equal((await scales())[0].n, 50);
    assert.match((await toasts()).join(' '), /Scale is now 1:50 \(was 1:100\)\. 2 routes and 1 measurement updated\./);
    const after = (await ev(async () => { const { routeSummary } = await import('./js/core/totals.js'); const p = window.__app.store.activePage(); return routeSummary(p, p.routes[0]).metres; }));
    near(after, before / 2, 1e-6, 'the length follows the scale');
    assert.equal(await panel().locator('.sc-value').innerText(), '1:50');
    await undoToast().click();
    assert.equal((await scales())[0].n, 100);
  });

  test('Edit can be cancelled, and an unusual value in it is warned about', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await openSection();
    await link('Edit').click();
    await panel().getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await panel().locator('.sc-value').innerText(), '1:100');
    await link('Edit').click();
    await panel().locator('input[data-field=ratio]').fill('9');
    await panel().locator('input[data-field=ratio]').press('Enter');
    assert.equal((await scales())[0].n, 9, 'a believable value is taken at once');
    await link('Edit').click();
    await panel().locator('input[data-field=ratio]').fill('90000');
    await panel().locator('input[data-field=ratio]').press('Enter');
    assert.equal((await scales())[0].n, 9, 'an unlikely one waits for a click');
    assert.match(await panel().locator('.sc-warning').innerText(), /unusual/);
  });

  test('Measure again offers only Change scale and Cancel, with no default, and says what it updates', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await addRoute([{ x: 200, y: 400 }, { x: 600, y: 400 }]);
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength(String(d.realMm * 0.8));
    assert.deepEqual(await dialog().getByRole('button').allInnerTexts(), ['Cancel', 'Change scale (updates 1 route)']);
    assert.equal(await dialog().locator('.btn-primary').count(), 0, 'no default');
    await dialog().locator('input[type=text]').press('Enter');
    assert.equal(await dialog().count(), 1, 'Enter does not replace a scale');
    assert.equal((await scales())[0].n, 100);
    await choose('Change scale (updates 1 route)');
    const [s] = await scales();
    within(s.n, 80, 0.3, 'N from the new dimension');
    assert.equal(s.method, 'reference');
    assert.equal((await scales()).length, 1);
    assert.match((await toasts()).join(' '), /Scale is now 1:(79\.\d|80|80\.\d) \(was 1:100\)\. 1 route updated\./);
  });

  test('a unit slip when changing is still caught', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength('25.2');
    assert.match(await resultText(), /was read as millimetres/);
    assert.equal(await dialog().getByRole('button', { name: /read as 25\.2 m/ }).count(), 1);
    await dialog().locator('input[type=text]').press('Enter');
    assert.equal(await dialog().count(), 1);
  });
});

// ------------------------------------------------------------------ the section opens and folds by itself

describe('the Scale section follows the page', () => {
  test('a page with a scale is folded and shows its summary; one without opens by itself', async () => {
    await openFixtures(t, 'mixed-sizes');
    assert.equal(await sectionOpen(), true);
    await setScale(100, 0);
    assert.equal(await sectionOpen(), false, 'folds by itself when the scale is set');
    assert.equal(await heading().innerText(), 'SCALE\n1:100');
    await gotoPage(1);
    assert.equal(await sectionOpen(), true, 'a new page without a scale opens it');
    assert.equal(await heading().innerText(), 'SCALE\nnot set');
    await gotoPage(0);
    assert.equal(await sectionOpen(), false, 'a page that has a scale shows it folded');
    assert.equal(await heading().innerText(), 'SCALE\n1:100');
  });

  test('what the person opens or folds by hand stays until they change page', async () => {
    await openFixtures(t, 'mixed-sizes');
    await heading().click(); // fold the open section by hand
    assert.equal(await sectionOpen(), false);
    await setScale(100, 0);
    await ev(() => window.__app.store.undo());
    assert.equal(await sectionOpen(), false, 'taking the scale away does not reopen what was folded by hand');
    await gotoPage(1);
    assert.equal(await sectionOpen(), true, 'a new page starts again from the rules');
    await setScale(50, 1);
    assert.equal(await sectionOpen(), false);
    await heading().click();
    await ev(() => window.__app.store.undo());
    await ev(() => window.__app.store.redo());
    assert.equal(await sectionOpen(), true, 'opened by hand: stays open when the scale changes');
    await gotoPage(0);
    await gotoPage(1);
    assert.equal(await sectionOpen(), false, 'the page changed, so it follows the rules again');
  });

  test('switching between files follows the same rules', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a4-rotated-90');
    await selectDoc(0);
    await ratioViaPanel('100');
    assert.equal(await sectionOpen(), false);
    await selectDoc(1);
    assert.equal(await sectionOpen(), true);
    await selectDoc(0);
    assert.equal(await sectionOpen(), false);
    assert.equal(await heading().innerText(), 'SCALE\n1:100');
  });

  test('the collapsed heading summary changes with the scale', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('75');
    assert.equal(await heading().innerText(), 'SCALE\n1:75');
    await ev(() => window.__app.store.undo());
    assert.equal(await heading().innerText(), 'SCALE\nnot set');
  });
});

// ------------------------------------------------------------------ check

describe('check scale', () => {
  async function startCheck(name, id) {
    await openFixtures(t, name);
    await ratioViaPanel(String(FIXTURES[name].pages[0].regions[0].n));
    const d = dim(name, id);
    await viewModes.route([d.a, d.b]);
    await openSection();
    await link('Check').click();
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
    assert.equal((await scales())[0].n, 100, 'checking never changes the scale');
    assert.equal((await state()).tool, 'select');
    assert.match((await toasts()).join(' '), /The scale \(1:100\) matches the printed dimension/);
  });

  test('a wrong scale offers only to change the scale, naming what it updates, and never to add one', async () => {
    const d = await startCheck('a1-landscape-1-100', 'bay');
    await addRoute([{ x: 200, y: 400 }, { x: 600, y: 400 }]);
    await typeLength('6000');
    const text = await resultText();
    assert.match(text, /^Measured [\d,]+ mm, printed 6,000 mm\. Off by 40%\. This sheet may have been resized when printed\. Set the scale from this dimension instead\?/);
    const buttons = await dialog().getByRole('button').allInnerTexts();
    assert.equal(buttons.length, 2, 'Cancel and one way to change the scale');
    assert.equal(buttons[0], 'Cancel');
    assert.match(buttons[1], /^Change scale to 1:71\.\d \(updates 1 route\)$/);
    await dialog().locator('input').press('Enter');
    assert.equal(await dialog().count(), 1, 'Enter does not change the scale on a failed check');
    await choose(/^Change scale to 1:71\.\d/);
    const [s] = await scales();
    within(s.n, 6000 / (d.realMm / 100), 0.01, 'the scale this dimension gives');
    assert.equal(s.method, 'reference');
    assert.equal((await scales()).length, 1);
    assert.match((await toasts()).join(' '), /Scale is now 1:71\.\d \(was 1:100\)\. 1 route updated\./);
    await undoToast().click();
    assert.equal((await scales())[0].n, 100);
  });

  test('a dimension of another scale names the route it fits, and points to the route scale when none does', async () => {
    const d = await startCheck('a1-landscape-1-100', 'bay');
    await typeLength('3000');
    assert.match(await resultText(), /may be in a part of the sheet drawn at another scale\. A route there can have its own scale\./);
    assert.doesNotMatch(await dialog().innerText(), /Add .* as another scale/);
    await typeLength(String(d.realMm));
    await choose('Done');
    const id = await addRoute([{ x: 200, y: 400 }, { x: 600, y: 400 }]);
    await ev(async (id) => {
      const { setRouteScale } = await import('./js/core/scale-ops.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Own scale', (doc) => setRouteScale(doc.pages[0], id, { n: 35.7, method: 'ratio' }));
    }, id);
    await openSection();
    await link('Check').click();
    await click(d.a);
    await click(d.b);
    await dialog().waitFor();
    await typeLength('3000');
    assert.match(await resultText(), /It fits the own scale of Route 1 \(1:35\.7\)\./);
    assert.doesNotMatch(await dialog().innerText(), /as another scale/i, 'no button or wording about adding a scale');
    assert.match((await dialog().getByRole('button').allInnerTexts()).join('|'), /Change scale to/);
  });

  test('a dimension that is too short proves nothing, and the person is sent back to pick another', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    const d = dim('a1-landscape-1-100', 'bay');
    await viewModes.route([d.a, d.b]);
    await openSection();
    await link('Check').click();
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

  test('a rotated sheet checks the same way', async () => {
    const d = await startCheck('a4-rotated-90', 'bay');
    await typeLength(String(d.realMm));
    assert.match(await resultText(), /Looks right/);
  });

  test('checking against the dimension the scale came from says it proves nothing', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await pick(d);
    await typeLength(String(d.realMm));
    await choose(/^Set scale/);
    await openSection();
    await link('Check').click();
    await click(d.a);
    await click(d.b);
    await dialog().waitFor();
    await typeLength(String(d.realMm));
    assert.match(await resultText(), /That is the dimension this scale was measured from, so checking against it proves nothing\./);
    await choose('Pick another dimension');
    const other = dim('a1-landscape-1-100', 'bay');
    await click(other.a);
    await click(other.b);
    await dialog().waitFor();
    await typeLength(String(other.realMm));
    assert.match(await resultText(), /Looks right/);
  });

  test('a number that is right as metres is said to be', async () => {
    const d = await startCheck('a1-landscape-1-100', 'three-bays');
    await typeLength('25.2');
    assert.match(await resultText(), /^25\.2 was read as millimetres\. Read as 25\.2 m it matches the scale \(1:100\)\. Type 25\.2 m to check it that way\./);
    assert.ok(d);
  });

  test('the other-direction hint names a scan only for a scan', async () => {
    const d = await startCheck('a1-landscape-1-100', 'bay');
    await t.page.waitForFunction(() => window.__app.snap.status !== 'loading');
    await typeLength(String(d.realMm));
    assert.doesNotMatch(await resultText(), /scan/i);
    await choose('Done');
    await ev(() => window.__app.store.removeDocument(window.__app.store.activeDocId));
    const s = await startCheck('scan', 'bay');
    await t.page.waitForFunction(() => window.__app.snap.status !== 'loading');
    await typeLength(String(s.realMm));
    assert.match(await resultText(), /A scan can be stretched one way\./);
  });
});

// ------------------------------------------------------------------ lending a scale

describe('using a scale from other pages of the same file', () => {
  const lines = () => panel().locator('.sc-suggestions > .sc-sug').evaluateAll((rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
  const manyPages = Array.from({ length: 12 }, () => A1);

  test('pages are grouped by scale into ranges: three lines, most used first, the rest under More', async () => {
    await openBlank('XX-00001 Sample Many Pages.pdf', manyPages);
    for (const i of [0, 1, 2, 3, 6]) await setScale(100, i);
    for (const i of [4, 5]) await setScale(50, i);
    await setScale(20, 7);
    await setScale(200, 8);
    await gotoPage(11);
    assert.equal(await sectionOpen(), true);
    assert.deepEqual(await lines(), ['Use 1:100 pages 1-4, 7', 'Use 1:50 pages 5-6', 'Use 1:20 page 8']);
    const more = panel().locator('details.sc-fold:not(.sc-files)');
    assert.equal(await more.getAttribute('open'), null, 'More is closed');
    await more.locator('summary').click();
    assert.deepEqual(await more.locator('.sc-sug').evaluateAll((rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim())), ['Use 1:200 page 9']);
    assert.equal(await panel().locator('.sc-warning, .sc-warn-box:not(:empty), .sc-offers').count(), 0, 'no warning boxes for suggestions');
    await shot('04-suggestions-many-pages');
  });

  test('one click on a line gives this page that scale, once, with a message and Undo', async () => {
    await openBlank('XX-00001 Sample Many Pages.pdf', manyPages);
    for (const i of [0, 1, 2]) await setScale(100, i);
    await gotoPage(5);
    await panel().getByRole('button', { name: 'Use 1:100', exact: true }).click();
    const [s] = await scales();
    assert.equal(s.n, 100);
    assert.equal(s.method, 'ratio', 'a copy: no reference line');
    assert.equal(s.ref, null);
    assert.equal(await sectionOpen(), false);
    assert.match((await toasts()).join(' '), /Scale 1:100 set for this page, from pages 1-3\./);
    await undoToast().click();
    assert.equal((await scales()).length, 0);
    assert.equal(await panel().getByRole('button', { name: 'Use 1:100', exact: true }).count(), 1, 'offered again');
    // Nothing is ever applied by itself: another page of the same size has nothing until asked.
    await gotoPage(7);
    assert.equal((await scales()).length, 0);
  });

  test('editing the lent scale on this page leaves the page it came from alone', async () => {
    await openBlank('XX-00001 Sample Two Pages.pdf', [A1, A1]);
    await setScale(100, 0);
    await gotoPage(1);
    await panel().getByRole('button', { name: 'Use 1:100', exact: true }).click();
    await ratioViaPanel('50');
    assert.equal((await scales())[0].n, 50);
    await gotoPage(0);
    assert.equal((await scales())[0].n, 100);
  });

  test('a sheet of another size shows a short warning on the line and needs a second click', async () => {
    await openBlank('XX-00001 Sample Mixed Pages.pdf', [A1, A1, A4, A1]);
    await setScale(100, 0);
    await setScale(100, 1);
    await gotoPage(2);
    const line = panel().locator('.sc-sug');
    assert.equal(await line.locator('.sc-differs').innerText(), 'different sheet size, check it');
    await line.getByRole('button').click();
    assert.equal((await scales()).length, 0, 'the first click only asks');
    assert.equal(await line.getByRole('button').innerText(), 'Confirm 1:100');
    await line.getByRole('button').click();
    assert.equal((await scales())[0].n, 100);
    // A line whose pages include one of this sheet's size has no warning, even when others differ.
    await gotoPage(3);
    assert.equal(await panel().locator('.sc-differs').count(), 0, 'pages of this sheet size are among those using 1:100');
  });

  test('the same size gives no warning', async () => {
    await openBlank('XX-00001 Sample Same Pages.pdf', [A1, A1, A1]);
    await setScale(100, 0);
    await gotoPage(1);
    assert.equal(await panel().locator('.sc-differs').count(), 0);
  });
});

describe('scales from other open files', () => {
  test('they are in a closed dropdown, grouped by file, and one click uses one', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'mixed-sizes'); // page 2 of the second file is an A1 sheet, like the first file
    await selectDoc(0);
    await ratioViaPanel('100');
    await selectDoc(1, 1);
    assert.equal(await panel().locator('.sc-suggestions > .sc-sug').count(), 0, 'this file has no scale, so there is no line');
    const files = panel().locator('details.sc-files');
    assert.equal(await files.count(), 1);
    assert.equal(await files.getAttribute('open'), null, 'closed, and the only suggestion');
    assert.equal(await files.locator('summary').innerText(), 'From other files');
    assert.equal(await panel().locator('.sc-use:visible').count(), 0, 'nothing to click while it is closed');
    await files.locator('summary').click();
    assert.equal(await files.locator('.sc-file-name').innerText(), 'a1-landscape-1-100.pdf');
    assert.match(await files.locator('.sc-sug').innerText(), /Use 1:100\s+page 1/);
    await shot('05-other-files');
    await files.getByRole('button', { name: 'Use 1:100', exact: true }).click();
    assert.equal((await scales())[0].n, 100);
    assert.match((await toasts()).join(' '), /Scale 1:100 set for this page, from a1-landscape-1-100\.pdf, page 1\./);
  });

  test('another sheet size in another file shows the same short warning and needs a second click', async () => {
    await openFixtures(t, 'a1-landscape-1-100', 'a4-rotated-90');
    await selectDoc(0);
    await ratioViaPanel('100');
    await selectDoc(1);
    await panel().locator('details.sc-files summary').click();
    await panel().locator('details.sc-files .sc-differs').waitFor({ state: 'visible' });
    assert.equal(await panel().locator('details.sc-files .sc-differs').innerText(), 'different sheet size, check it');
    const use = panel().locator('details.sc-files').getByRole('button');
    await use.click();
    assert.equal((await scales()).length, 0);
    await use.click();
    assert.equal((await scales())[0].n, 100);
  });

  test('when this file has scales on other pages, other files stay in the dropdown below them', async () => {
    await openFixtures(t, 'mixed-sizes', 'a1-landscape-1-100'); // opened in name order: the A1 file first
    await selectDoc(0);
    await ratioViaPanel('50');
    await selectDoc(1, 0);
    await setScale(100, 0);
    await gotoPage(1);
    assert.deepEqual(await panel().locator('.sc-suggestions > .sc-sug').evaluateAll((rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim().replace(/different sheet size, check it/, '').trim())), ['Use 1:100 page 1']);
    assert.equal(await panel().locator('details.sc-files').getAttribute('open'), null);
    assert.equal(await panel().locator('details.sc-files .sc-sug').count(), 1);
    // The dropdown is the last thing in the suggestions.
    assert.equal(await panel().locator('.sc-suggestions > :last-child').evaluate((n) => n.classList.contains('sc-files')), true);
  });

  test('a page of a file that has none anywhere shows no suggestions at all', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    assert.equal(await panel().locator('.sc-suggestions').count(), 0);
  });
});

// ------------------------------------------------------------------ own scale for a route

describe('an own scale for one route', () => {
  const P = [{ x: 300, y: 450 }, { x: 300, y: 700 }, { x: 760, y: 700 }, { x: 760, y: 900 }];
  const Q = [{ x: 300, y: 1000 }, { x: 900, y: 1000 }];
  const row = (index = 0) => t.page.locator('.route-row').nth(index);
  const scaleButton = (index = 0) => ({
    /** Opens the route's breakdown from its row, then the Scale for this route popover from the dialog. */
    async click() {
      await row(index).getByRole('button', { name: /^Breakdown of / }).click();
      await t.page.locator('.breakdown-dialog .bd-scale-btn').click();
    },
  });
  const popover = () => t.page.locator('.rscale-pop');
  const metresOf = (index) => ev(async (index) => {
    const { routeSummary } = await import('./js/core/totals.js');
    const p = window.__app.store.activePage();
    return routeSummary(p, p.routes[index]).metres;
  }, index);
  const scaleIds = () => ev(() => { const p = window.__app.store.activePage(); return { active: p.activeScaleId, routes: p.routes.map((r) => r.scaleId), entries: p.scales.map((s) => s.n) }; });

  async function twoRoutes() {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await addRoute(P);
    await addRoute(Q);
  }

  test('the row has no scale button; the route breakdown has one, and the popover says what the route uses', async () => {
    await twoRoutes();
    const order = await row(0).locator('.route-main > *').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('aria-label') ?? n.className));
    assert.ok(order.indexOf('Breakdown of Route 1') === order.indexOf('Rename Route 1') + 1 && order.indexOf('Delete Route 1') === order.indexOf('Rename Route 1') + 2, `rename, breakdown, delete: ${order}`);
    assert.equal(await row(0).locator('.route-scale-btn').count(), 0);
    await row(0).getByRole('button', { name: /^Breakdown of / }).click();
    assert.equal(await t.page.locator('.breakdown-dialog').getByRole('button', { name: 'Scale for this route' }).getAttribute('title'), 'Scale for this route. Uses the page scale, 1:100');
    await scaleButton(0).click();
    assert.equal(await popover().locator('.rscale-state').innerText(), 'Uses the page scale, 1:100');
    assert.equal(await popover().getByRole('button', { name: 'Use page scale' }).isDisabled(), true);
    await shot('06-route-popover');
    await press('Escape');
    assert.equal(await popover().count(), 0);
    assert.equal(await row(0).locator('.route-scale-chip').count(), 0, 'no chip for a route at the page scale');
  });

  test('by ratio: the route gets its own entry and a chip, and no other route changes', async () => {
    await twoRoutes();
    const before = [await metresOf(0), await metresOf(1)];
    await scaleButton(0).click();
    await popover().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    assert.equal(await popover().count(), 0);
    const ids = await scaleIds();
    assert.equal(ids.entries.length, 2);
    assert.notEqual(ids.routes[0], ids.active);
    assert.equal(ids.routes[1], ids.active);
    near(await metresOf(0), before[0] * 0.75, 1e-9, 'route 1 at 1:75');
    near(await metresOf(1), before[1], 1e-9, 'route 2 unchanged');
    assert.equal(await row(0).locator('.route-scale-chip').innerText(), '1:75');
    assert.equal(await row(1).locator('.route-scale-chip').count(), 0);
    assert.match((await toasts()).join(' '), /Route 1 now has its own scale, 1:75\./);
    await press('Escape');
    await row(0).locator('.route-name').click();
    assert.equal(await t.page.locator('#panel-details .route-scale-chip').innerText(), '1:75', 'the details show it too');
    await shot('07-route-own-scale');
    await scaleButton(0).click();
    assert.equal(await popover().locator('.rscale-state').innerText(), 'Own scale, 1:75');
    assert.equal(await popover().locator('input[data-field=ratio]').inputValue(), '75');
  });

  test('by measuring a dimension: two clicks, a length, and the result goes only to that route', async () => {
    await twoRoutes();
    const d = dim('a1-landscape-1-100', 'three-bays');
    await viewModes.route([d.a, d.b]);
    await scaleButton(1).click();
    await popover().getByRole('button', { name: 'Measure a dimension' }).click();
    assert.equal(await popover().count(), 0);
    assert.equal((await state()).tool, 'scale');
    await click(d.a);
    await move(d.b);
    await click(d.b);
    await dialog().waitFor();
    assert.match(await dialog().locator('h2').innerText(), /^Scale for Route 2, from a known dimension$/);
    await typeLength(String(d.realMm * 0.5));
    assert.deepEqual(await dialog().getByRole('button').allInnerTexts(), ['Cancel', 'Set scale for Route 2']);
    await dialog().locator('input[type=text]').press('Enter'); // nothing to replace yet, so Enter takes it
    await closed();
    const page = (await state()).page;
    const own = page.scales.find((s) => s.id === page.routes[1].scaleId);
    within(own.n, 50, 0.3, 'N measured for the route');
    assert.equal(own.method, 'reference');
    assert.equal(page.routes[0].scaleId, page.activeScaleId, 'route 1 and the page scale are untouched');
    assert.equal(page.scales.find((s) => s.id === page.activeScaleId).n, 100);
    assert.match(await row(1).locator('.route-scale-chip').innerText(), /^1:(49\.\d|50|50\.\d)$/);
    assert.equal((await state()).tool, 'select');
  });

  test('measuring for a route that already has its own scale says Change and has no default', async () => {
    await twoRoutes();
    await scaleButton(0).click();
    await popover().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    const d = dim('a1-landscape-1-100', 'three-bays');
    await viewModes.route([d.a, d.b]);
    await scaleButton(0).click();
    await popover().getByRole('button', { name: 'Measure a dimension' }).click();
    await click(d.a);
    await click(d.b);
    await dialog().waitFor();
    await typeLength(String(d.realMm));
    assert.deepEqual(await dialog().getByRole('button').allInnerTexts(), ['Cancel', 'Change scale for Route 1']);
    await dialog().locator('input[type=text]').press('Enter');
    assert.equal(await dialog().count(), 1, 'Enter does not replace an own scale');
    await choose('Change scale for Route 1');
    assert.equal((await scaleIds()).entries.length, 2, 'the entry was changed in place');
  });

  test('Use page scale goes back, and the unused entry is removed', async () => {
    await twoRoutes();
    await scaleButton(0).click();
    await popover().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    await scaleButton(0).click();
    await popover().getByRole('button', { name: 'Use page scale' }).click();
    const ids = await scaleIds();
    assert.equal(ids.entries.length, 1);
    assert.deepEqual(ids.routes, [ids.active, ids.active]);
    assert.equal(await row(0).locator('.route-scale-chip').count(), 0);
    await press('Control+z');
    assert.equal((await scaleIds()).entries.length, 2, 'undo brings the own scale back');
  });

  test('an own scale set to the page value still counts as own and shows a chip', async () => {
    await twoRoutes();
    await scaleButton(0).click();
    await popover().locator('input[data-field=ratio]').fill('100');
    await t.page.keyboard.press('Enter');
    assert.equal(await row(0).locator('.route-scale-chip').innerText(), '1:100');
    await ratioViaPanel('200');
    assert.equal((await scaleIds()).entries.sort((a, b) => a - b).join(), '100,200', 'changing the page scale leaves the own one');
  });

  test('the row keeps a wide free area: the name is wider than the buttons and they sit together at the right (three: rename, breakdown, delete)', async () => {
    await twoRoutes();
    await scaleButton(0).click();
    await popover().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    const g = await row(0).evaluate((el) => {
      const box = (s) => el.querySelector(s).getBoundingClientRect();
      const btns = [...el.querySelectorAll('.route-action')].map((b) => b.getBoundingClientRect());
      return { name: box('.route-name').width, left: Math.min(...btns.map((b) => b.left)), right: Math.max(...btns.map((b) => b.right)), nameRight: box('.route-name').right, row: el.getBoundingClientRect().width };
    });
    assert.ok(g.name > g.right - g.left, `name ${g.name} wider than the buttons ${g.right - g.left}`);
    assert.ok(g.right - g.left <= 3 * 22 + 2 * 2 + 2, 'the three buttons are in one group');
    assert.ok(g.left >= g.nameRight, 'buttons come after the name');
    await row(0).click({ position: { x: g.name / 2 + 30, y: 14 } });
    assert.equal(await t.page.evaluate(() => window.__app.store.selection?.id != null), true);
  });

  test('changing the page scale recalculates only the routes that use it', async () => {
    await twoRoutes();
    await scaleButton(0).click();
    await popover().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    const before = [await metresOf(0), await metresOf(1)];
    await ratioViaPanel('50');
    near(await metresOf(0), before[0], 1e-9, 'own scale route');
    near(await metresOf(1), before[1] / 2, 1e-9, 'page scale route');
    assert.match((await toasts()).join(' '), /Scale is now 1:50 \(was 1:100\)\. 1 route updated\./);
  });

  test('own scales work before the page has a scale, and setting the page scale leaves them', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await addRoute(P);
    await addRoute(Q);
    await scaleButton(0).click();
    assert.equal(await popover().locator('.rscale-state').innerText(), 'No scale yet. Length shows paper mm');
    await popover().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    assert.equal(await row(0).locator('.route-length').innerText().then((s) => /m$/.test(s) && !/mm$/.test(s)), true, 'route 1 shows metres');
    assert.match(await row(1).locator('.route-length').innerText(), /mm$/, 'route 2 still shows paper mm');
    await ratioViaPanel('100');
    const ids = await scaleIds();
    assert.equal(ids.routes[1], ids.active, 'the route without a scale takes the page scale');
    assert.notEqual(ids.routes[0], ids.active, 'the route with its own keeps it');
    assert.equal(await row(0).locator('.route-scale-chip').innerText(), '1:75');
    assert.match((await toasts()).join(' '), /It applies to the 1 route already on this page\./);
  });

  test('quick measurements always use the page scale, and tracing a new route does too', async () => {
    await twoRoutes();
    await scaleButton(0).click();
    await popover().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    await row(0).locator('.route-name').click();
    await press('m');
    await click({ x: 200, y: 200 });
    await click({ x: 500, y: 200 });
    const page = (await state()).page;
    assert.equal(page.measures.at(-1).scaleId, page.activeScaleId);
  });

  test('continuing a route and the live length while tracing it use its own scale', async () => {
    await twoRoutes();
    await scaleButton(1).click();
    await popover().locator('input[data-field=ratio]').fill('50');
    await t.page.keyboard.press('Enter');
    await ev((id) => { window.__app.tools.use('trace'); window.__app.tools.active.continueRoute(id, 'end'); }, (await routes())[1].id);
    await move({ x: 1000, y: 1000 });
    const text = await ev(() => { window.__app.overlay.flush(); return document.querySelector('[data-layer=trace]').textContent; });
    assert.match(text, /Total [\d.,]+ m at 1:50/);
    await press('Escape');
  });

  test('save and reload keep own scales, and the file stays version 1', async () => {
    await twoRoutes();
    await scaleButton(0).click();
    await popover().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    const text = await ev(async () => {
      const { serialise } = await import('./js/core/project.js');
      return serialise(window.__app.store.project, { savedAt: '2026-12-16T00:00:00Z' });
    });
    assert.match(text, /"version": 1/);
    assert.match(text, /own scale 1:75 \(a typed ratio\)/);
    const before = await ev(() => JSON.stringify(window.__app.store.activePage()));
    await ev(async (text) => {
      const { parse } = await import('./js/core/project.js');
      const { store } = window.__app;
      const loaded = parse(text);
      store.replaceDocumentData(store.activeDocId, loaded.documents[0].pages);
    }, text);
    assert.equal(await ev(() => JSON.stringify(window.__app.store.activePage())), before);
    assert.equal(await row(0).locator('.route-scale-chip').innerText(), '1:75');
  });

  test('split keeps the own scale on both parts; editing one part afterwards leaves the other', async () => {
    await twoRoutes();
    await scaleButton(0).click();
    await popover().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    const first = (await routes())[0];
    await ev(({ id, pointId }) => window.__app.routeOps.split(id, pointId), { id: first.id, pointId: first.points[1].id });
    const parts = await routes();
    assert.equal(parts.length, 3);
    assert.equal(parts[0].scaleId, parts[1].scaleId, 'both parts keep it');
    assert.equal(await row(0).locator('.route-scale-chip').innerText(), '1:75');
    assert.equal(await row(1).locator('.route-scale-chip').innerText(), '1:75');
    await scaleButton(1).click();
    await popover().locator('input[data-field=ratio]').fill('60');
    await t.page.keyboard.press('Enter');
    assert.equal(await row(0).locator('.route-scale-chip').innerText(), '1:75', 'the first part is unchanged');
    assert.equal(await row(1).locator('.route-scale-chip').innerText(), '1:60');
  });

  test('merging routes with different scales is refused, and the reason points to the scale button', async () => {
    await twoRoutes();
    await scaleButton(0).click();
    await popover().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    await t.page.locator('.breakdown-dialog').getByRole('button', { name: 'Close' }).click();
    await row(0).locator('.route-name').click();
    await t.page.locator('.rd-merge').click();
    assert.equal((await state()).tool, 'merge');
    await move({ x: 600, y: 1000 });
    await click({ x: 600, y: 1000 });
    assert.equal((await routes()).length, 2);
    assert.match((await toasts()).join(' '), /Route 1 has its own scale \(1:75\) and Route 2 uses the page scale \(1:100\), so they can’t be joined into one length\. Give both the same scale first, with Scale for this route in the route\u2019s breakdown\./);
    await press('Escape');
  });

  test('routes that share one scale after a split can be merged again', async () => {
    await twoRoutes();
    await scaleButton(0).click();
    await popover().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    const first = (await routes())[0];
    await ev(({ id, pointId }) => window.__app.routeOps.split(id, pointId), { id: first.id, pointId: first.points[1].id });
    const [a, b] = await routes();
    assert.equal(await ev(({ a, b }) => window.__app.routeOps.merge(a, b, { aEnd: 'end', bEnd: 'start' }), { a: a.id, b: b.id }), true);
    assert.equal((await routes()).length, 2);
    assert.equal((await scaleIds()).entries.length, 2);
  });

  test('deleting a route with an own scale removes its entry', async () => {
    await twoRoutes();
    await scaleButton(0).click();
    await popover().locator('input[data-field=ratio]').fill('75');
    await t.page.keyboard.press('Enter');
    await row(0).locator('.route-delete').click();
    assert.equal((await scaleIds()).entries.length, 1);
  });
});

// ------------------------------------------------------------------ older files

describe('a file from before one scale per page', () => {
  test('loads with every length unchanged: the active scale is the page scale, the other becomes the own scale of its routes', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    const fingerprint = await ev(() => window.__app.store.activeDoc().fingerprint);
    const old = `PDF MEASURE SAVE FILE
----- PDF MEASURE DATA START, checksum 0000000000000000 -----
${JSON.stringify({
      format: 'pdf-measure',
      version: 1,
      savedAt: '2026-12-10T08:00:00Z',
      documents: [{
        name: 'a1-landscape-1-100.pdf',
        byteLength: await ev(() => window.__app.store.activeDoc().byteLength),
        fingerprint,
        pageCount: 1,
        pageSizes: [[2383.94, 1683.78]],
        pages: {
          0: {
            scales: [
              { id: 'sa', name: 'Plan', n: 100, method: 'ratio', ref: null },
              { id: 'sb', name: 'Section', n: 50, method: 'ratio', ref: null },
            ],
            activeScaleId: 'sb',
            routes: [
              { id: 'r1', name: 'Route 1', color: '#0b62b5', scaleId: 'sa', points: [{ id: 'a', x: 200, y: 400 }, { id: 'b', x: 920, y: 400 }], bends: {}, markers: [] },
              { id: 'r2', name: 'Route 2', color: '#c2410c', scaleId: 'sb', points: [{ id: 'c', x: 200, y: 600 }, { id: 'd', x: 920, y: 600 }], bends: {}, markers: [] },
            ],
            measures: [
              { id: 'q1', scaleId: 'sa', a: { x: 200, y: 800 }, b: { x: 920, y: 800 } },
              { id: 'q2', scaleId: 'sb', a: { x: 200, y: 900 }, b: { x: 920, y: 900 } },
            ],
          },
        },
      }],
    }, null, 2)}
----- PDF MEASURE DATA END -----
`;
    await t.page.setInputFiles('#save-input', { name: 'old.pdf-measure.txt', mimeType: 'text/plain', buffer: Buffer.from(old) });
    await t.page.locator('dialog[open]').getByRole('button', { name: 'Close', exact: true }).click();
    await t.page.waitForSelector('.route-row');
    const page = (await state()).page;
    assert.equal(page.scales.length, 2);
    assert.equal(page.scales.find((s) => s.id === page.activeScaleId).n, 50);
    assert.equal(await heading().innerText(), 'SCALE\n1:50');
    const lengths = await t.page.locator('.route-length').allInnerTexts();
    assert.deepEqual(lengths, ['25.40 m', '12.70 m'], 'every length is as it was');
    assert.equal(await t.page.locator('.route-row').nth(0).locator('.route-scale-chip').innerText(), '1:100', 'a route that used the other scale keeps it as its own');
    assert.equal(await t.page.locator('.route-row').nth(1).locator('.route-scale-chip').count(), 0);
    await t.page.locator('#h-measurements button').click(); // the section starts collapsed
    const rows = await t.page.locator('.measure-row').allInnerTexts();
    assert.match(rows[0].replace(/\s+/g, ' '), /M1 25\.40 m 1:100/, 'a measurement that used the other scale shows it');
    assert.doesNotMatch(rows[1], /1:\d/);
    await ratioViaPanel('25');
    assert.deepEqual(await t.page.locator('.route-length').allInnerTexts(), ['25.40 m', '6.35 m'], 'a change of the page scale leaves the own scale alone');
  });
});

// ------------------------------------------------------------------ a dialog finishes where it started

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

  test('a check lands on its own page too', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    const d = dim('a1-landscape-1-100', 'bay');
    await viewModes.route([d.a, d.b]);
    await openSection();
    await link('Check').click();
    await click(d.a);
    await click(d.b);
    await dialog().waitFor();
    await openFixtures(t, 'a4-rotated-90');
    await typeLength('5600');
    await typeLength('6000');
    await choose(/^Change scale to 1:/);
    const after = await ev(() => window.__app.store.project.documents.map((x) => x.pages[0].scales.map((s) => s.method)));
    assert.deepEqual(after, [['reference'], []], 'only the checked page changed');
  });
});

// ------------------------------------------------------------------ the scale on the label while tracing

describe('the scale is on the label while tracing', () => {
  test('a route at the page scale shows no scale on its label', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await press('t');
    await click({ x: 300, y: 450 });
    await move({ x: 500, y: 450 });
    await ev(() => window.__app.overlay.flush());
    const text = await ev(() => { window.__app.overlay.flush(); return document.querySelector('[data-layer=trace]').textContent; });
    assert.match(text, /Total [\d.,]+ m/);
    assert.doesNotMatch(text, / at 1:/);
    await press('Escape');
  });
});

// ------------------------------------------------------------------ review fixes

describe('own scales: review fixes', () => {
  const P = [{ x: 300, y: 450 }, { x: 300, y: 700 }, { x: 760, y: 700 }, { x: 760, y: 900 }];
  const Q = [{ x: 300, y: 1000 }, { x: 900, y: 1000 }];
  const row = (index = 0) => t.page.locator('.route-row').nth(index);
  const scaleButton = (index = 0) => ({
    /** Opens the route's breakdown from its row, then the Scale for this route popover from the dialog. */
    async click() {
      await row(index).getByRole('button', { name: /^Breakdown of / }).click();
      await t.page.locator('.breakdown-dialog .bd-scale-btn').click();
    },
  });
  const popover = () => t.page.locator('.rscale-pop');
  const ownRatio = async (index, text) => {
    await scaleButton(index).click();
    await popover().locator('input[data-field=ratio]').fill(text);
    await t.page.keyboard.press('Enter');
  };
  const chips = () => t.page.locator('.route-row .route-scale-chip').allInnerTexts();
  const toastNodes = () => t.page.locator('#toasts .toast');
  async function twoRoutes() {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await addRoute(P);
    await addRoute(Q);
    await viewModes.route([...P, ...Q]);
  }
  async function trace(points) {
    await press('t');
    for (const [i, p] of points.entries()) {
      if (i === points.length - 1) await dblclickAt(p);
      else await click(p);
    }
  }
  const dblclickAt = async (p) => {
    const box = await t.page.locator('#stage').boundingBox();
    const s = await ev((p) => window.__app.viewport.toScreen(p), p);
    await t.page.mouse.dblclick(box.x + s.x, box.y + s.y);
  };

  test('a branch traced onto a route at another scale says so, stays until answered, and one click gives it that scale', async () => {
    await twoRoutes();
    await ownRatio(1, '75');
    await trace([{ x: 600, y: 1000 }, { x: 600, y: 900 }]);
    const text = await toastNodes().last().innerText();
    assert.match(text, /Tee \(straight\) added to Route 2 where Route 3 starts\. Route 3 uses 1:100 but joins Route 2 at 1:75\./);
    await t.page.waitForTimeout(4600);
    const button = t.page.locator('#toasts .toast-action', { hasText: 'Use 1:75 for Route 3' });
    assert.equal(await button.count(), 1, 'still there after the usual time');
    await button.click();
    assert.deepEqual(await chips(), ['1:75', '1:75']);
    assert.equal(await t.page.locator('#toasts .toast-action', { hasText: 'Use 1:75' }).count(), 0);
    await press('Escape');
    await ev(() => window.__app.store.undo());
    assert.deepEqual(await chips(), ['1:75'], 'one undo step takes the scale back, the route stays');
    assert.equal((await routes()).length, 3);
  });

  test('the toast goes at the next edit, and an end moved onto a route at another scale asks the same', async () => {
    await twoRoutes();
    await ownRatio(1, '75');
    await trace([{ x: 600, y: 960 }, { x: 600, y: 900 }]);
    assert.equal(await t.page.locator('#toasts .toast-action', { hasText: 'Use 1:75' }).count(), 0, 'not joined yet: no question');
    await press('v');
    await click({ x: 600, y: 930 });
    const start = (await routes())[2].points[0];
    const from = await at(start);
    const to = await at({ x: 600, y: 1001 });
    await t.page.mouse.move(from.x, from.y);
    await t.page.mouse.down();
    await t.page.mouse.move(to.x, to.y, { steps: 8 });
    await t.page.mouse.up();
    const button = t.page.locator('#toasts .toast-action', { hasText: 'Use 1:75 for Route 3' });
    assert.equal(await button.count(), 1);
    assert.match(await toastNodes().last().innerText(), /Route 3 uses 1:100 but joins Route 2 at 1:75\./);
    await ratioViaPanel('120');
    assert.equal(await button.count(), 0, 'the next edit takes the question away');
  });

  test('a route with its own scale says so on the drawing; the others keep the short label', async () => {
    await twoRoutes();
    await ownRatio(0, '75');
    const labels = await labelText();
    assert.ok(labels.some((l) => /^Route 1 · [\d,.]+ m at 1:75$/.test(l)), `labels: ${labels}`);
    assert.ok(labels.some((l) => /^Route 2 · [\d,.]+ m$/.test(l)), `labels: ${labels}`);
  });

  test('routes that each got the same own scale by hand can be merged, and the spare entry goes', async () => {
    await twoRoutes();
    await ownRatio(0, '75');
    await ownRatio(1, '75');
    assert.equal((await scaleIds_()).entries.length, 3);
    await row(0).locator('.route-name').click();
    await t.page.locator('.rd-merge').click();
    await move({ x: 600, y: 1000 });
    await click({ x: 600, y: 1000 });
    await t.page.waitForTimeout(150);
    assert.equal((await routes()).length, 1, `merged: ${(await toasts()).join(' | ')}`);
    assert.deepEqual((await scaleIds_()).entries.sort((a, b) => a - b), [75, 100], 'the unused entry is gone');
  });

  const scaleIds_ = () => ev(() => { const p = window.__app.store.activePage(); return { entries: p.scales.map((s) => s.n) }; });

  test('Edit then Set with nothing changed keeps a measured scale as it was', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ev(async () => {
      const { createScale } = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Set scale', (d) => {
        const s = createScale({ name: 'm', n: 99.84, method: 'ratio' });
        d.pages[0].scales.push(s);
        d.pages[0].activeScaleId = s.id;
      });
    });
    await openSection();
    await link('Edit').click();
    await panel().locator('form.sc-ratio button[type=submit]').click();
    assert.equal(await ev(() => window.__app.store.activePage().scales[0].n), 99.84);
    assert.equal(await panel().locator('input[data-field=ratio]').count(), 0, 'the edit closed');
    assert.doesNotMatch((await toasts()).join(' '), /Scale is now/);
    await addRoute(P);
    await ev(async () => {
      const { setRouteScale } = await import('./js/core/scale-ops.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'own', (d) => setRouteScale(d.pages[0], d.pages[0].routes[0].id, { n: 74.9, method: 'ratio' }));
    });
    await scaleButton(0).click();
    await t.page.keyboard.press('Enter');
    assert.equal(await ev(() => window.__app.store.activePage().scales.find((s) => s.n !== 99.84).n), 74.9, 'the route popover also leaves it alone');
    assert.equal(await popover().count(), 0);
  });

  test('Undo while Edit is open closes the field instead of leaving the old number in it', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await ratioViaPanel('100');
    await ratioViaPanel('200');
    await link('Edit').click();
    assert.equal(await panel().locator('input[data-field=ratio]').inputValue(), '200');
    await undoToast().click();
    assert.equal(await heading().innerText(), 'SCALE\n1:100');
    const fields = await panel().locator('input[data-field=ratio]').evaluateAll((n) => n.map((i) => i.value));
    assert.ok(!fields.includes('200'), `fields: ${fields}`);
  });

  test('changing page while measuring for a route leaves the tool, and nothing is changed', async () => {
    await openBlank('two.pdf', [A1, A1]);
    await ratioViaPanel('100');
    await addRoute(P);
    await scaleButton(0).click();
    await popover().getByRole('button', { name: 'Measure a dimension' }).click();
    assert.equal((await state()).tool, 'scale');
    await gotoPage(1);
    assert.equal((await state()).tool, 'select');
    assert.match((await toasts()).join(' '), /Measuring stopped because the page changed\./);
    await gotoPage(0);
    assert.deepEqual(await chips(), []);
  });

  test('a page with only own scales says the page scale is not set', async () => {
    await openFixtures(t, 'a1-landscape-1-100');
    await addRoute(P);
    await openSection();
    assert.equal(await panel().locator('.sc-intro').innerText(), 'No scale yet. Lengths show paper mm.');
    await ownRatio(0, '75');
    await openSection();
    assert.equal(await panel().locator('.sc-intro').innerText(), 'Page scale not set. Other lengths show paper mm.');
  });
});

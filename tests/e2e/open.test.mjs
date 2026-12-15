import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { FIXTURES, appState, fixturePath, launchApp, openFixtures, samplePage } from './helpers.mjs';

const isReddish = ([r, g, b]) => r > 140 && g < 110 && b < 110;
const isPaper = ([r, g, b]) => r > 235 && g > 235 && b > 235;
const names = Object.keys(FIXTURES).filter((n) => !FIXTURES[n].password);

let t;
before(async () => {
  t = await launchApp();
});
after(() => t.close());

for (const name of names) {
  describe(`opening ${name}`, () => {
    const fixture = FIXTURES[name];

    test('shows page 1 and reports every page size in page space', async () => {
      await openFixtures(t, name);
      const s = await appState(t);
      assert.equal(s.documents.length, 1);
      const doc = s.documents[0];
      assert.equal(doc.pageCount, fixture.pages.length);
      fixture.pages.forEach((spec, i) => {
        assert.ok(Math.abs(doc.pages[i].width - spec.width) < 0.01, `page ${i + 1} width ${doc.pages[i].width}, expected ${spec.width}`);
        assert.ok(Math.abs(doc.pages[i].height - spec.height) < 0.01, `page ${i + 1} height ${doc.pages[i].height}, expected ${spec.height}`);
      });
      assert.equal(s.page.width, doc.pages[0].width);
      assert.deepEqual([s.page.scales, s.page.routes, s.page.measures], [[], [], []]);
    });

    test('draws the whole page, fitted, in the stage', async () => {
      const s = await appState(t);
      const spec = fixture.pages[0];
      // The canvas has the page's proportions and is as big as the viewport says.
      assert.ok(Math.abs(s.canvas.width / s.canvas.height - spec.width / spec.height) < 0.01);
      const css = await t.page.evaluate(() => {
        const r = document.querySelector('#page-canvas').getBoundingClientRect();
        const stage = document.querySelector('#stage').getBoundingClientRect();
        return { w: r.width, h: r.height, inside: r.left >= stage.left - 1 && r.right <= stage.right + 1 && r.top >= stage.top - 1 && r.bottom <= stage.bottom + 1 };
      });
      assert.ok(Math.abs(css.w - spec.width * s.viewport.scale) < 1.5);
      assert.ok(css.inside, 'the fitted page lies inside the stage');
      const ink = await t.page.evaluate(() => {
        const c = document.querySelector('#page-canvas');
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] < 250 || d[i + 1] < 250 || d[i + 2] < 250) n += 1;
        return n;
      });
      assert.ok(ink > 200, `something is drawn (${ink} painted pixels)`);
    });

    test('page space is right: known points land where the manifest says', async () => {
      const spec = fixture.pages[0];
      const points = [...spec.knownPoints, { id: 'corner-tl', x: 3, y: 3 }, { id: 'corner-br', x: spec.width - 3, y: spec.height - 3 }];
      const colours = await samplePage(t, points, { scale: name === 'a0-dense' ? 0.75 : 1.5, radius: 1 });
      points.forEach((p, i) => {
        if (p.id.startsWith('corner')) assert.ok(isPaper(colours[i]), `${p.id} at (${p.x}, ${p.y}) should be blank paper, got ${colours[i]}`);
        else assert.ok(isReddish(colours[i]), `${name} ${p.id} at (${p.x}, ${p.y}) should be red, got ${colours[i]}`);
      });
    });

    test('has the SHA-256 and size of the file', async () => {
      const s = await appState(t);
      const path = fixturePath(name);
      const bytes = await readFile(path);
      assert.equal(s.documents[0].fingerprint, createHash('sha256').update(bytes).digest('hex'));
      assert.equal(s.documents[0].byteLength, (await stat(path)).size);
    });

    test('closes cleanly', async () => {
      await t.page.evaluate(() => window.__app.store.removeDocument(window.__app.store.activeDocId));
      await t.page.evaluate(() => window.__app.whenIdle());
      const s = await appState(t);
      assert.equal(s.documents.length, 0);
      assert.equal(await t.page.evaluate(() => document.getElementById('stage').classList.contains('has-page')), false);
    });
  });
}

test('the picture sits where the viewport says: known points on screen are red', async () => {
  const wide = await t.page.viewportSize();
  await t.page.setViewportSize({ width: 1920, height: 1080 });
  for (const name of ['a4-rotated-90', 'negative-origin', 'userunit']) {
    await openFixtures(t, name);
    const { pixelAtPagePoint } = await import('./helpers.mjs');
    for (const k of FIXTURES[name].pages[0].knownPoints) {
      const c = await pixelAtPagePoint(t, k, 0);
      assert.ok(c[0] > 140 && c[1] < 140 && c[2] < 140, `${name} ${k.id} on screen: ${c}`);
    }
    await t.page.evaluate(() => window.__app.store.removeDocument(window.__app.store.activeDocId));
    await t.page.evaluate(() => window.__app.whenIdle());
  }
  await t.page.setViewportSize(wide);
});

test('every page of the mixed-size file has its own size, and each page can be shown', async () => {
  await openFixtures(t, 'mixed-sizes');
  const spec = FIXTURES['mixed-sizes'].pages;
  for (let i = 0; i < spec.length; i++) {
    await t.page.evaluate((i) => {
      const { store } = window.__app;
      store.setActive(store.activeDocId, i);
    }, i);
    await t.page.evaluate(() => window.__app.whenIdle());
    const s = await appState(t);
    assert.ok(Math.abs(s.page.width - spec[i].width) < 0.01 && Math.abs(s.page.height - spec[i].height) < 0.01);
    assert.ok(Math.abs(s.canvas.width / s.canvas.height - spec[i].width / spec[i].height) < 0.01, `page ${i + 1} is drawn with its own proportions`);
    const colours = await samplePage(t, spec[i].knownPoints, { scale: 1 });
    colours.forEach((c, k) => assert.ok(isReddish(c), `page ${i + 1} ${spec[i].knownPoints[k].id}: ${c}`));
  }
  await t.page.evaluate(() => window.__app.store.removeDocument(window.__app.store.activeDocId));
});

test('no errors or warnings reached the console while opening all of them', () => {
  assert.deepEqual(t.problems, []);
});

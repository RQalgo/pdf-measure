// The generated drawings know their true lengths, bends and dimensions. The maths must reproduce them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elbows } from '../../js/core/bends.js';
import { distance, polylineLength } from '../../js/core/geometry.js';
import { checkScale, metres, nFromReference, realMm } from '../../js/core/scale.js';
import { routeSummary } from '../../js/core/totals.js';
import { FIXTURES } from '../fixtures/manifest.mjs';

const cases = Object.entries(FIXTURES).flatMap(([name, f]) => f.pages.map((page, i) => ({ label: `${name} page ${i + 1}`, page })));

for (const { label, page } of cases) {
  for (const r of page.routes) {
    test(`${label}: route ${r.name} length and elbows`, () => {
      const pts = r.points.map((p, i) => ({ id: `p${i}`, ...p }));
      // Page coordinates are rounded to 0.01 pt, which is up to about 0.5 mm real per segment at 1:200.
      // The Bezier route is a 16-chord approximation of the arc.
      const tolerance = r.curved ? 0.01 : 0.0012 * (pts.length - 1) + 0.001;
      const m = metres(polylineLength(pts), r.n);
      assert.ok(Math.abs(m - r.lengthM) <= tolerance, `${m} m, expected ${r.lengthM} m`);

      const scaled = { width: page.width, height: page.height, activeScaleId: 's', scales: [{ id: 's', n: r.n }] };
      const s = routeSummary(scaled, { id: 'r', scaleId: 's', points: pts, bends: {}, markers: [] });
      assert.ok(Math.abs(s.metres - r.lengthM) <= tolerance);
      if (!r.curved) {
        assert.equal(s.count90, r.elbows.d90, '90 degree elbows');
        assert.equal(s.count45, r.elbows.d45, '45 degree elbows');
        assert.equal(r.elbows.other, 0);
      } else {
        assert.equal(elbows({ points: pts, bends: {} }, { mergeWithinPt: 0 }).count90, 0, 'a smooth arc has no right-angle corners');
      }
    });
  }

  for (const d of page.dimensions) {
    test(`${label}: dimension ${d.id} reads ${d.realMm} mm and gives back N`, () => {
      const lengthPt = distance(d.a, d.b);
      assert.ok(Math.abs(realMm(lengthPt, d.n) - d.realMm) <= Math.max(1, d.n * 0.004), `${realMm(lengthPt, d.n)} mm`);
      const { n } = nFromReference(d.a, d.b, d.realMm);
      assert.ok(Math.abs(n - d.n) / d.n < 0.001, `N ${n}`);
      assert.equal(checkScale(d.a, d.b, d.realMm, d.n).status, 'ok');
      assert.equal(checkScale(d.a, d.b, d.realMm * 1.05, d.n).status, 'off');
    });
  }
}

test('the manifest has something to check', () => {
  assert.ok(cases.length >= 14);
  assert.ok(cases.reduce((sum, c) => sum + c.page.routes.length, 0) >= 20);
});

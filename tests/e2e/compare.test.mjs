// The comparison tool (tools/compare) on generated drawings with save files made from their known routes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRoute, createRoutePt } from '../../js/core/model.js';
import { serialise } from '../../js/core/project.js';
import { sha256Hex } from '../../js/core/sha256.js';
import { FIXTURES, FIXTURE_DIR } from './helpers.mjs';

const tool = new URL('../../tools/compare/compare.mjs', import.meta.url).pathname;

async function saveFor(name, folder) {
  const fixture = FIXTURES[name], from = join(FIXTURE_DIR, fixture.file);
  mkdirSync(folder, { recursive: true });
  copyFileSync(from, join(folder, fixture.file));
  const bytes = new Uint8Array(readFileSync(from));
  const { width, height, routes } = fixture.pages[0];
  const page = { width, height, scales: [], activeScaleId: null, measures: [], routes: routes.map((r, i) => createRoute({ name: `Route ${i + 1}`, color: '#4f46e5', scaleId: null, points: r.points.map((p) => createRoutePt(p)) })) };
  const doc = { id: 'd1', name: fixture.file, byteLength: bytes.length, fingerprint: await sha256Hex(bytes), pageCount: 1, pages: { 0: page } };
  writeFileSync(join(folder, `${name}.txt`), serialise({ documents: [doc] }));
}

test('scores drawings against the routes in their save files, keeps quiet about exam drawings and writes the report', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'compare-'));
  try {
    await saveFor('a3-portrait-single-line', folder);
    await saveFor('dashed-pipes', join(folder, 'exam'));
    const out = execFileSync('node', [tool, folder, '--out', join(folder, 'out'), '--clicks', '3'], { encoding: 'utf8' });
    assert.match(out, /tuning: 100\.0 % of \d+ clicks right on 1 drawing/);
    assert.match(out, /exam: [\d.]+ % of \d+ clicks right on 1 drawing/);
    assert.match(out, /\(exam\) /);
    assert.match(readFileSync(join(folder, 'out', 'report.html'), 'utf8'), /Every click gives the same pipes/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('refuses folders inside the repository, which is public', () => {
  const run = spawnSync('node', [tool, new URL('../fixtures', import.meta.url).pathname], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /private/);
});

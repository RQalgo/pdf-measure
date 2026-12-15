import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const tracked = () => execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);

test('no PDF is tracked by git (the repository is public; test PDFs are generated)', () => {
  const pdfs = tracked().filter((f) => /\.pdf$/i.test(f));
  assert.deepEqual(pdfs, []);
});

test('nothing tracked is over 2 MB', () => {
  const big = tracked()
    .map((f) => [f, statSync(`${root}/${f}`, { throwIfNoEntry: false })?.size ?? 0])
    .filter(([, size]) => size > 2 * 1024 * 1024);
  assert.deepEqual(big, []);
});

test('PDFs, node_modules and generated fixtures are git-ignored', () => {
  for (const path of // node_modules itself, not a file inside it: git will not look inside a symlinked one
  ['x.pdf', 'Y.PDF', 'node_modules', 'tests/fixtures/out/a1.pdf']) {
    const out = execFileSync('git', ['check-ignore', path], { cwd: root, encoding: 'utf8' }).trim();
    assert.equal(out, path);
  }
});

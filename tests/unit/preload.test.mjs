import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addPreloads, modulesOf, staticImports } from '../../tools/preload.mjs';

test('static imports and re-exports are found; comments, import() and bare names are not', () => {
  const source = `
// import { no } from './comment.js';
 * import no from './block-comment.js'
/** @param {import('./jsdoc.js').Type} x */
import a from './a.js';
import { b,
  c } from "../b.js";
import * as d from './d.js';
import './side-effect.js';
export { e } from './e.js';
export * from './f.js';
const g = await import('./later.js');
import x from 'package';
export const from = './not-an-import.js';
const w = new Worker(new URL('./worker.js', import.meta.url));
var m=1;import{h}from"./minified.js";
`;
  assert.deepEqual(staticImports(source), ['./a.js', '../b.js', './d.js', './side-effect.js', './e.js', './f.js', './minified.js']);
});

test('the pages get one link per module reached from their script, each once, not the script itself', (t) => {
  const site = mkdtempSync(join(tmpdir(), 'preload-'));
  t.after(() => rmSync(site, { recursive: true, force: true }));
  const put = (path, text) => {
    mkdirSync(dirname(join(site, path)), { recursive: true });
    writeFileSync(join(site, path), text);
  };
  put('index.html', '<head>\n<title>x</title>\n</head>\n<body><script type="module" src="js/main.js"></script></body>\n');
  put('js/main.js', "import './one.js';\nimport { two } from './deep/two.js';\nimport('./later.js');\n");
  put('js/one.js', "import { two } from './deep/two.js';\n");
  put('js/deep/two.js', "import '../main.js';\nimport '../one.js';\n");
  assert.deepEqual(addPreloads(site), { 'index.html': 2 }, 'a site without the second page is fine');
  assert.equal(readFileSync(join(site, 'index.html'), 'utf8'), '<head>\n<title>x</title>\n  <link rel="modulepreload" href="js/one.js">\n  <link rel="modulepreload" href="js/deep/two.js">\n</head>\n<body><script type="module" src="js/main.js"></script></body>\n');
});

test('the real pages: every module they need is a file, and no worker is among them', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  for (const page of ['index.html', 'isometric.html']) {
    const modules = modulesOf(root, page); // reading each throws if one is missing
    assert.ok(modules.length > 10, `${page}: ${modules.length}`);
    assert.ok(!modules.some((m) => /worker/i.test(m)), modules.filter((m) => /worker/i.test(m)).join());
    assert.ok(!readFileSync(join(root, page), 'utf8').includes('modulepreload'), 'the source pages have none');
  }
});
